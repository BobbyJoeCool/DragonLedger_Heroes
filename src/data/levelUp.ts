/**
 * Level up's writes: applying a level (class level and subclass, hit points,
 * a feature row for each choice, new spells and slots, current HP) with a Roll
 * history entry recording what changed, and undoing the latest level-up from
 * that record until the next long rest. Runs in the character's queue so it
 * doesn't race other saves.
 */

import * as charDb from "../db/characterDb";
import { oneAtATime } from "./characterQueue";
import { computedMaxHpFor } from "../store/characterStore";
import { loadRuleFeatures } from "./ruleFeatures";
import { NO_GEAR, loadGear } from "./gear";
import { withEditedText } from "../engine/featureText";
import { choiceFeatureRows, levelUpFeatureHp, type BuilderContent } from "./builder";
import { reloadCharacter, spellKey, withPicks, withoutPicks } from "./choiceWrites";
import { spellSlotsFor, type ChoiceSlot } from "../engine/builder";
import { slotsAfterNumbers } from "../engine/byHand";
import { LEVEL_UP_ROLL_TYPE, choiceRecordOf, clampHitDiceUsed, hpAfterLevelUp, hpAfterUndo, levelUpHpGain, levelUpRecordOf, slotsAfterUndo, undoableLevelUp, withoutGain, type LevelUpRecord } from "../engine/levelUp";
import { effectiveMaxHp } from "../engine/hp";
import type { SpellLists } from "../engine/spellLists";
import { readOpenChoices, withOpenChoices } from "../engine/openChoices";
import type { UndoPatch } from "../engine/undo";
import type { CharacterClass, NumberOverrides, RollComponent, RollHistoryEntry } from "../types/character";
import type { ChoiceValue } from "../screens/wizard/WizardState";
import { inTransaction } from "../db/transaction";

/** Everything Level up decided. */
export interface LevelUpPlan {
	/** The class gaining a level. */
	classId: string;
	/** Hit points for the level: the fixed value or a roll (the die result, before Constitution). */
	hp: { method: "average" | "rolled"; rollValue: number; die: number };
	/** The Constitution modifier before the level-up. */
	conBefore: number;
	/** The Constitution modifier after it, with the level's ASI. */
	conAfter: number;
	/** Each choice and what was picked. */
	choices: { slot: ChoiceSlot; value: ChoiceValue }[];
	/** Spell lists the player switched to, by class id, remembered for the next time. */
	spellLists?: SpellLists;
	/** Choices left for later, in whole or in part. */
	open?: ChoiceSlot[];
}

/** How far back undo looks for the level-up. */
const UNDO_LOOKBACK = 1000;

/**
 * Spell slots for a set of class rows.
 *
 * @param classes - The character's classes.
 * @param content - The builder content (caster types).
 * @param before - The slots now.
 * @param byHand - The numbers set by hand.
 * @returns The new slots.
 */
function slotsFor(classes: Pick<CharacterClass, "classId" | "level">[], content: Pick<BuilderContent, "classes">, before: Parameters<typeof spellSlotsFor>[1], byHand: NumberOverrides) {
	return spellSlotsFor(
		classes.map((c) => ({ casterType: content.classes.find((x) => x.id === c.classId)?.casterType ?? null, level: c.level })),
		before,
		byHand,
	);
}

/**
 * Applies a level-up and records it in Roll history so it can be undone.
 *
 * Side effects: in one transaction, writes characterClasses, characterHpRolls,
 * characterFeatures, characterState, characterSettings (the HP choice) and the
 * Roll history entry; then reloads the open character and Home's list. A
 * character at 0 HP gains maximum HP only, and one whose maximum is set by
 * hand keeps their current HP (that maximum doesn't change).
 *
 * @param characterId - The character.
 * @param plan - What Level up decided.
 * @param content - The builder content (feats, items, classes).
 * @returns The record of what changed.
 * @throws When a read or write fails (nothing is saved).
 */
export async function applyLevelUp(characterId: string, plan: LevelUpPlan, content: BuilderContent): Promise<LevelUpRecord> {
	const record = await oneAtATime(characterId, async () => {
		const [classes, state, settings, hpRolls, character, features] = await Promise.all([
			charDb.getCharacterClasses(characterId),
			charDb.getCharacterState(characterId),
			charDb.getCharacterSettings(characterId),
			charDb.getCharacterHpRolls(characterId),
			charDb.getCharacter(characterId),
			charDb.getCharacterFeatures(characterId),
		]);
		const existing = classes.find((c) => c.classId === plan.classId);
		const fromLevel = existing?.level ?? 0;
		const order = existing?.order ?? classes.length;
		const subclassBefore = existing?.subclassId ?? null;
		const subclassAfter = plan.choices.find((c) => c.slot.kind === "subclass")?.value.subclassId ?? subclassBefore;
		const characterLevel = classes.reduce((s, c) => s + c.level, 0) + 1;
		const after = existing ? classes.map((c) => (c.classId === plan.classId ? { ...c, level: fromLevel + 1 } : c)) : [...classes, { classId: plan.classId, level: 1 }];
		const hpGain = levelUpHpGain(
			hpRolls.map((r) => r.rollValue),
			plan.hp.rollValue,
			plan.conBefore,
			plan.conAfter,
			levelUpFeatureHp(await loadGear(state, true), character, withEditedText(features, settings.featureOverrides), classes, plan.classId, plan.choices, content, settings.featureOverrides),
		);
		const currentHp = (state.maxHpOverride ?? null) === null ? hpAfterLevelUp(state.currentHp, hpGain) : state.currentHp;
		const className = content.classes.find((c) => c.id === plan.classId)?.name ?? "class";
		const components: RollComponent[] =
			plan.hp.method === "rolled" ? [{ label: "Hit points", formula: `1d${plan.hp.die}`, rolls: [plan.hp.rollValue], subtotal: plan.hp.rollValue }] : [];
		const { knownSpells, skillEntries, changes } = withPicks(state, plan.choices, content);
		const { addedSpells, preparedSpells, skillsByHand } = changes;
		const openChoices = withOpenChoices(
			readOpenChoices(settings.openChoices),
			(plan.open ?? []).map((slot) => ({ slot, characterLevel })),
		);
		// Without the numbers set by hand: they can be cleared before the level-up is undone.
		const slotsBefore = slotsAfterNumbers(state.spellSlots, state.numberOverrides, {}, slotsFor(classes, content, {}, {}));
		const featureIds: string[] = [];
		let hpRollId = "";
		let out: LevelUpRecord | null = null;
		await inTransaction(async (tx) => {
			await charDb.upsertCharacterClass(characterId, plan.classId, fromLevel + 1, order, subclassAfter, tx);
			hpRollId = await charDb.addHpRoll({
				characterId,
				classId: plan.classId,
				characterLevel,
				method: plan.hp.method,
				rollValue: plan.hp.rollValue,
				conModifierSnapshot: plan.conAfter,
			}, tx);
			for (const { slot, value } of plan.choices) {
				for (const row of choiceFeatureRows(characterId, slot, value, content, characterLevel)) featureIds.push(await charDb.addCharacterFeature(row, tx));
			}
			await charDb.saveCharacterState(characterId, {
				...state,
				currentHp,
				knownSpells,
				skillEntries,
				spellSlots: slotsFor(after, content, state.spellSlots, state.numberOverrides),
			}, tx);
			await charDb.saveCharacterSettings(characterId, {
				...settings,
				levelUpHp: plan.hp.method === "rolled" ? "roll" : "fixed",
				...(Object.keys(plan.spellLists ?? {}).length ? { spellLists: { ...settings.spellLists, ...plan.spellLists } } : {}),
				...(openChoices.length ? { openChoices } : {}),
			}, tx);
			out = { classId: plan.classId, fromLevel, order, subclassBefore, characterLevel, hpRollId, hpGain, currentGain: currentHp - state.currentHp, featureIds, addedSpells, ...(preparedSpells.length ? { preparedSpells } : {}), ...(skillsByHand.length ? { skillsByHand } : {}), slotsBefore };
			// The record is the only way back, so it commits with the level-up or not at all.
			await charDb.addRollHistoryEntry({
				characterId,
				rollType: LEVEL_UP_ROLL_TYPE,
				label: `Level up: ${className} ${fromLevel + 1} (level ${characterLevel})`,
				components,
				grandTotal: hpGain,
				advantageState: null,
				rawD20Rolls: null,
				modifiers: null,
				context: { levelUp: out },
			}, tx);
		});
		// Assigned inside the transaction callback, which TypeScript can't follow.
		const saved = out as LevelUpRecord | null;
		if (!saved) throw new Error("Level-up wasn't recorded");
		return saved;
	});
	await reloadCharacter(characterId);
	return record;
}

/**
 * The level-up that can be undone now, read from Roll history.
 *
 * Side effect: reads Roll history and the character's classes.
 *
 * @param characterId - The character.
 * @returns The entry, or null when none can be undone.
 * @throws When a read fails.
 */
export async function latestUndoableLevelUp(characterId: string): Promise<RollHistoryEntry | null> {
	const [entries, classes] = await Promise.all([charDb.getRollHistory(characterId, UNDO_LOOKBACK), charDb.getCharacterClasses(characterId)]);
	return undoableLevelUp(entries, classes.reduce((s, c) => s + c.level, 0));
}

/**
 * Undoes a level-up: the class goes back a level (or is removed when it was
 * new) with its old subclass, the hit point record, feature rows and spells it
 * added are removed, spells it prepared are unprepared, skills it raised go back to what was set by hand, slots go back to what they were (less any used since), hit
 * dice spent from a die it added are forgotten, current HP drops by what it
 * gained (and to the old maximum at most), and its Roll history entry is deleted.
 *
 * Changes logged after the level-up saved HP that included its gain, so those
 * entries are corrected too, and undoing them later doesn't bring it back. The
 * level-up before this one stays locked: this one already ended its undo.
 *
 * Choices the level brought go with it, whether they were still open or made
 * since. Choices made since for earlier levels stay, apart from what this level
 * added to them.
 *
 * Side effects: writes characterClasses, characterHpRolls, characterFeatures,
 * characterState, characterSettings and later Roll history entries; deletes the Roll history entry (and those of choices made for it); reloads the open character and Home's list.
 *
 * @param characterId - The character.
 * @param entry - The level-up's Roll history entry.
 * @param content - The builder content (caster types).
 * @returns True when undone; false when it can no longer be undone (a long rest or another level-up came after).
 * @throws When a read or write fails (nothing is changed).
 */
export async function undoLevelUp(characterId: string, entry: RollHistoryEntry, content: Pick<BuilderContent, "classes">): Promise<boolean> {
	const done = await oneAtATime(characterId, async () => {
		const record = levelUpRecordOf(entry);
		const still = await latestUndoableLevelUp(characterId);
		if (!record || still?.id !== entry.id) return false;
		const [classes, state, character, features, hpRolls, settings, history] = await Promise.all([
			charDb.getCharacterClasses(characterId),
			charDb.getCharacterState(characterId),
			charDb.getCharacter(characterId),
			charDb.getCharacterFeatures(characterId),
			charDb.getCharacterHpRolls(characterId),
			charDb.getCharacterSettings(characterId),
			charDb.getRollHistory(characterId, UNDO_LOOKBACK),
		]);
		const at = history.findIndex((e) => e.id === entry.id);
		// Choices made since: the ones this level brought go with it, the ones from earlier levels stay.
		const since = history.slice(0, at).flatMap((e) => {
			const choice = choiceRecordOf(e);
			return choice ? [{ entry: e, choice }] : [];
		});
		const own = since.filter(({ choice }) => choice.choice.characterLevel === record.characterLevel);
		const kept = since.filter((c) => !own.includes(c));
		// A subclass left for later at an earlier level and picked since isn't this level's to take.
		const keepsSubclass = kept.some(({ choice }) => choice.choice.slot.kind === "subclass" && choice.choice.slot.classId === record.classId);
		const after =
			record.fromLevel === 0
				? classes.filter((c) => c.classId !== record.classId)
				: classes.map((c) => (c.classId === record.classId ? { ...c, level: record.fromLevel, subclassId: keepsSubclass ? c.subclassId : record.subclassBefore } : c));
		const goneFeatures = [...own.flatMap(({ choice }) => choice.featureIds), ...record.featureIds];
		// Newest first, so a spell a later choice prepared is unprepared before the one that added it goes.
		const picks = [...own.map(({ choice }) => choice), record].reduce(withoutPicks, { knownSpells: state.knownSpells, skillEntries: state.skillEntries });
		// Hit points came from the choices and the level, so each takes its part out of everything logged after it.
		let currentHp = state.currentHp;
		let newer = history.slice(0, at);
		for (const { entry: made, choice } of own) {
			const i = newer.findIndex((e) => e.id === made.id);
			const out = withoutGain(newer.slice(0, i), currentHp, choice);
			currentHp = out.currentHp;
			newer = [...out.later, ...newer.slice(i + 1)];
		}
		const out = withoutGain(newer, currentHp, { currentGain: record.currentGain ?? record.hpGain, hpGain: record.hpGain });
		currentHp = out.currentHp;
		newer = out.later;
		const gear = await loadGear(state, true);
		const featuresAfter = features.filter((f) => !goneFeatures.includes(f.id));
		const rollsAfter = hpRolls.filter((h) => h.id !== record.hpRollId);
		const computedAfter = computedMaxHpFor(
			character,
			after,
			featuresAfter,
			rollsAfter,
			settings,
			await loadRuleFeatures(character, after, true),
			state.numberOverrides,
			gear,
		);
		// HP healed since can be above the maximum the character goes back to.
		const maxAfter = effectiveMaxHp(computedAfter, state.maxHpOverride);
		const keptFeatures = new Set(kept.flatMap(({ choice }) => choice.featureIds));
		const keptSubclasses = new Set(kept.flatMap(({ choice }) => (choice.choice.slot.kind === "subclass" ? [choice.choice.slot.classId] : [])));
		/**
		 * The hit points the choices that stay give. Items, spells and numbers set by hand are left out:
		 * an Amulet of Health put on since changes the maximum too, but that isn't the choices' doing.
		 *
		 * @param at - The classes, with or without this level.
		 * @param rows - The features at that level.
		 * @param rolls - The HP rolls at that level.
		 * @returns The maximum with the choices, less the maximum without them.
		 */
		const keptHp = async (at: typeof classes, rows: typeof features, rolls: typeof hpRolls) => {
			const bare = at.map((c) => (keptSubclasses.has(c.classId) ? { ...c, subclassId: null } : c));
			const [rules, bareRules] = await Promise.all([loadRuleFeatures(character, at, true), loadRuleFeatures(character, bare, true)]);
			return (
				computedMaxHpFor(character, at, rows, rolls, settings, rules, {}, NO_GEAR) -
				computedMaxHpFor(character, bare, rows.filter((f) => !keptFeatures.has(f.id)), rolls, settings, bareRules, {}, NO_GEAR)
			);
		};
		// A Constitution increase chosen since for an earlier level counted this level too, and that part goes with the level.
		let extra = kept.length ? (await keptHp(classes, features, hpRolls)) - (await keptHp(after, featuresAfter, rollsAfter)) : 0;
		const removed = new Set([...own.flatMap(({ choice }) => choice.addedSpells), ...record.addedSpells].map(spellKey));
		let openChoices = readOpenChoices(settings.openChoices).filter((c) => c.characterLevel !== record.characterLevel);
		// How many picks of each choice came back below, for the records of later picks from the same choice.
		const back = new Map<string, number>();
		// Oldest first, so a later pick knows how many of an earlier one came back.
		for (const { entry: made, choice } of [...kept].reverse()) {
			const slotKey = choice.choice.slot.key;
			const less = Math.max(0, Math.min(extra, choice.hpGain));
			extra -= less;
			const more = back.get(slotKey) ?? 0;
			if (less || more) {
				const smaller = {
					...choice,
					// Undoing this pick later opens as many as there were before it, and those that came back.
					...(more ? { choice: { ...choice.choice, slot: { ...choice.choice.slot, count: choice.choice.slot.count + more } } } : {}),
					hpGain: choice.hpGain - less,
					currentGain: Math.max(0, choice.currentGain - less),
				};
				newer = newer.map((e) => (e.id === made.id ? { ...e, context: { ...(e.context as object), choice: smaller } } : e));
			}
			if (less) {
				// Like the level's own hit points: what a drop to 0 HP used up since isn't taken off twice.
				const i = newer.findIndex((e) => e.id === made.id);
				const out = withoutGain(newer.slice(0, i), currentHp, { hpGain: less, currentGain: Math.min(less, choice.currentGain) });
				currentHp = out.currentHp;
				newer = [...out.later, ...newer.slice(i)];
			}
			// It prepared a spell that goes away with the level, so that pick is open again.
			const lost = choice.preparedSpells.filter((s) => removed.has(spellKey(s))).length;
			const still = openChoices.find((c) => c.slot.key === slotKey)?.slot.count ?? 0;
			if (lost) back.set(slotKey, more + lost);
			if (lost) openChoices = withOpenChoices(openChoices, [{ ...choice.choice, slot: { ...choice.choice.slot, count: still + lost } }]);
		}
		const dice = after.map((c) => ({ hitDie: content.classes.find((x) => x.id === c.classId)?.hitDie, level: c.level }));
		/**
		 * Spent hit dice within what the classes give (left alone when a class's die isn't known).
		 *
		 * @param used - The spent dice.
		 * @returns The spent dice to save.
		 */
		const keepDice = (used: Record<string, number>) =>
			dice.every((d): d is { hitDie: number; level: number } => typeof d.hitDie === "number") ? clampHitDiceUsed(used, dice, state.numberOverrides) : used;
		const ownEntries = new Set(own.map((c) => c.entry.id));
		const later = newer
			.map((e) => {
				const patch = (e.context as { undoPatch?: UndoPatch } | null)?.undoPatch;
				return patch?.hitDiceUsed ? { ...e, context: { ...(e.context as object), undoPatch: { ...patch, hitDiceUsed: keepDice(patch.hitDiceUsed) } } } : e;
			})
			.filter((e) => !ownEntries.has(e.id) && !history.includes(e));
		const older = history.slice(at + 1).find((e) => levelUpRecordOf(e));
		await inTransaction(async (tx) => {
			if (record.fromLevel === 0) await charDb.removeCharacterClass(characterId, record.classId, tx);
			else await charDb.upsertCharacterClass(characterId, record.classId, record.fromLevel, record.order, after.find((c) => c.classId === record.classId)?.subclassId ?? null, tx);
			await charDb.deleteHpRoll(record.hpRollId, tx);
			for (const id of goneFeatures) await charDb.removeCharacterFeature(id, tx);
			await charDb.saveCharacterState(characterId, {
				...state,
				...picks,
				currentHp: hpAfterUndo(currentHp, 0, maxAfter),
				spellSlots: record.slotsBefore
					// As if they were just set by hand, so clearing them later goes back to the slots from before the level-up.
					? slotsAfterNumbers(slotsAfterUndo(state.spellSlots, record.slotsBefore), {}, state.numberOverrides, {})
					: slotsFor(after, content, state.spellSlots, state.numberOverrides),
				hitDiceUsed: keepDice(state.hitDiceUsed ?? {}),
			}, tx);
			if (settings.openChoices) await charDb.saveCharacterSettings(characterId, { ...settings, openChoices }, tx);
			for (const id of ownEntries) await charDb.deleteRollHistoryEntry(id, tx);
			for (const e of later) await charDb.updateRollHistoryContext(e.id, e.context, tx);
			if (older) await charDb.updateRollHistoryContext(older.id, { ...(older.context as object), levelUp: { ...levelUpRecordOf(older), superseded: true } }, tx);
			await charDb.deleteRollHistoryEntry(entry.id, tx);
		});
		return true;
	});
	await reloadCharacter(characterId);
	return done;
}
