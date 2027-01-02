/** Opens the app's SQLite database and brings its tables up to the current schema version. */

import * as SQLite from "expo-sqlite";
import { newId } from "../utils/uuid";
import { CREATE_TABLES_SQL } from "./schemaSql";
import { migrateV3ToV4, migrateV4ToV5, migrateV5ToV6, migrateV6ToV7, migrateV7ToV8, migrateV8ToV9, migrateV9ToV10, migrateV10ToV11, migrateV11ToV12, migrateV12ToV13, migrateV14ToV15, migrateV15ToV16, migrateV16ToV17 } from "./migrations";

/**
 * Current schema version. v4 added appSettings.hapticsOnLongPress, v5
 * appSettings.rememberPaneLayout, v6 the Character pane columns (hit dice
 * spent, inspiration, max HP override, crit rule, fast-roll auto advantage),
 * v7 the Stats pane (skill entries, skill order, the contentSkills table),
 * v8 money, v9 combat data, v10 the Notes pane (character details, journal tags,
 * pins, dates and session numbers), v11 Home and Settings (character sort
 * order, match the device, larger text, rules version, content sources), v12 the
 * Compendium's bookmarks and recently viewed, v13 the Character Builder's
 * draft (characters.draftState), v14 Import (the characterImports table, which
 * CREATE TABLE IF NOT EXISTS adds, so it needs no migration), v15 numbers set by
 * hand (characterState.numberOverrides), v16 the spells active on a character
 * (characterState.activeSpells), v17 the switches of a spell's effects kept by casting,
 * v18 the player's own entries (the customEntries table, which CREATE TABLE IF NOT EXISTS
 * adds, so it needs no migration).
 */
export const SCHEMA_VERSION = 18;

const DB_NAME = "heroes.db";

const db = SQLite.openDatabaseSync(DB_NAME);

/**
 * The app's open SQLite database.
 *
 * @returns The database handle (opened once, when this module loads).
 */
export function getDb(): SQLite.SQLiteDatabase {
	return db;
}

/**
 * Opens the database for use: turns on foreign keys and WAL, runs pending
 * migrations, creates any missing tables, and makes sure the settings row
 * exists. Safe to call on every launch.
 *
 * Side effects: may alter or create tables and insert the settings row.
 *
 * @returns Resolves when the database is ready.
 * @throws When a migration or table creation fails (the transaction is rolled back).
 */
export async function initializeDatabase(): Promise<void> {
	await db.execAsync("PRAGMA foreign_keys = ON;");
	await db.execAsync("PRAGMA journal_mode = WAL;");
	await db.withTransactionAsync(async () => {
		await dropV1TablesIfNeeded();
		await migrateV2ToV3();
		await migrateV3ToV4(db);
		await migrateV4ToV5(db);
		await migrateV5ToV6(db);
		await migrateV6ToV7(db);
		await migrateV7ToV8(db);
		await migrateV8ToV9(db);
		await migrateV9ToV10(db);
		await migrateV10ToV11(db);
		await migrateV11ToV12(db);
		await migrateV12ToV13(db);
		await migrateV14ToV15(db);
		await migrateV15ToV16(db);
		await migrateV16ToV17(db);
		await db.execAsync(CREATE_TABLES_SQL);
		await ensureAppSettings();
	});
}

/**
 * Drops the v1 tables when an old v1 database (characters with a lastSynced column) is found,
 * so the current schema can be created fresh.
 *
 * Side effect: drops tables.
 *
 * @returns Resolves when done.
 */
async function dropV1TablesIfNeeded(): Promise<void> {
	const hasCharacters = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM sqlite_master
     WHERE type = 'table' AND name = 'characters'`,
	);
	if ((hasCharacters?.cnt ?? 0) === 0) return;

	const hasOldColumn = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM pragma_table_info('characters')
     WHERE name = 'lastSynced'`,
	);
	if ((hasOldColumn?.cnt ?? 0) === 0) return;

	const tables = [
		"rollHistory",
		"characterSettings",
		"characterState",
		"characterTransform",
		"characterCompanions",
		"characterHpRolls",
		"characterFeatures",
		"characterClasses",
		"characters",
		"contentConditions",
		"contentMonsters",
		"contentItems",
		"contentSpells",
		"contentBackgrounds",
		"contentRaces",
		"contentSubclasses",
		"contentClasses",
		"contentActions",
		"contentFeatures",
		"contentSources",
		"appSettings",
	];
	for (const t of tables) {
		await db.execAsync(`DROP TABLE IF EXISTS ${t}`);
	}
}

/**
 * Migrates a v2 database to v3: adds characterFeatures.snapshot and characterState.quickAccessPins
 * when they're missing (does nothing on a database without characterFeatures).
 *
 * Side effect: adds columns.
 *
 * @returns Resolves when done.
 */
async function migrateV2ToV3(): Promise<void> {
	const hasFeatures = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM sqlite_master
     WHERE type = 'table' AND name = 'characterFeatures'`,
	);
	if ((hasFeatures?.cnt ?? 0) === 0) return;

	const hasSnapshot = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM pragma_table_info('characterFeatures')
     WHERE name = 'snapshot'`,
	);
	if ((hasSnapshot?.cnt ?? 0) > 0) return;

	await db.execAsync(
		`ALTER TABLE characterFeatures ADD COLUMN snapshot TEXT`,
	);

	const hasQaPins = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM pragma_table_info('characterState')
     WHERE name = 'quickAccessPins'`,
	);
	if ((hasQaPins?.cnt ?? 0) === 0) {
		await db.execAsync(
			`ALTER TABLE characterState ADD COLUMN quickAccessPins TEXT NOT NULL DEFAULT '[]'`,
		);
	}
}

/**
 * Inserts the single appSettings row (with its defaults) if it's missing.
 *
 * Side effect: may insert a row.
 *
 * @returns Resolves when done.
 */
async function ensureAppSettings(): Promise<void> {
	const row = await db.getFirstAsync<{ cnt: number }>(
		`SELECT COUNT(*) AS cnt FROM appSettings`,
	);
	if ((row?.cnt ?? 0) === 0) {
		await db.runAsync(
			`INSERT INTO appSettings (id) VALUES (?)`,
			[newId()],
		);
	}
}
