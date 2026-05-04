/**
 * @jest-environment node
 *
 * Validates the SQLite schema SQL against a real in-memory SQLite database.
 * Uses better-sqlite3 (Node-native) so no device or expo-sqlite mock is needed.
 */

import Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";

const EXPECTED_TABLES = [
	"characters",
	"characterClasses",
	"characterFeatures",
	"characterHpRolls",
	"characterCompanions",
	"characterTransform",
	"characterState",
	"characterSettings",
	"rollHistory",
	"appSettings",
	"contentSources",
	"contentFeatures",
	"contentActions",
	"contentClasses",
	"contentSubclasses",
	"contentRaces",
	"contentBackgrounds",
	"contentSpells",
	"contentItems",
	"contentMonsters",
	"contentConditions",
];

describe("schema SQL", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
		db.pragma("foreign_keys = ON");
		db.exec(CREATE_TABLES_SQL);
	});

	afterEach(() => {
		db.close();
	});

	it("creates all expected tables", () => {
		const rows = db
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
			)
			.all() as { name: string }[];
		const created = rows.map((r) => r.name);

		for (const table of EXPECTED_TABLES) {
			expect(created).toContain(table);
		}
	});

	it("creates no unexpected tables", () => {
		const rows = db
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
			)
			.all() as { name: string }[];
		const created = rows.map((r) => r.name);

		for (const table of created) {
			expect(EXPECTED_TABLES).toContain(table);
		}
	});

	it("enforces foreign key: characterClasses requires a valid character", () => {
		expect(() => {
			db.prepare(
				`INSERT INTO characterClasses (id, characterId, classId, level)
         VALUES ('cc1', 'nonexistent', 'fighter', 1)`,
			).run();
		}).toThrow();
	});

	it("enforces UNIQUE constraint on characterHpRolls", () => {
		db.prepare(
			`INSERT INTO characters (id, name, baseAbilityScores, createdAt, lastPlayed)
       VALUES ('c1', 'Aria', '{}', 0, 0)`,
		).run();

		db.prepare(
			`INSERT INTO characterHpRolls (id, characterId, classId, classLevel, hitDie, rolledValue, description)
       VALUES ('r1', 'c1', 'fighter', 1, 10, 8, 'Fighter Level 1: 1d10 rolled 8')`,
		).run();

		expect(() => {
			db.prepare(
				`INSERT INTO characterHpRolls (id, characterId, classId, classLevel, hitDie, rolledValue, description)
         VALUES ('r2', 'c1', 'fighter', 1, 10, 5, 'Fighter Level 1: 1d10 rolled 5')`,
			).run();
		}).toThrow();
	});

	it("appSettings accepts key/value pairs", () => {
		db.prepare(
			`INSERT INTO appSettings (key, value) VALUES ('schemaVersion', '1')`,
		).run();
		const row = db
			.prepare("SELECT value FROM appSettings WHERE key = 'schemaVersion'")
			.get() as { value: string } | undefined;
		expect(row?.value).toBe("1");
	});

	it("is idempotent — running CREATE TABLE IF NOT EXISTS twice does not throw", () => {
		expect(() => db.exec(CREATE_TABLES_SQL)).not.toThrow();
	});
});
