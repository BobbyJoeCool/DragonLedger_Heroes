/**
 * Schema migrations that can run against any SQLite driver.
 *
 * Each step checks whether it is needed before changing anything, so running
 * it on a database that is already up to date (or brand new) does nothing.
 * They take a small driver interface instead of expo-sqlite directly, so the
 * Node test suite can run them against better-sqlite3.
 */

import type { AbilityKey } from "../types/mechanicalEffects";
import { switchesByCasting, toActiveSpells } from "../engine/activeSpells";
import { ABILITY_KEYS, type ActiveSpell, type CharacterSettings, type SkillEntry } from "../types/character";

/** The database methods a migration step needs (a subset of expo-sqlite's API). */
export interface MigrationDb {
	/** Runs a query and returns the first row, or null when there are no rows. */
	getFirstAsync<T>(sql: string): Promise<T | null>;
	/** Runs one or more statements that return no rows. */
	execAsync(sql: string): Promise<void>;
	/** Runs a query and returns every row. */
	getAllAsync<T>(sql: string): Promise<T[]>;
	/** Runs one statement with bound parameters. */
	runAsync(sql: string, params: (string | number | null)[]): Promise<unknown>;
}

/**
 * Tells whether a table has a column.
 *
 * @param db - Database to inspect.
 * @param table - Table name (trusted, from code).
 * @param column - Column name (trusted, from code).
 * @returns True when the table exists and has the column.
 */
export async function hasColumn(db: MigrationDb, table: string, column: string): Promise<boolean> {
	const row = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM pragma_table_info('${table}') WHERE name = '${column}'`,
	);
	return (row?.cnt ?? 0) > 0;
}

/**
 * Tells whether a table exists.
 *
 * @param db - Database to inspect.
 * @param table - Table name (trusted, from code).
 * @returns True when the table exists.
 */
export async function hasTable(db: MigrationDb, table: string): Promise<boolean> {
	const row = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
	);
	return (row?.cnt ?? 0) > 0;
}

/**
 * Schema v3 → v4: adds `appSettings.hapticsOnLongPress` (on by default), for
 * the "Haptics on long press" setting. Existing settings rows get 1 (on).
 * Does nothing on a new database (the CREATE TABLE already has the column)
 * or one that already has it.
 *
 * Side effect: alters the appSettings table.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV3ToV4(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "appSettings", "hapticsOnLongPress", "INTEGER NOT NULL DEFAULT 1");
}

/**
 * Schema v4 → v5: adds `appSettings.rememberPaneLayout` (on by default), for
 * the "Remember pane layout per character" setting. Existing settings rows get
 * 1 (on). Does nothing on a new database or one that already has it.
 *
 * Side effect: alters the appSettings table.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV4ToV5(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "appSettings", "rememberPaneLayout", "INTEGER NOT NULL DEFAULT 1");
}

/**
 * Schema v5 → v6: adds what the Character pane stores.
 *
 * - `characterState.hitDiceUsed`: hit dice spent, JSON keyed by die (`{"d10":2}`), default `{}`.
 * - `characterState.inspiration`: Heroic Inspiration, 0 or 1, default 0.
 * - `characterState.maxHpOverride`: a set maximum HP that replaces the computed one, NULL when unset.
 * - `appSettings.critRule`: how critical damage is rolled, default 'rollTwice'.
 * - `appSettings.fastRollAutoAdvantage`: fast rolls apply advantage from conditions, default 1 (on).
 *
 * Existing rows get the defaults. Does nothing on a new database or one that already has the columns.
 *
 * Side effect: alters the characterState and appSettings tables.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV5ToV6(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characterState", "hitDiceUsed", "TEXT NOT NULL DEFAULT '{}'");
	await addColumnIfMissing(db, "characterState", "inspiration", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "characterState", "maxHpOverride", "INTEGER");
	await addColumnIfMissing(db, "appSettings", "critRule", "TEXT NOT NULL DEFAULT 'rollTwice'");
	await addColumnIfMissing(db, "appSettings", "fastRollAutoAdvantage", "INTEGER NOT NULL DEFAULT 1");
}

/**
 * Schema v6 → v7: adds what the Stats pane stores.
 *
 * - `characterState.skillEntries`: changed, copied, custom and tool skill rows, JSON, default `[]`.
 *   Existing `skillAbilityOverrides` ({skill: ability}) are moved into it as changed skills; the old
 *   column stays but is no longer read.
 * - `appSettings.skillOrder`: 'alphabetical' (default) or 'byAbility'.
 * - `contentSkills`: the standard skills' rules text, filled by the content import.
 *
 * Does nothing on a new database or one that already has these.
 *
 * Side effects: alters characterState and appSettings, creates contentSkills, rewrites skillEntries
 * for characters that had ability overrides.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV6ToV7(db: MigrationDb): Promise<void> {
	const hadEntries = await hasColumn(db, "characterState", "skillEntries");
	await addColumnIfMissing(db, "characterState", "skillEntries", "TEXT NOT NULL DEFAULT '[]'");
	await addColumnIfMissing(db, "appSettings", "skillOrder", "TEXT NOT NULL DEFAULT 'alphabetical'");
	if (!(await hasTable(db, "contentSkills"))) {
		await db.execAsync(
			`CREATE TABLE contentSkills (id TEXT PRIMARY KEY, sourceId TEXT NOT NULL, name TEXT NOT NULL, ability TEXT NOT NULL, description TEXT, extraData TEXT, FOREIGN KEY (sourceId) REFERENCES contentSources(id))`,
		);
	}
	if (hadEntries || !(await hasTable(db, "characterState"))) return;
	const rows = await db.getAllAsync<{ characterId: string; skillAbilityOverrides: string | null }>(
		`SELECT characterId, skillAbilityOverrides FROM characterState`,
	);
	for (const row of rows) {
		const entries = overridesToEntries(row.skillAbilityOverrides);
		if (entries.length) {
			await db.runAsync(`UPDATE characterState SET skillEntries = ? WHERE characterId = ?`, [
				JSON.stringify(entries),
				row.characterId,
			]);
		}
	}
}

/**
 * Schema v7 → v8: adds what the Inventory pane stores.
 *
 * - `characterState.money`: coins held, JSON `{pp, gp, ep, sp, cp}`, default all zero.
 * - `moneyLog` (one row per add, spend, buy or sell) is a new table, so CREATE_TABLES_SQL makes it.
 * - `appSettings`: `coinHandling` ('lowest' default, or 'keep'), `usePlatinum` (1), `useElectrum` (0),
 *   `trackCoinWeight` (0) and `overCapacityRule` (1).
 *
 * Does nothing on a new database or one that already has these.
 *
 * Side effects: alters characterState and appSettings.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV7ToV8(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characterState", "money", `TEXT NOT NULL DEFAULT '${EMPTY_PURSE_JSON}'`);
	await addColumnIfMissing(db, "appSettings", "coinHandling", "TEXT NOT NULL DEFAULT 'lowest'");
	await addColumnIfMissing(db, "appSettings", "usePlatinum", "INTEGER NOT NULL DEFAULT 1");
	await addColumnIfMissing(db, "appSettings", "useElectrum", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "appSettings", "trackCoinWeight", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "appSettings", "overCapacityRule", "INTEGER NOT NULL DEFAULT 1");
}

/**
 * Migrates a version 8 database to version 9:
 *
 * - `characterState.combat`: concentration and the combat bar's turn tracking,
 *   JSON CombatState, default no concentration, round 1, nothing used.
 *
 * Does nothing on a new database or one that already has it.
 *
 * Side effects: alters characterState.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV8ToV9(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characterState", "combat", `TEXT NOT NULL DEFAULT '${EMPTY_COMBAT_JSON}'`);
}

/**
 * Migrates a v9 database to v10 (the Notes pane): adds characters.details
 * (character details and personality cards, JSON) and the journal columns on
 * characterNotes (tags, pinned, noteDate, sessionNumber). Existing notes stay
 * untagged and unpinned. Safe to run again or on a database without the tables.
 *
 * Side effects: alters characters and characterNotes.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done.
 */
export async function migrateV9ToV10(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characters", "details", "TEXT NOT NULL DEFAULT '{}'");
	await addColumnIfMissing(db, "characterNotes", "tags", "TEXT NOT NULL DEFAULT '[]'");
	await addColumnIfMissing(db, "characterNotes", "pinned", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "characterNotes", "noteDate", "INTEGER");
	await addColumnIfMissing(db, "characterNotes", "sessionNumber", "INTEGER");
}

/**
 * v10 → v11 (Home and Settings): adds characters.sortOrder, numbered by creation
 * time so Home keeps today's order, and the new appSettings columns (match the
 * device, larger text, rules version, content sources).
 *
 * Side effect: alters the characters and appSettings tables and numbers existing characters.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; tables that don't exist yet are left for CREATE TABLE.
 */
export async function migrateV10ToV11(db: MigrationDb): Promise<void> {
	if ((await hasTable(db, "characters")) && !(await hasColumn(db, "characters", "sortOrder"))) {
		await db.execAsync("ALTER TABLE characters ADD COLUMN sortOrder INTEGER NOT NULL DEFAULT 0");
		await db.execAsync(
			"UPDATE characters SET sortOrder = (SELECT COUNT(*) FROM characters AS c2 WHERE c2.createdAt < characters.createdAt OR (c2.createdAt = characters.createdAt AND c2.id < characters.id))",
		);
	}
	await addColumnIfMissing(db, "appSettings", "matchDevice", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "appSettings", "largerText", "INTEGER NOT NULL DEFAULT 0");
	await addColumnIfMissing(db, "appSettings", "rulesVersion", "TEXT NOT NULL DEFAULT '2024'");
	await addColumnIfMissing(db, "appSettings", "contentSources", "TEXT NOT NULL DEFAULT '{}'");
}

/**
 * v11 → v12: adds the Compendium's bookmarks and recently viewed lists to appSettings.
 *
 * Side effect: alters appSettings (when it exists and lacks the columns).
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; a missing appSettings table is left for CREATE TABLE.
 */
export async function migrateV11ToV12(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "appSettings", "compendiumBookmarks", "TEXT NOT NULL DEFAULT '[]'");
	await addColumnIfMissing(db, "appSettings", "compendiumRecent", "TEXT NOT NULL DEFAULT '[]'");
}

/**
 * v12 → v13: adds characters.draftState, where the Character Builder keeps a
 * draft's picks. The builder before v13 saved finished characters with
 * isDraft = 1 and never cleared it, so when the column is first added, every
 * "draft" that already has classes is marked finished: those are complete
 * characters, and opening them as drafts would start a blank builder over them.
 *
 * Side effect: alters characters and updates its isDraft flags (only when the column was missing).
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; a missing characters table is left for CREATE TABLE.
 */
export async function migrateV12ToV13(db: MigrationDb): Promise<void> {
	const tableExists = await hasColumn(db, "characters", "id");
	if (!tableExists || (await hasColumn(db, "characters", "draftState"))) return;
	await addColumnIfMissing(db, "characters", "draftState", "TEXT");
	if (await hasColumn(db, "characterClasses", "characterId")) {
		await db.execAsync(`UPDATE characters SET isDraft = 0 WHERE isDraft = 1 AND id IN (SELECT characterId FROM characterClasses)`);
	}
}

/**
 * v14 → v15: adds characterState.numberOverrides, the numbers a player set by
 * hand, JSON keyed by number (`{"armorClass":18}`), default `{}`.
 *
 * Side effect: alters the characterState table (only when the column is missing).
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; a missing table is left for CREATE TABLE.
 */
export async function migrateV14ToV15(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characterState", "numberOverrides", "TEXT NOT NULL DEFAULT '{}'");
}

/**
 * v15 → v16: adds characterState.activeSpells, the spells active on a
 * character, a JSON list, default `[]`.
 *
 * Side effect: alters the characterState table (only when the column is missing).
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; a missing table is left for CREATE TABLE.
 */
export async function migrateV15ToV16(db: MigrationDb): Promise<void> {
	await addColumnIfMissing(db, "characterState", "activeSpells", "TEXT NOT NULL DEFAULT '[]'");
}

/**
 * v16 → v17: keeps the switches of a spell's effects by casting instead of by
 * spell (characterSettings.preferences.featureOverrides, see
 * engine/activeSpells switchesByCasting). The tables don't change.
 *
 * Side effect: rewrites the settings of characters that switched off a spell's effects in v16.
 *
 * @param db - Database to migrate.
 * @returns Resolves when done; nothing happens before both tables exist.
 */
export async function migrateV16ToV17(db: MigrationDb): Promise<void> {
	if (!(await hasColumn(db, "characterSettings", "preferences")) || !(await hasColumn(db, "characterState", "activeSpells"))) return;
	const rows = await db.getAllAsync<{ characterId: string; preferences: string; activeSpells: string }>(
		`SELECT p.characterId, p.preferences, s.activeSpells FROM characterSettings p JOIN characterState s ON s.characterId = p.characterId WHERE p.preferences LIKE '%"spell:%'`,
	);
	for (const { characterId, preferences, activeSpells } of rows) {
		let settings: CharacterSettings;
		let active: ActiveSpell[];
		try {
			settings = JSON.parse(preferences) as CharacterSettings;
			active = toActiveSpells(JSON.parse(activeSpells));
		} catch {
			// Settings that can't be read are left as they are; the sheet starts with none.
			continue;
		}
		const overrides = settings?.featureOverrides;
		const featureOverrides = overrides && switchesByCasting(overrides, active);
		if (featureOverrides === overrides) continue;
		await db.runAsync(`UPDATE characterSettings SET preferences = ? WHERE characterId = ?`, [JSON.stringify({ ...settings, featureOverrides }), characterId]);
	}
}

/** No concentration and a fresh turn, as stored JSON. */
export const EMPTY_COMBAT_JSON =
	'{"concentration":null,"round":1,"initiative":null,"actionUsed":false,"bonusUsed":false,"reactionUsed":false,"movementUsed":0}';

/** An empty purse as stored JSON. */
export const EMPTY_PURSE_JSON = '{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}';

/**
 * Turns the pre-v7 `skillAbilityOverrides` JSON into skill entries (one changed skill per override).
 *
 * @param raw - The column's JSON text, or null.
 * @returns The entries; empty when the text is missing or not an object.
 */
export function overridesToEntries(raw: string | null): SkillEntry[] {
	let parsed: unknown;
	try {
		parsed = raw ? JSON.parse(raw) : null;
	} catch {
		return [];
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
	return Object.entries(parsed as Record<string, unknown>)
		.filter((e): e is [string, AbilityKey] => typeof e[1] === "string" && ABILITY_KEYS.includes(e[1] as AbilityKey))
		.map(([skill, ability]) => ({
			id: skill,
			kind: "skill" as const,
			baseKey: skill,
			name: null,
			ability,
			proficiency: null,
			description: null,
		}));
}

/**
 * Adds a column to a table when the table exists and lacks it.
 *
 * Side effect: may alter the table.
 *
 * @param db - Database to change.
 * @param table - Table name (trusted, from code).
 * @param column - Column name (trusted, from code).
 * @param definition - Column type and constraints, e.g. "INTEGER NOT NULL DEFAULT 1".
 * @returns Resolves when done.
 */
async function addColumnIfMissing(
	db: MigrationDb,
	table: string,
	column: string,
	definition: string,
): Promise<void> {
	if (!(await hasTable(db, table))) return;
	if (await hasColumn(db, table, column)) return;
	await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
