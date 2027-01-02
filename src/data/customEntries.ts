/**
 * Writing custom entries: create (blank or as a copy), edit, delete and put
 * back. Every change raises the content revision, so the Compendium, the
 * pickers and an open character read their content again. What a new text means
 * for the characters who have the entry is saved too: a condition that now
 * brings Incapacitated ends their concentration.
 */

import * as charDb from "../db/characterDb";
import { getById, type ContentTableName } from "../db/contentDb";
import { CUSTOM_TABLES, deleteCustomEntry, getEntryUsers, insertCustomEntry, readConditionRows, restoreCustomEntry, updateCustomEntry, type EntryFields } from "../db/customEntryDb";
import { CUSTOM_SOURCE_ID, type CustomKind } from "../engine/customEntries";
import { conditionsWithin, type ConditionRows } from "../engine/conditionEffects";
import { effectiveMaxHp } from "../engine/hp";
import { normalizeVitals } from "../engine/vitals";
import { computedMaxHpFor } from "../store/characterStore";
import { useContentStore } from "../store/contentStore";
import type { ContentCondition } from "../types/content";
import { newId } from "../utils/uuid";
import { saveStateOf, stateOf } from "./addToCharacter";
import { oneAtATime } from "./characterQueue";
import { loadGear } from "./gear";
import { loadRuleFeatures } from "./ruleFeatures";

export { getEntryUsers };

/** What a blank entry of each kind has in the columns its form doesn't ask for. */
const BLANK: Record<CustomKind, EntryFields> = { condition: { featureIds: "[]", description: null, extraData: null } };

/** An entry's whole content row. */
export type EntryRow = { id: string; sourceId: string; name: string } & EntryFields;

/**
 * Reads an entry of a kind, the player's own or not, deleted or not.
 *
 * Side effect: reads the database.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @returns Its row, or null when there's none.
 * @throws When the read fails.
 */
export function readEntry(kind: CustomKind, id: string): Promise<EntryRow | null> {
	const table: ContentTableName = CUSTOM_TABLES[kind];
	return getById<EntryRow>(table, id);
}

/**
 * Brings a character's saved state in line with changed conditions, as the sheet does after any change: a condition
 * that now leaves them Incapacitated ends concentration, and current HP can't stay above a maximum that went down.
 *
 * Side effects: reads the character; saves its state when something changes.
 *
 * @param characterId - The character.
 * @param before - The condition rows as they were.
 * @param after - The condition rows now.
 * @returns Resolves when done.
 * @throws When a read or the save fails.
 */
async function settleCharacter(characterId: string, before: ConditionRows, after: ConditionRows): Promise<void> {
	const [character, classes, features, hpRolls, settings, state] = await Promise.all([
		charDb.getCharacter(characterId),
		charDb.getCharacterClasses(characterId),
		charDb.getCharacterFeatures(characterId),
		charDb.getCharacterHpRolls(characterId),
		charDb.getCharacterSettings(characterId),
		stateOf(characterId),
	]);
	const [rules, gear] = await Promise.all([loadRuleFeatures(character, classes), loadGear(state)]);
	/**
	 * Their maximum HP with some condition rows.
	 *
	 * @param conditionRows - The rows.
	 * @returns The maximum.
	 */
	const maximum = (conditionRows: ConditionRows) => effectiveMaxHp(computedMaxHpFor(character, classes, features, hpRolls, settings, rules, state.numberOverrides, { ...gear, conditionRows }), state.maxHpOverride);
	const max = maximum(after);
	// Only when this change lowered it: while rules are still downloading, the maximum can be too low for other reasons.
	const capped = max < maximum(before) && state.currentHp > max ? { ...state, currentHp: max } : state;
	const next = normalizeVitals(capped, (c) => conditionsWithin(c, after).keys());
	if (next !== state) await saveStateOf(characterId, next);
}

/**
 * Writes a new or changed entry, then settles the characters it reaches: the ones who had it, and the ones who have
 * it now because another condition names it.
 *
 * Side effects: writes the entry; screens read their content again; may save characters' states.
 *
 * @param id - The entry's id.
 * @param fields - Its columns that are new.
 * @param write - Writes the entry.
 * @returns Resolves when done. A character that can't be settled doesn't fail it: the entry is saved, and the sheet settles them at their next change.
 * @throws When the entry couldn't be written (nothing is saved).
 */
async function writeAndSettle(id: string, fields: EntryFields, write: () => Promise<void>): Promise<void> {
	const before = await readConditionRows();
	const after: ConditionRows = { ...before, [id]: { ...before[id], ...fields, id, sourceId: CUSTOM_SOURCE_ID } as ContentCondition };
	const users = new Set([...(await getEntryUsers(id, before)), ...(await getEntryUsers(id, after))].map((u) => u.id));
	await write();
	useContentStore.getState().bump();
	await Promise.all([...users].map((characterId) => oneAtATime(characterId, () => settleCharacter(characterId, before, after)).catch(() => undefined)));
}

/**
 * Creates an entry.
 *
 * Side effects: writes the entry; screens read their content again; may save the states of characters it reaches.
 *
 * @param kind - Its kind.
 * @param fields - What the form says.
 * @param original - The entry it's a copy of: what the form doesn't ask for comes from there.
 * @returns The new entry's id.
 * @throws When the write fails (nothing is saved).
 */
export async function createEntry(kind: CustomKind, fields: EntryFields, original?: EntryRow | null): Promise<string> {
	// No "_" inside the UUID part: engine/rolls conditionKey takes what's after the last one.
	const id = `${CUSTOM_SOURCE_ID}_${newId()}`;
	const row = { ...BLANK[kind], ...original, ...fields };
	await writeAndSettle(id, row, () => insertCustomEntry(kind, id, row, Date.now()));
	return id;
}

/**
 * Saves changes to an entry. Characters who have it follow.
 *
 * Side effects: writes the entry; screens read their content again; may save the states of characters it reaches.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @param fields - What the form says.
 * @returns Resolves when saved.
 * @throws When the write fails (nothing is saved).
 */
export async function editEntry(kind: CustomKind, id: string, fields: EntryFields): Promise<void> {
	await writeAndSettle(id, fields, () => updateCustomEntry(kind, id, fields, Date.now()));
}

/**
 * Deletes an entry from the Compendium. Characters who have it keep it.
 *
 * Side effects: hides or removes the entry; screens read their content again.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @returns Resolves when done.
 * @throws When it couldn't be deleted (nothing changes).
 */
export async function deleteEntry(kind: CustomKind, id: string): Promise<void> {
	await deleteCustomEntry(kind, id, Date.now());
	useContentStore.getState().bump();
}

/**
 * Puts a deleted entry back in the Compendium.
 *
 * Side effects: updates the entry; screens read their content again.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @returns Resolves when done.
 * @throws When the write fails.
 */
export async function putBackEntry(kind: CustomKind, id: string): Promise<void> {
	await restoreCustomEntry(kind, id, Date.now());
	useContentStore.getState().bump();
}
