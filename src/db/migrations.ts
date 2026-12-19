/**
 * Schema migrations that can run against any SQLite driver.
 *
 * Each step checks whether it is needed before changing anything, so running
 * it on a database that is already up to date (or brand new) does nothing.
 * They take a small driver interface instead of expo-sqlite directly, so the
 * Node test suite can run them against better-sqlite3.
 */

/** The database methods a migration step needs (a subset of expo-sqlite's API). */
export interface MigrationDb {
	/** Runs a query and returns the first row, or null when there are no rows. */
	getFirstAsync<T>(sql: string): Promise<T | null>;
	/** Runs one or more statements that return no rows. */
	execAsync(sql: string): Promise<void>;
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
