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
	if (!(await hasTable(db, "appSettings"))) return;
	if (await hasColumn(db, "appSettings", "hapticsOnLongPress")) return;
	await db.execAsync(
		`ALTER TABLE appSettings ADD COLUMN hapticsOnLongPress INTEGER NOT NULL DEFAULT 1`,
	);
}
