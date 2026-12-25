/**
 * Level up's writes: applying a level (class level and subclass, hit points,
 * a feature row for each choice, new spells and slots, current HP) with a Roll
 * history entry recording what changed, and undoing the latest level-up from
 * that record until the next long rest. Runs in the character's queue so it
 * doesn't race other saves.
 */

import * as charDb from "../db/characterDb";
import { oneAtATime } from "./characterQueue";
import { computedMaxHpFor, useCharacterStore } from "../store/characterStore";
import { loadRuleFeatures } from "./ruleFeatures";
import { withEditedText } from "../engine/featureText";
import { choiceFeatureRows, levelUpFeatureHp, withChosenSkills, withChosenSpells, type BuilderContent } from "./builder";
import { spellSlotsFor, type ChoiceSlot } from "../engine/builder";
import { LEVEL_UP_ROLL_TYPE, clampHitDiceUsed, hpAfterLevelUp, hpAfterUndo, levelUpHpGain, levelUpRecordOf, savedHpAfterUndo, slotsAfterUndo, undoableLevelUp, type HpLimit, type LevelUpRecord } from "../engine/levelUp";
import { effectiveMaxHp } from "../engine/hp";
import type { SpellLists } from "../engine/spellLists";
import type { UndoPatch } from "../engine/undo";
import type { CharacterClass, RollComponent, RollHistoryEntry } from "../types/character";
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
}

/** How far back undo looks for the level-up. */
const UNDO_LOOKBACK = 1000;

/**
 * Spell slots for a set of class rows.
 *
 * @param classes - The character's classes.
 * @param content - The builder content (caster types).
 * @param before - The slots now.
 * @returns The new slots.
 */
function slotsFor(classes: Pick<CharacterClass, "classId" | "level">[], content: Pick<BuilderContent, "classes">, before: Parameters<typeof spellSlotsFor>[1]) {
	return spellSlotsFor(
		classes.map((c) => ({ casterType: content.classes.find((x) => x.id === c.classId)?.casterType ?? null, level: c.level })),
		before,
	);
}

/**
 * Reloads the open character (when it's this one) and Home's list, ignoring a failed reload.
 *
 * Side effects: reads the character and the list into the store.
 *
 * @param characterId - The character.
 * @returns Resolves when reloaded.
 */
async function reload(characterId: string): Promise<void> {
	const store = useCharacterStore.getState();
	try {
		if (store.activeCharacterId === characterId) await store.loadCharacter(characterId);
		await store.loadCharacterList();
	} catch {
		// The save stands; the sheet reloads the next time it opens.
	}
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
			levelUpFeatureHp(character, withEditedText(features, settings.featureOverrides), classes, plan.classId, plan.choices, content),
		);
		const currentHp = (state.maxHpOverride ?? null) === null ? hpAfterLevelUp(state.currentHp, hpGain) : state.currentHp;
		const className = content.classes.find((c) => c.id === plan.classId)?.name ?? "class";
		const components: RollComponent[] =
			plan.hp.method === "rolled" ? [{ label: "Hit points", formula: `1d${plan.hp.die}`, rolls: [plan.hp.rollValue], subtotal: plan.hp.rollValue }] : [];
		const had = state.knownSpells;
		const known = plan.choices.reduce((list, { slot, value }) => withChosenSpells(list, slot, value, content), had);
		// New spells go on the end of the list; the ones before them stay in place.
		const addedSpells: LevelUpRecord["addedSpells"] = known.slice(had.length).map((k) => ({ contentId: k.contentId, sourceClassId: plan.classId }));
		const preparedSpells = known
			.slice(0, had.length)
			.filter((k, i) => k.isPrepared && !had[i].isPrepared)
			.map((k) => ({ contentId: k.contentId, sourceClassId: plan.classId }));
		const skillsHad = state.skillEntries ?? [];
		const skillEntries = plan.choices.reduce((list, { slot, value }) => withChosenSkills(list, slot, value, content.items), skillsHad);
		// Entries keep their order, so each one is compared with itself.
		const skillsByHand = skillsHad.flatMap((e, i) => (e.proficiency && !skillEntries[i].proficiency ? [{ id: e.id, proficiency: e.proficiency }] : []));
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
				knownSpells: known,
				skillEntries,
				spellSlots: slotsFor(after, content, state.spellSlots),
			}, tx);
			await charDb.saveCharacterSettings(characterId, {
				...settings,
				levelUpHp: plan.hp.method === "rolled" ? "roll" : "fixed",
				...(Object.keys(plan.spellLists ?? {}).length ? { spellLists: { ...settings.spellLists, ...plan.spellLists } } : {}),
			}, tx);
			out = { classId: plan.classId, fromLevel, order, subclassBefore, characterLevel, hpRollId, hpGain, currentGain: currentHp - state.currentHp, featureIds, addedSpells, ...(preparedSpells.length ? { preparedSpells } : {}), ...(skillsByHand.length ? { skillsByHand } : {}), slotsBefore: state.spellSlots };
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
	await reload(characterId);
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
 * Side effects: writes characterClasses, characterHpRolls, characterFeatures,
 * characterState and later Roll history entries; deletes the Roll history entry; reloads the open character and Home's list.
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
		const after = record.fromLevel === 0 ? classes.filter((c) => c.classId !== record.classId) : classes.map((c) => (c.classId === record.classId ? { ...c, level: record.fromLevel, subclassId: record.subclassBefore } : c));
		const removed = new Set(record.addedSpells.map((s) => `${s.sourceClassId}|${s.contentId}`));
		const unprepared = new Set((record.preparedSpells ?? []).map((s) => `${s.sourceClassId}|${s.contentId}`));
		const byHand = new Map((record.skillsByHand ?? []).map((s) => [s.id, s.proficiency]));
		// HP healed since can be above the maximum the character goes back to.
		const maxAfter = effectiveMaxHp(
			computedMaxHpFor(
				character,
				after,
				features.filter((f) => !record.featureIds.includes(f.id)),
				hpRolls.filter((h) => h.id !== record.hpRollId),
				settings,
				await loadRuleFeatures(character, after),
			),
			state.maxHpOverride,
		);
		const currentGain = record.currentGain ?? record.hpGain;
		const dice = after.map((c) => ({ hitDie: content.classes.find((x) => x.id === c.classId)?.hitDie, level: c.level }));
		/**
		 * Spent hit dice within what the classes give (left alone when a class's die isn't known).
		 *
		 * @param used - The spent dice.
		 * @returns The spent dice to save.
		 */
		const keepDice = (used: Record<string, number>) =>
			dice.every((d): d is { hitDie: number; level: number } => typeof d.hitDie === "number") ? clampHitDiceUsed(used, dice) : used;
		const at = history.findIndex((e) => e.id === entry.id);
		// Entries are newest first: those before it came later, those after it are older.
		const changes = history.slice(0, at).flatMap((e) => {
			const patch = (e.context as { undoPatch?: UndoPatch } | null)?.undoPatch;
			return patch && (patch.currentHp !== undefined || patch.hitDiceUsed) ? [{ entry: e, patch }] : [];
		});
		// Oldest first, because a drop to 0 HP uses the gain up, and healing past the old maximum gets it back.
		const hpChanges = changes.filter((c) => c.patch.currentHp !== undefined).reverse();
		/**
		 * The maximum without the level-up when a change was made.
		 *
		 * @param e - The change's entry.
		 * @returns The maximum set by hand then, or the computed one less the level-up's part. Infinity for entries that don't say.
		 */
		const maxWithout = (e: RollHistoryEntry) => {
			const { maxHp } = (e.context ?? {}) as { maxHp?: HpLimit };
			return maxHp && maxHp.computed > 0 ? effectiveMaxHp(maxHp.computed - record.hpGain, maxHp.byHand) : Infinity;
		};
		// A change saves the HP from before it, so each HP comes from the change before that one (the first from the level-up).
		const saved = savedHpAfterUndo(
			[...hpChanges.map((c) => c.patch.currentHp ?? 0), state.currentHp].map((hp, i) => ({ hp, maxWithout: i ? maxWithout(hpChanges[i - 1].entry) : Infinity })),
			currentGain,
			record.hpGain,
		);
		const savedHp = new Map(hpChanges.map((c, i) => [c.entry.id, saved[i]]));
		const later = changes.map(({ entry: e, patch }) => {
			const currentHp = savedHp.get(e.id);
			const undoPatch: UndoPatch = {
				...patch,
				...(currentHp !== undefined ? { currentHp } : {}),
				...(patch.hitDiceUsed ? { hitDiceUsed: keepDice(patch.hitDiceUsed) } : {}),
			};
			return { id: e.id, context: { ...(e.context as object), undoPatch } };
		});
		const older = history.slice(at + 1).find((e) => levelUpRecordOf(e));
		await inTransaction(async (tx) => {
			if (record.fromLevel === 0) await charDb.removeCharacterClass(characterId, record.classId, tx);
			else await charDb.upsertCharacterClass(characterId, record.classId, record.fromLevel, record.order, record.subclassBefore, tx);
			await charDb.deleteHpRoll(record.hpRollId, tx);
			for (const id of record.featureIds) await charDb.removeCharacterFeature(id, tx);
			await charDb.saveCharacterState(characterId, {
				...state,
				currentHp: hpAfterUndo(saved[saved.length - 1], 0, maxAfter),
				knownSpells: state.knownSpells
					.filter((k) => !removed.has(`${k.sourceClassId}|${k.contentId}`))
					.map((k) => (unprepared.has(`${k.sourceClassId}|${k.contentId}`) ? { ...k, isPrepared: false } : k)),
				// One set by hand again since then stays as it is.
				skillEntries: (state.skillEntries ?? []).map((e) => (e.kind === "skill" && !e.proficiency && byHand.has(e.id) ? { ...e, proficiency: byHand.get(e.id)! } : e)),
				spellSlots: record.slotsBefore ? slotsAfterUndo(state.spellSlots, record.slotsBefore) : slotsFor(after, content, state.spellSlots),
				hitDiceUsed: keepDice(state.hitDiceUsed ?? {}),
			}, tx);
			for (const e of later) await charDb.updateRollHistoryContext(e.id, e.context, tx);
			if (older) await charDb.updateRollHistoryContext(older.id, { ...(older.context as object), levelUp: { ...levelUpRecordOf(older), superseded: true } }, tx);
			await charDb.deleteRollHistoryEntry(entry.id, tx);
		});
		return true;
	});
	await reload(characterId);
	return done;
}
