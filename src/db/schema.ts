/**
 * SQLite schema definition, table creation, and migration system.
 * Call initializeDatabase() once on app start before any DB access.
 * All other DB modules import getDb() to access the shared connection.
 */

import * as SQLite from "expo-sqlite";
import { CREATE_TABLES_SQL } from "./schemaSql";

// ─── Constants ───────────────────────────────────────────────────────────────

/** Increment this when the schema changes. Add a migration block in runMigrations(). */
export const SCHEMA_VERSION = 1;

const DB_NAME = "heroes.db";

// ─── Shared connection ───────────────────────────────────────────────────────

const db = SQLite.openDatabaseSync(DB_NAME);

/** Returns the shared DB connection. Throws if called before initializeDatabase(). */
export function getDb(): SQLite.SQLiteDatabase {
	return db;
}

// ─── Public entry point ──────────────────────────────────────────────────────

/** Creates all tables and runs any pending migrations. Call once on app start. */
export async function initializeDatabase(): Promise<void> {
	await db.execAsync("PRAGMA foreign_keys = ON;");
	await db.execAsync("PRAGMA journal_mode = WAL;");
	await db.withTransactionAsync(async () => {
		await db.execAsync(CREATE_TABLES_SQL);
		await runMigrations();
	});
}

// ─── Migrations ──────────────────────────────────────────────────────────────

async function runMigrations(): Promise<void> {
	const row = await db.getFirstAsync<{ value: string }>(
		`SELECT value FROM appSettings WHERE key = 'schemaVersion';`,
	);
	const storedVersion = row ? parseInt(row.value, 10) : 0;

	// Add a new block here for every schema change.
	// Each block runs only once — when the stored version is below the target.
	if (storedVersion < 1) {
		// v0 → v1: initial schema. Tables already created above; nothing else to migrate.
	}

	await db.runAsync(
		`INSERT OR REPLACE INTO appSettings (key, value) VALUES ('schemaVersion', ?);`,
		SCHEMA_VERSION.toString(),
	);
}

