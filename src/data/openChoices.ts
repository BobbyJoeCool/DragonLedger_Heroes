/**
 * Choices left for later, on a finished character: what each can pick from
 * (as at the level it came from), making one with its Roll history entry,
 * undoing the latest one until the next long rest or level-up, and turning one
 * down or bringing it back. Writes run in the character's queue so they don't
 * race other saves.
 */

import * as charDb from "../db/characterDb";
import { inTransaction } from "../db/transaction";
import { levelChoices, type ChoiceSlot } from "../engine/builder";
import { effectiveMaxHp } from "../engine/hp";
import { CHOICE_ROLL_TYPE, choiceRecordOf, hpAfterUndo, undoableChoice, withoutGain, type ChoiceRecord } from "../engine/levelUp";
import { characterLevelAt, readOpenChoices, withOpenChoices, type OpenChoice } from "../engine/openChoices";
import type { ResolvedEffects } from "../engine/mechanicalEffects";
import type { SpellLists } from "../engine/spellLists";
import type { ChoiceValue } from "../screens/wizard/WizardState";
import { computedMaxHpFor } from "../store/characterStore";
import type { AbilityScores, Character, CharacterClass, CharacterFeature, CharacterHpRoll, CharacterState, RollHistoryEntry } from "../types/character";
import {
	alreadyTaken,
	choiceClass,
	choiceFeatureRows,
	choiceSummary,
	featBlocks,
	prerequisiteContext,
	proficientSkills,
	proficientTools,
	unavailableIds,
	unpreparedSpells,
	type BuilderContent,
} from "./builder";
import { oneAtATime } from "./characterQueue";
import { choiceTitle } from "./choiceOptions";
import { reloadCharacter, withPicks, withoutPicks } from "./choiceWrites";
import { loadRuleFeatures } from "./ruleFeatures";

/** How far back undo looks for a choice. */
const UNDO_LOOKBACK = 1000;

/** The character making a choice, as the store holds it. */
export interface ChoosingCharacter {
	character: Pick<Character, "backgroundId">;
	classes: CharacterClass[];
	state: CharacterState;
	features: CharacterFeature[];
	hpRolls: CharacterHpRoll[];
	scores: AbilityScores;
	proficiencies: ResolvedEffects["proficiencies"];
}

/**
 * What an open choice leaves out and greys out. Feats are checked against the
 * classes and level the character had when the choice came up; what the
 * character has now (spells, skills, feats, scores) is what can't be picked again.
 *
 * @param choice - The open choice.
 * @param who - The character.
 * @param content - The builder content.
 * @returns The ids left out, why feats can't be taken, and the spellbook's unprepared spells.
 */
export function openChoiceLimits(choice: OpenChoice, who: ChoosingCharacter, content: BuilderContent): { taken: string[]; featBlocks: Record<string, string>; book: string[] } {
	const { slot, characterLevel } = choice;
	const known = who.state.knownSpells;
	const entries = who.state.skillEntries ?? [];
	const classes = [...who.classes].sort((a, b) => a.order - b.order);
	const blocked = unavailableIds(
		{
			classes,
			backgroundId: who.character.backgroundId,
			proficiencies: who.proficiencies,
			skills: proficientSkills(entries, who.proficiencies),
			tools: proficientTools(entries, who.proficiencies, content.backgrounds.find((b) => b.id === who.character.backgroundId), content.items),
		},
		slot,
		content,
	);
	const then = classes
		.map((c) => ({ ...c, level: who.hpRolls.filter((r) => r.classId === c.classId && r.characterLevel <= characterLevel).length }))
		.filter((c) => c.level > 0);
	return {
		// Prepared spells are picked from spells the class has, which every other list leaves out.
		taken: slot.kind === "prepared" ? blocked : [...blocked, ...alreadyTaken(who.features, known, slot.classId, content)],
		// A character without hit point records (an import) is checked as it is now.
		featBlocks: featBlocks(slot, prerequisiteContext(then.length ? then : classes, characterLevel, who.scores, content), content),
		book: unpreparedSpells(known, slot.classId),
	};
}

/**
 * The choices a subclass brings when it's picked after its level: everything
 * its features offer up to the class's level now.
 *
 * @param cls - The class row on the character, with the subclass.
 * @param hpRolls - The character's hit point records.
 * @param content - The builder content.
 * @returns The choices.
 */
function subclassBrings(cls: CharacterClass, hpRolls: readonly CharacterHpRoll[], content: BuilderContent): OpenChoice[] {
	const row = content.classes.find((c) => c.id === cls.classId);
	const subclass = content.subclasses.find((s) => s.id === cls.subclassId);
	if (!row || !subclass) return [];
	const without = new Set(levelChoices(choiceClass(row), content.features, 0, cls.level).map((s) => s.key));
	return levelChoices(choiceClass(row, subclass), content.features, 0, cls.level)
		.filter((s) => !without.has(s.key))
		.map((slot) => ({ slot, characterLevel: characterLevelAt(hpRolls, cls.classId, slot.level) }));
}

/**
 * The names of what was picked, for the Roll history entry.
 *
 * @param slot - The choice.
 * @param value - What was picked.
 * @param content - The builder content.
 * @returns "+2 Strength", "Grappler", "Shield, Sleep".
 */
function pickedNames(slot: ChoiceSlot, value: ChoiceValue, content: BuilderContent): string {
	const names = Object.fromEntries([...content.feats, ...content.items, ...content.spells, ...content.subclasses].map((x) => [x.id, x.name]));
	return choiceSummary(slot.kind === "subclass" ? { ids: value.subclassId ? [value.subclassId] : [] } : value, names);
}

/**
 * Makes a choice that was left for later, in whole or in part, and records it
 * in Roll history so it can be undone. A list picked in part leaves the rest
 * open; a subclass adds the choices its features bring. Current HP goes up with
 * the maximum, except at 0 HP or with a maximum set by hand.
 *
 * Side effects: in one transaction, writes characterFeatures, characterState,
 * characterSettings, characterClasses (a subclass) and the Roll history entry;
 * then reloads the open character and Home's list.
 *
 * @param characterId - The character.
 * @param key - The open choice's slot key.
 * @param value - What was picked.
 * @param content - The builder content.
 * @param spellLists - Spell lists switched to while choosing, by class id, remembered for the next time.
 * @returns True when saved; false when the choice isn't open any more.
 * @throws When a read or write fails (nothing is saved).
 */
export async function makeOpenChoice(characterId: string, key: string, value: ChoiceValue, content: BuilderContent, spellLists: SpellLists = {}): Promise<boolean> {
	const done = await oneAtATime(characterId, async () => {
		const [classes, state, settings, hpRolls, character, features] = await Promise.all([
			charDb.getCharacterClasses(characterId),
			charDb.getCharacterState(characterId),
			charDb.getCharacterSettings(characterId),
			charDb.getCharacterHpRolls(characterId),
			charDb.getCharacter(characterId),
			charDb.getCharacterFeatures(characterId),
		]);
		const list = readOpenChoices(settings.openChoices);
		const choice = list.find((c) => c.slot.key === key && !c.turnedDown);
		const cls = classes.find((c) => c.classId === choice?.slot.classId);
		if (!choice || !cls) return false;
		const { slot } = choice;
		const pick: ChoiceValue = value.ids ? { ...value, ids: value.ids.slice(0, slot.count) } : value;
		const rows = choiceFeatureRows(characterId, slot, pick, content, choice.characterLevel);
		const { changes, ...picked } = withPicks(state, [{ slot, value: pick }], content);
		const chosen = slot.kind === "subclass" && pick.subclassId ? { ...cls, subclassId: pick.subclassId } : cls;
		const after = classes.map((c) => (c === cls ? chosen : c));
		const brought = chosen === cls ? [] : subclassBrings(chosen, hpRolls, content);
		const max = computedMaxHpFor(character, classes, features, hpRolls, settings, await loadRuleFeatures(character, classes), state.numberOverrides);
		const maxAfter = computedMaxHpFor(character, after, [...features, ...rows.map((r) => ({ ...r, id: "" }))], hpRolls, settings, await loadRuleFeatures(character, after), state.numberOverrides);
		const hpGain = Math.max(0, maxAfter - max);
		// Like leveling up, this isn't healing: a character at 0 HP is still dying.
		const currentGain = state.currentHp > 0 && (state.maxHpOverride ?? null) === null ? hpGain : 0;
		const left = slot.count - (pick.ids?.length ?? slot.count);
		const rest = left > 0 ? list : list.filter((c) => c !== choice);
		await inTransaction(async (tx) => {
			if (chosen !== cls) await charDb.upsertCharacterClass(characterId, cls.classId, cls.level, cls.order, chosen.subclassId, tx);
			const featureIds: string[] = [];
			for (const row of rows) featureIds.push(await charDb.addCharacterFeature(row, tx));
			await charDb.saveCharacterState(characterId, { ...state, ...picked, currentHp: state.currentHp + currentGain }, tx);
			await charDb.saveCharacterSettings(
				characterId,
				{
					...settings,
					openChoices: withOpenChoices(rest, [...(left > 0 ? [{ ...choice, slot: { ...slot, count: left } }] : []), ...brought]),
					...(Object.keys(spellLists).length ? { spellLists: { ...settings.spellLists, ...spellLists } } : {}),
				},
				tx,
			);
			const record: ChoiceRecord = { choice, hpGain, currentGain, featureIds, ...changes, addedChoices: brought.map((c) => c.slot.key) };
			// The record is the only way back, so it commits with the choice or not at all.
			await charDb.addRollHistoryEntry(
				{
					characterId,
					rollType: CHOICE_ROLL_TYPE,
					label: `${choiceTitle(slot)}: ${pickedNames(slot, pick, content)}`,
					components: [],
					grandTotal: null,
					advantageState: null,
					rawD20Rolls: null,
					modifiers: null,
					context: { choice: record },
				},
				tx,
			);
		});
		return true;
	});
	await reloadCharacter(characterId);
	return done;
}

/**
 * The late choice that can be undone now, read from Roll history.
 *
 * Side effect: reads Roll history.
 *
 * @param characterId - The character.
 * @returns The entry, or null when none can be undone.
 * @throws When the read fails.
 */
export async function latestUndoableChoice(characterId: string): Promise<RollHistoryEntry | null> {
	return undoableChoice(await charDb.getRollHistory(characterId, UNDO_LOOKBACK));
}

/**
 * Undoes the latest choice made later: what it added goes, and the choice is
 * open again. Hit points it gave also come out of the changes logged since.
 *
 * Side effects: writes characterFeatures, characterState, characterSettings,
 * characterClasses (a subclass) and later Roll history entries; deletes the
 * Roll history entry; reloads the open character and Home's list.
 *
 * @param characterId - The character.
 * @param entry - The choice's Roll history entry.
 * @returns True when undone; false when it can no longer be undone (a long rest, a level-up or another choice came after).
 * @throws When a read or write fails (nothing is changed).
 */
export async function undoOpenChoice(characterId: string, entry: RollHistoryEntry): Promise<boolean> {
	const done = await oneAtATime(characterId, async () => {
		const history = await charDb.getRollHistory(characterId, UNDO_LOOKBACK);
		// The saved record, not the one the screen read: an undone level-up can have changed it.
		const saved = undoableChoice(history);
		const record = saved && choiceRecordOf(saved);
		if (!record || saved.id !== entry.id) return false;
		const [classes, state, settings, hpRolls, character, features] = await Promise.all([
			charDb.getCharacterClasses(characterId),
			charDb.getCharacterState(characterId),
			charDb.getCharacterSettings(characterId),
			charDb.getCharacterHpRolls(characterId),
			charDb.getCharacter(characterId),
			charDb.getCharacterFeatures(characterId),
		]);
		const { slot } = record.choice;
		const cls = slot.kind === "subclass" ? classes.find((c) => c.classId === slot.classId) : undefined;
		const after = classes.map((c) => (c === cls ? { ...c, subclassId: null } : c));
		const { currentHp, later } = withoutGain(history.slice(0, history.indexOf(saved)), state.currentHp, record);
		const maxAfter = computedMaxHpFor(
			character,
			after,
			features.filter((f) => !record.featureIds.includes(f.id)),
			hpRolls,
			settings,
			await loadRuleFeatures(character, after),
			state.numberOverrides,
		);
		const list = readOpenChoices(settings.openChoices).filter((c) => !record.addedChoices.includes(c.slot.key));
		await inTransaction(async (tx) => {
			if (cls) await charDb.upsertCharacterClass(characterId, cls.classId, cls.level, cls.order, null, tx);
			for (const id of record.featureIds) await charDb.removeCharacterFeature(id, tx);
			await charDb.saveCharacterState(characterId, { ...state, ...withoutPicks(state, record), currentHp: hpAfterUndo(currentHp, 0, effectiveMaxHp(maxAfter, state.maxHpOverride)) }, tx);
			await charDb.saveCharacterSettings(characterId, { ...settings, openChoices: withOpenChoices(list, [record.choice]) }, tx);
			for (const e of later) if (!history.includes(e)) await charDb.updateRollHistoryContext(e.id, e.context, tx);
			await charDb.deleteRollHistoryEntry(saved.id, tx);
		});
		return true;
	});
	await reloadCharacter(characterId);
	return done;
}

/**
 * Turns an open choice down, or brings one back. Nothing else changes, so
 * there's nothing to undo: the player can switch it any time.
 *
 * Side effects: writes characterSettings; reloads the open character and Home's list.
 *
 * @param characterId - The character.
 * @param key - The choice's slot key.
 * @param turnedDown - True to turn it down, false to bring it back.
 * @returns Resolves when saved.
 * @throws When a read or write fails.
 */
export async function turnDownChoice(characterId: string, key: string, turnedDown: boolean): Promise<void> {
	await oneAtATime(characterId, async () => {
		const settings = await charDb.getCharacterSettings(characterId);
		const openChoices = readOpenChoices(settings.openChoices).map(({ turnedDown: was, ...c }) => ((c.slot.key === key ? turnedDown : was) ? { ...c, turnedDown: true } : c));
		await charDb.saveCharacterSettings(characterId, { ...settings, openChoices });
	});
	await reloadCharacter(characterId);
}
