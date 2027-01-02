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
	"characterTransforms",
	"characterState",
	"characterSettings",
	"characterNotes",
	"characterImports",
	"rollHistory",
	"moneyLog",
	"appSettings",
	"customThemes",
	"contentSources",
	"customEntries",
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
	"contentSkills",
];

/**
 * Inserts the minimum rows a character-owned record needs: one content source,
 * one class (Fighter, d10) and one character with id `c1`.
 *
 * @param db - Open in-memory database the schema has already been created in.
 * @returns Nothing. Side effect: writes three rows to `db`.
 */
function seedCharacter(db: Database.Database): void {
	db.prepare(
		`INSERT INTO contentSources (id, name, importedAt) VALUES ('srd', 'SRD 5.2', 0)`,
	).run();
	db.prepare(
		`INSERT INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, progression)
     VALUES ('fighter', 'srd', 'Fighter', 10, 'STR', '["STR","CON"]', '[]')`,
	).run();
	db.prepare(
		`INSERT INTO characters (id, name, baseAbilityScores, createdAt, updatedAt)
     VALUES ('c1', 'Aria', '{}', 0, 0)`,
	).run();
}

/**
 * Inserts one hit point roll for character `c1` at character level 1.
 *
 * @param db - Open database already seeded with {@link seedCharacter}.
 * @param id - Primary key for the new row.
 * @param method - Roll method: 'max', 'rolled', 'average' or 'reroll'.
 * @param characterId - Owning character; defaults to the seeded `c1`.
 * @returns Nothing. Side effect: writes one row to `characterHpRolls`.
 * @throws SqliteError when the row breaks a constraint (for example a missing character).
 */
function insertHpRoll(
	db: Database.Database,
	id: string,
	method: string,
	characterId = "c1",
): void {
	db.prepare(
		`INSERT INTO characterHpRolls (id, characterId, classId, characterLevel, method, rollValue, conModifierSnapshot)
     VALUES (?, ?, 'fighter', 1, ?, 8, 2)`,
	).run(id, characterId, method);
}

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

	it("allows a reroll row for the same character and level in characterHpRolls", () => {
		seedCharacter(db);
		insertHpRoll(db, "r1", "rolled");
		insertHpRoll(db, "r2", "reroll");

		const row = db
			.prepare("SELECT COUNT(*) AS cnt FROM characterHpRolls WHERE characterId = 'c1'")
			.get() as { cnt: number };
		expect(row.cnt).toBe(2);
	});

	it("enforces foreign key: characterHpRolls requires a valid character", () => {
		seedCharacter(db);
		expect(() => insertHpRoll(db, "r1", "rolled", "nonexistent")).toThrow();
	});

	it("appSettings holds a single settings row with defaults", () => {
		db.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();
		const row = db.prepare("SELECT * FROM appSettings").get() as {
			theme: string;
			hasPremiumUnlock: number;
			diceRollAnimationsEnabled: number;
			hapticsOnLongPress: number;
			rememberPaneLayout: number;
			critRule: string;
			fastRollAutoAdvantage: number;
			skillOrder: string;
		};
		expect(row.theme).toBe("parchment");
		expect(row.hasPremiumUnlock).toBe(0);
		expect(row.diceRollAnimationsEnabled).toBe(1);
		expect(row.hapticsOnLongPress).toBe(1);
		expect(row.rememberPaneLayout).toBe(1);
		expect(row.critRule).toBe("rollTwice");
		expect(row.fastRollAutoAdvantage).toBe(1);
		expect(row.skillOrder).toBe("alphabetical");
	});

	it("is idempotent — running CREATE TABLE IF NOT EXISTS twice does not throw", () => {
		expect(() => db.exec(CREATE_TABLES_SQL)).not.toThrow();
	});
});
