/**
 * The database side of custom entries. An entry's content sits in the same
 * table as the SRD's (contentConditions…); customEntries remembers its kind
 * and when it was created, changed and deleted.
 *
 * Deleting hides an entry (contentDb.getAll leaves it out) while a character
 * still uses it, and removes its content otherwise. The customEntries row
 * always stays, so a sync can tell other devices about the deletion.
 */

import { conditionsWithin, type ConditionRows } from "../engine/conditionEffects";
import { CUSTOM_SOURCE_ID, isOwnEntry, type CustomKind, type EntryDefinition } from "../engine/customEntries";
import type { ContentCondition } from "../types/content";
import { getAll, type ContentTableName } from "./contentDb";
import { getDb } from "./schema";
import { inTransaction, type Writer } from "./transaction";

/** An entry's columns, without its id and source. JSON columns are text already. */
export type EntryFields = Record<string, string | number | null>;

/** The content table of each kind. */
export const CUSTOM_TABLES: Record<CustomKind, ContentTableName> = { condition: "contentConditions" };

/**
 * Every place a character can hold a content id, as [table, column with the character's id, columns].
 * Many of the columns are JSON, so they're searched for the id as text: a custom entry's id has a
 * random UUID in it, which can't be there by chance. Settings aren't here: a remembered switch isn't use.
 */
const USES: readonly (readonly [string, string, readonly string[]])[] = [
	["characters", "id", ["raceId", "subraceId", "backgroundId", "draftState"]],
	["characterClasses", "characterId", ["classId", "subclassId"]],
	["characterFeatures", "characterId", ["sourceContentId", "grantedById", "chosenOptions"]],
	["characterHpRolls", "characterId", ["classId"]],
	["characterCompanions", "characterId", ["contentMonsterId", "conditions"]],
	["characterTransforms", "characterId", ["contentMonsterId"]],
	["characterState", "characterId", ["inventory", "knownSpells", "conditions", "activeSpells", "combat"]],
];

/** Selects the ids of the characters who have an entry; takes the entry's id once per row of {@link USES}. */
const USERS_SQL = USES.map(([table, owner, columns]) => `SELECT ${owner} AS characterId FROM ${table} WHERE instr(${columns.map((c) => `ifnull(${c}, '')`).join(" || ' ' || ")}, ?) > 0`).join(" UNION ");

/**
 * Reads every condition, deleted ones a character still has too.
 *
 * Side effect: reads the database.
 *
 * @returns The rows by id.
 * @throws When the read fails.
 */
export async function readConditionRows(): Promise<ConditionRows> {
	return Object.fromEntries((await getAll<ContentCondition>("contentConditions", { withDeleted: true })).map((row) => [row.id, row]));
}

/**
 * An entry and the ones that bring it. A condition can bring another by name ("You have the Hexed condition"), and
 * then a character has both, while only the first one's id is on them.
 *
 * @param id - The entry's id.
 * @param rows - Every condition row.
 * @returns The ids, the entry's own first.
 */
function withBringers(id: string, rows: ConditionRows): string[] {
	const bringers = Object.keys(rows).filter((other) => other !== id && [...conditionsWithin(other, rows).values()].includes(id));
	return [id, ...bringers];
}

/** A character who has an entry. */
export interface EntryUser {
	id: string;
	name: string;
}

/**
 * The characters who have an entry, by itself or through another one.
 *
 * Side effect: reads the database.
 *
 * @param id - The entry's id.
 * @param rows - Every condition row, when they're at hand (or as they're about to be).
 * @returns The characters, by name; drafts count too.
 * @throws When a read fails.
 */
export async function getEntryUsers(id: string, rows?: ConditionRows): Promise<EntryUser[]> {
	const ids = withBringers(id, rows ?? (await readConditionRows()));
	const users = new Map<string, EntryUser>();
	for (const each of ids) {
		const found = await getDb().getAllAsync<EntryUser>(`SELECT id, name FROM characters WHERE id IN (${USERS_SQL})`, USES.map(() => each));
		for (const user of found) users.set(user.id, user);
	}
	return [...users.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whether anything still needs an entry's content: a character who has it (or one that brings it), or
 * a change in Roll history that Undo could bring it back with.
 *
 * Side effect: reads the database.
 *
 * @param id - The entry's id.
 * @returns True when its content has to stay.
 * @throws When the read fails.
 */
async function isNeeded(id: string): Promise<boolean> {
	for (const each of withBringers(id, await readConditionRows())) {
		const row = await getDb().getFirstAsync<{ needed: number }>(
			`SELECT EXISTS (${USERS_SQL}) OR EXISTS (SELECT 1 FROM rollHistory WHERE instr(ifnull(context, ''), ?) > 0) AS needed`,
			[...USES.map(() => each), each],
		);
		if (row?.needed) return true;
	}
	return false;
}

/**
 * Removes a deleted entry's content when nothing needs it any more.
 *
 * Side effects: reads the database; may delete a content row.
 *
 * @param tx - The open transaction's writer.
 * @param kind - The entry's kind.
 * @param id - Its id.
 * @returns Resolves when done.
 * @throws When a read or write fails.
 */
async function dropIfUnneeded(tx: Writer, kind: CustomKind, id: string): Promise<void> {
	if (await isNeeded(id)) return;
	await tx.runAsync(`DELETE FROM ${CUSTOM_TABLES[kind]} WHERE id = ? AND sourceId = ?`, [id, CUSTOM_SOURCE_ID]);
}

/**
 * Adds the Homebrew source before its first entry.
 *
 * Side effect: writes its contentSources row when it's missing.
 *
 * @param tx - The open transaction's writer.
 * @param now - The time, in ms.
 * @returns Resolves when it's there.
 * @throws When the write fails.
 */
async function ensureSource(tx: Writer, now: number): Promise<void> {
	await tx.runAsync(`INSERT INTO contentSources (id, name, importedAt, isDeletable) VALUES (?, 'Homebrew', ?, 0) ON CONFLICT (id) DO NOTHING`, [CUSTOM_SOURCE_ID, now]);
}

/**
 * Saves a new entry.
 *
 * Side effects: writes its content row and its customEntries row, and the Homebrew source before the first one.
 *
 * @param kind - Its kind.
 * @param id - Its new id.
 * @param fields - Its content: every column its table needs, apart from id and sourceId.
 * @param now - The time, in ms.
 * @returns Resolves when saved.
 * @throws When a write fails (nothing is saved).
 */
export async function insertCustomEntry(kind: CustomKind, id: string, fields: EntryFields, now: number): Promise<void> {
	const row: EntryFields = { ...fields, id, sourceId: CUSTOM_SOURCE_ID };
	const columns = Object.keys(row);
	await inTransaction(async (tx) => {
		await ensureSource(tx, now);
		await tx.runAsync(`INSERT INTO ${CUSTOM_TABLES[kind]} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, Object.values(row));
		await tx.runAsync(`INSERT INTO customEntries (id, kind, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, NULL)`, [id, kind, now, now]);
	});
}

/**
 * Changes an entry. Its id stays, so the characters who have it follow, and their switches still fit.
 *
 * Side effects: updates its content row and its customEntries row.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @param fields - The columns that change (at least one).
 * @param now - The time, in ms.
 * @returns Resolves when saved.
 * @throws When a write fails (nothing is saved).
 */
export async function updateCustomEntry(kind: CustomKind, id: string, fields: EntryFields, now: number): Promise<void> {
	const sets = Object.keys(fields).map((column) => `${column} = ?`);
	await inTransaction(async (tx) => {
		// The source is checked too, so an SRD entry can never be changed here.
		await tx.runAsync(`UPDATE ${CUSTOM_TABLES[kind]} SET ${sets.join(", ")} WHERE id = ? AND sourceId = ?`, [...Object.values(fields), id, CUSTOM_SOURCE_ID]);
		await tx.runAsync(`UPDATE customEntries SET updatedAt = ? WHERE id = ?`, [now, id]);
	});
}

/**
 * Deletes an entry: hidden while a character has it, removed otherwise.
 *
 * Side effects: marks its customEntries row; may delete its content row.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @param now - The time, in ms.
 * @returns Resolves when done.
 * @throws When a read or write fails (nothing changes).
 */
export async function deleteCustomEntry(kind: CustomKind, id: string, now: number): Promise<void> {
	await inTransaction(async (tx) => {
		await tx.runAsync(`UPDATE customEntries SET deletedAt = ?, updatedAt = ? WHERE id = ?`, [now, now, id]);
		await dropIfUnneeded(tx, kind, id);
	});
}

/**
 * Puts a deleted entry back, if its content is still here.
 *
 * Side effect: updates its customEntries row.
 *
 * @param kind - Its kind.
 * @param id - Its id.
 * @param now - The time, in ms.
 * @returns Resolves when done; an entry whose content is gone stays deleted.
 * @throws When the write fails.
 */
export async function restoreCustomEntry(kind: CustomKind, id: string, now: number): Promise<void> {
	await inTransaction(async (tx) => {
		await tx.runAsync(`UPDATE customEntries SET deletedAt = NULL, updatedAt = ? WHERE id = ? AND EXISTS (SELECT 1 FROM ${CUSTOM_TABLES[kind]} WHERE id = ?)`, [now, id, id]);
	});
}

/**
 * The player's own conditions behind some conditions: themselves and the ones they bring, whole, for a character's file.
 *
 * Side effect: reads the database.
 *
 * @param ids - The conditions' content ids.
 * @returns The definitions, each once; the rules' own conditions aren't in it, since every device has them.
 * @throws When the read fails.
 */
export async function getConditionDefinitions(ids: readonly string[]): Promise<EntryDefinition[]> {
	if (!ids.length) return [];
	const rows = await readConditionRows();
	const behind = new Set(ids.flatMap((id) => [...conditionsWithin(id, rows).values()]));
	return Object.values(rows)
		.filter((row) => isOwnEntry(row) && behind.has(row.id))
		.map(({ id, deletedAt, name, featureIds, description, extraData }) => ({ kind: "condition", id, deletedAt: deletedAt ?? null, fields: { name, featureIds, description, extraData } }));
}

/**
 * Adds an entry that came with an imported character. One that's on this device already stays as it is here, and
 * one that was deleted here stays deleted: the character has it, and the Compendium doesn't list it.
 *
 * Side effects: may write its content row, its customEntries row and the Homebrew source.
 *
 * @param entry - The entry. Its column names have to come from the app, never from the file.
 * @param now - The time, in ms.
 * @param tx - The open transaction's writer.
 * @returns Resolves when it's there.
 * @throws When a write fails.
 */
export async function addImportedEntry({ kind, id, deletedAt, fields }: EntryDefinition, now: number, tx: Writer): Promise<void> {
	const row: EntryFields = { ...fields, id, sourceId: CUSTOM_SOURCE_ID };
	const columns = Object.keys(row);
	await ensureSource(tx, now);
	await tx.runAsync(`INSERT INTO ${CUSTOM_TABLES[kind]} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ON CONFLICT (id) DO NOTHING`, Object.values(row));
	await tx.runAsync(`INSERT INTO customEntries (id, kind, createdAt, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`, [id, kind, now, now, deletedAt]);
}

/**
 * Removes the content of deleted entries that nothing needs any more, such as
 * a condition that has since been taken off the last character who had it.
 * Runs when the app starts, before a character is open.
 *
 * Side effects: reads the database; may delete content rows.
 *
 * @returns Resolves when done.
 * @throws When a read or write fails (nothing is removed).
 */
export async function removeUnusedDeleted(): Promise<void> {
	for (const kind of Object.keys(CUSTOM_TABLES) as CustomKind[]) {
		// Only entries whose content is still here: the rows of older deletions stay forever, and would be checked at every start.
		const hidden = await getDb().getAllAsync<{ id: string }>(
			`SELECT customEntries.id FROM customEntries JOIN ${CUSTOM_TABLES[kind]} AS content ON content.id = customEntries.id WHERE customEntries.deletedAt IS NOT NULL AND customEntries.kind = ?`,
			[kind],
		);
		if (!hidden.length) continue;
		await inTransaction(async (tx) => {
			for (const { id } of hidden) await dropIfUnneeded(tx, kind, id);
		});
	}
}
