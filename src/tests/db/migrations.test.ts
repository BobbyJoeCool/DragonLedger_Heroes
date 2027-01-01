/**
 * @jest-environment node
 *
 * Tests the schema migrations in `src/db/migrations.ts` against a real
 * in-memory SQLite database (better-sqlite3), through a small adapter that
 * gives it expo-sqlite's async method shape.
 */

import Database from "better-sqlite3";
import { hasColumn, hasTable, migrateV3ToV4, migrateV4ToV5, migrateV5ToV6, migrateV6ToV7, migrateV7ToV8, migrateV8ToV9, migrateV9ToV10, migrateV10ToV11, migrateV11ToV12, migrateV12ToV13, migrateV14ToV15, migrateV15ToV16, migrateV16ToV17, EMPTY_COMBAT_JSON, overridesToEntries, type MigrationDb } from "../../db/migrations";
import { EMPTY_COMBAT } from "../../engine/vitals";

describe("migrateV14ToV15", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("gives existing characters no numbers set by hand, and keeps ones set since", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1')`).run();
		await migrateV14ToV15(adapt(db));
		expect(db.prepare("SELECT numberOverrides FROM characterState").get()).toEqual({ numberOverrides: "{}" });
		db.prepare(`UPDATE characterState SET numberOverrides = '{"armorClass":18}'`).run();
		await migrateV14ToV15(adapt(db));
		expect(db.prepare("SELECT numberOverrides FROM characterState").get()).toEqual({ numberOverrides: '{"armorClass":18}' });
	});

	it("is safe on a new database, whose CREATE TABLE already has the column", async () => {
		await expect(migrateV14ToV15(adapt(db))).resolves.toBeUndefined();
		db.exec(CREATE_TABLES_SQL);
		await migrateV14ToV15(adapt(db));
		expect(await hasColumn(adapt(db), "characterState", "numberOverrides")).toBe(true);
	});
});

describe("migrateV15ToV16", () => {
	it("gives existing characters no active spells, and keeps ones started since", async () => {
		const db = new Database(":memory:");
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1')`).run();
		await migrateV15ToV16(adapt(db));
		expect(db.prepare("SELECT activeSpells FROM characterState").get()).toEqual({ activeSpells: "[]" });
		db.prepare(`UPDATE characterState SET activeSpells = '[{"id":"a"}]'`).run();
		await migrateV15ToV16(adapt(db));
		expect(db.prepare("SELECT activeSpells FROM characterState").get()).toEqual({ activeSpells: '[{"id":"a"}]' });
		db.close();
	});
});

describe("migrateV16ToV17", () => {
	it("moves a spell's switches to its castings, once, and leaves other settings alone", async () => {
		const db = new Database(":memory:");
		await expect(migrateV16ToV17(adapt(db))).resolves.toBeUndefined();
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, activeSpells TEXT); CREATE TABLE characterSettings (characterId TEXT PRIMARY KEY, preferences TEXT)`);
		const bless = JSON.stringify([{ id: "a", spellId: "srd_bless", name: "Bless", castBy: "other", timeLeft: null }]);
		db.prepare(`INSERT INTO characterState VALUES ('c1', ?), ('c2', '[]'), ('c3', '[]')`).run(bless);
		const other = '{"featureOverrides":{"x":{"hidden":true}}}';
		db.prepare(`INSERT INTO characterSettings VALUES ('c1', '{"cardTint":"red","featureOverrides":{"spell:srd_bless":{"switchedOff":true}}}'), ('c2', ?), ('c3', '{"spell:broken')`).run(other);
		const want = [
			{ characterId: "c1", preferences: '{"cardTint":"red","featureOverrides":{"spell:a":{"switchedOff":true}}}' },
			{ characterId: "c2", preferences: other },
			{ characterId: "c3", preferences: '{"spell:broken' },
		];
		for (let run = 0; run < 2; run++) {
			await migrateV16ToV17(adapt(db));
			expect(db.prepare("SELECT * FROM characterSettings ORDER BY characterId").all()).toEqual(want);
		}
		db.close();
	});
});

describe("migrateV12ToV13", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("marks characters the old builder left as drafts finished, keeping real drafts", async () => {
		db.exec(`CREATE TABLE characters (id TEXT PRIMARY KEY, isDraft INTEGER NOT NULL DEFAULT 0)`);
		db.exec(`CREATE TABLE characterClasses (id TEXT PRIMARY KEY, characterId TEXT NOT NULL)`);
		db.prepare(`INSERT INTO characters VALUES ('done', 1), ('empty', 1), ('fine', 0)`).run();
		db.prepare(`INSERT INTO characterClasses VALUES ('k1', 'done'), ('k2', 'fine')`).run();
		await migrateV12ToV13(adapt(db));
		expect(db.prepare("SELECT id, isDraft FROM characters ORDER BY id").all()).toEqual([
			{ id: "done", isDraft: 0 },
			{ id: "empty", isDraft: 1 },
			{ id: "fine", isDraft: 0 },
		]);
		// Once the column is there it doesn't run again, so new drafts with classes later are left alone.
		db.prepare(`UPDATE characters SET isDraft = 1 WHERE id = 'done'`).run();
		await migrateV12ToV13(adapt(db));
		expect(db.prepare("SELECT isDraft FROM characters WHERE id = 'done'").get()).toEqual({ isDraft: 1 });
	});

	it("adds an empty draftState to existing characters, once", async () => {
		db.exec(`CREATE TABLE characters (id TEXT PRIMARY KEY)`);
		db.prepare(`INSERT INTO characters VALUES ('c1')`).run();
		await migrateV12ToV13(adapt(db));
		await migrateV12ToV13(adapt(db));
		expect(db.prepare("SELECT draftState FROM characters").get()).toEqual({ draftState: null });
	});

	it("is safe on a new database, whose CREATE TABLE already has the column", async () => {
		await expect(migrateV12ToV13(adapt(db))).resolves.toBeUndefined();
		db.exec(CREATE_TABLES_SQL);
		await migrateV12ToV13(adapt(db));
		expect(await hasColumn(adapt(db), "characters", "draftState")).toBe(true);
	});
});

describe("migrateV11ToV12", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds empty bookmarks and recently viewed lists to the settings row", async () => {
		db.exec(`CREATE TABLE appSettings (id TEXT PRIMARY KEY)`);
		db.prepare(`INSERT INTO appSettings VALUES ('s')`).run();
		await migrateV11ToV12(adapt(db));
		await migrateV11ToV12(adapt(db));
		expect(db.prepare("SELECT compendiumBookmarks, compendiumRecent FROM appSettings").get()).toEqual({ compendiumBookmarks: "[]", compendiumRecent: "[]" });
	});

	it("is safe on a new database, whose CREATE TABLE already has the columns", async () => {
		await expect(migrateV11ToV12(adapt(db))).resolves.toBeUndefined();
		db.exec(CREATE_TABLES_SQL);
		await migrateV11ToV12(adapt(db));
		expect(await hasColumn(adapt(db), "appSettings", "compendiumRecent")).toBe(true);
	});
});

describe("migrateV10ToV11", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("numbers existing characters by creation time and adds the settings columns with defaults", async () => {
		db.exec(`CREATE TABLE characters (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL)`);
		db.exec(`CREATE TABLE appSettings (id TEXT PRIMARY KEY)`);
		db.prepare(`INSERT INTO characters VALUES ('b', 'Second', 20), ('a', 'First', 10), ('c', 'Third', 30)`).run();
		db.prepare(`INSERT INTO appSettings VALUES ('s')`).run();
		await migrateV10ToV11(adapt(db));
		expect(db.prepare("SELECT id, sortOrder FROM characters ORDER BY sortOrder").all()).toEqual([
			{ id: "a", sortOrder: 0 },
			{ id: "b", sortOrder: 1 },
			{ id: "c", sortOrder: 2 },
		]);
		expect(db.prepare("SELECT matchDevice, largerText, rulesVersion, contentSources FROM appSettings").get()).toEqual({
			matchDevice: 0,
			largerText: 0,
			rulesVersion: "2024",
			contentSources: "{}",
		});
	});

	it("breaks creation-time ties by id, and leaves a second run's order alone", async () => {
		db.exec(`CREATE TABLE characters (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL)`);
		db.prepare(`INSERT INTO characters VALUES ('y', 'Y', 5), ('x', 'X', 5)`).run();
		await migrateV10ToV11(adapt(db));
		db.prepare(`UPDATE characters SET sortOrder = 9 WHERE id = 'x'`).run();
		await migrateV10ToV11(adapt(db));
		expect(db.prepare("SELECT id, sortOrder FROM characters ORDER BY id").all()).toEqual([
			{ id: "x", sortOrder: 9 },
			{ id: "y", sortOrder: 1 },
		]);
	});

	it("is safe on a new or empty database", async () => {
		await expect(migrateV10ToV11(adapt(db))).resolves.toBeUndefined();
		db.exec(CREATE_TABLES_SQL);
		await migrateV10ToV11(adapt(db));
		expect(await hasColumn(adapt(db), "characters", "sortOrder")).toBe(true);
		expect(await hasColumn(adapt(db), "appSettings", "contentSources")).toBe(true);
	});
});

describe("migrateV9ToV10", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds empty details and untagged, unpinned journal columns to existing rows", async () => {
		db.exec(`CREATE TABLE characters (id TEXT PRIMARY KEY, name TEXT NOT NULL)`);
		db.exec(`CREATE TABLE characterNotes (id TEXT PRIMARY KEY, characterId TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, sortOrder INTEGER NOT NULL, updatedAt INTEGER NOT NULL)`);
		db.prepare(`INSERT INTO characters VALUES ('c1', 'Drake')`).run();
		db.prepare(`INSERT INTO characterNotes VALUES ('n1', 'c1', 'Bonds', 'My order', 0, 5)`).run();
		await migrateV9ToV10(adapt(db));
		expect(db.prepare("SELECT details FROM characters").get()).toEqual({ details: "{}" });
		expect(db.prepare("SELECT tags, pinned, noteDate, sessionNumber FROM characterNotes").get()).toEqual({
			tags: "[]",
			pinned: 0,
			noteDate: null,
			sessionNumber: null,
		});
	});

	it("keeps existing values on a second run, and is safe on a new or empty database", async () => {
		db.exec(CREATE_TABLES_SQL);
		await migrateV9ToV10(adapt(db));
		expect(await hasColumn(adapt(db), "characters", "details")).toBe(true);
		expect(await hasColumn(adapt(db), "characterNotes", "sessionNumber")).toBe(true);
		db.prepare(`INSERT INTO characters (id, name, baseAbilityScores, createdAt, updatedAt, details) VALUES ('c1', 'Drake', '{}', 0, 0, '{"age":"30"}')`).run();
		await migrateV9ToV10(adapt(db));
		expect(db.prepare("SELECT details FROM characters").get()).toEqual({ details: '{"age":"30"}' });
		const empty = new Database(":memory:");
		await expect(migrateV9ToV10(adapt(empty))).resolves.toBeUndefined();
		empty.close();
	});
});

describe("migrateV8ToV9", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds empty combat data to every character, matching the engine's default", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12)`).run();
		await migrateV8ToV9(adapt(db));
		const row = db.prepare("SELECT combat FROM characterState").get() as { combat: string };
		expect(JSON.parse(row.combat)).toEqual(EMPTY_COMBAT);
		expect(JSON.parse(EMPTY_COMBAT_JSON)).toEqual(EMPTY_COMBAT);
	});

	it("keeps existing combat data on a second run", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12)`).run();
		await migrateV8ToV9(adapt(db));
		db.prepare(`UPDATE characterState SET combat = '{"round":4}'`).run();
		await migrateV8ToV9(adapt(db));
		expect(db.prepare("SELECT combat FROM characterState").get()).toEqual({ combat: '{"round":4}' });
	});

	it("is safe on a new database or with no tables", async () => {
		db.exec(CREATE_TABLES_SQL);
		await expect(migrateV8ToV9(adapt(db))).resolves.toBeUndefined();
		expect(await hasColumn(adapt(db), "characterState", "combat")).toBe(true);
		await migrateV8ToV9(adapt(db));
		const empty = new Database(":memory:");
		await expect(migrateV8ToV9(adapt(empty))).resolves.toBeUndefined();
		empty.close();
	});
});

describe("migrateV7ToV8", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds the purse to every character and the money and carrying settings with their defaults", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL)`);
		db.exec(V3_APP_SETTINGS);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12)`).run();
		db.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();

		await migrateV7ToV8(adapt(db));

		const row = db.prepare("SELECT money FROM characterState").get() as { money: string };
		expect(JSON.parse(row.money)).toEqual({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
		expect(db.prepare("SELECT coinHandling, usePlatinum, useElectrum, trackCoinWeight, overCapacityRule FROM appSettings").get()).toEqual({
			coinHandling: "lowest",
			usePlatinum: 1,
			useElectrum: 0,
			trackCoinWeight: 0,
			overCapacityRule: 1,
		});
	});

	it("keeps an existing purse on a second run", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12)`).run();
		await migrateV7ToV8(adapt(db));
		db.prepare(`UPDATE characterState SET money = '{"pp":0,"gp":5,"ep":0,"sp":0,"cp":0}'`).run();
		await migrateV7ToV8(adapt(db));
		expect(db.prepare("SELECT money FROM characterState").get()).toEqual({ money: '{"pp":0,"gp":5,"ep":0,"sp":0,"cp":0}' });
	});

	it("is safe on a new database or with no tables, and a new database gets the money log", async () => {
		db.exec(CREATE_TABLES_SQL);
		await expect(migrateV7ToV8(adapt(db))).resolves.toBeUndefined();
		expect(await hasTable(adapt(db), "moneyLog")).toBe(true);
		expect(await hasColumn(adapt(db), "characterState", "money")).toBe(true);
		const empty = new Database(":memory:");
		await migrateV7ToV8(adapt(empty));
		expect(await hasTable(adapt(empty), "characterState")).toBe(false);
		empty.close();
	});
});

import { CREATE_TABLES_SQL } from "../../db/schemaSql";

/**
 * Wraps a better-sqlite3 database in the async interface the migrations use.
 *
 * @param db - Open better-sqlite3 database.
 * @returns An adapter whose methods run synchronously and resolve at once.
 */
function adapt(db: Database.Database): MigrationDb {
	return {
		getFirstAsync: async <T,>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
		execAsync: async (sql: string) => {
			db.exec(sql);
		},
		getAllAsync: async <T,>(sql: string) => db.prepare(sql).all() as T[],
		runAsync: async (sql: string, params: (string | number | null)[]) => db.prepare(sql).run(...params),
	};
}

/** The appSettings table as it was at schema v3, before the haptics column. */
const V3_APP_SETTINGS = `
	CREATE TABLE appSettings (
		id TEXT PRIMARY KEY DEFAULT 'settings',
		theme TEXT NOT NULL DEFAULT 'parchment',
		diceRollAnimationsEnabled INTEGER NOT NULL DEFAULT 1
	)`;

describe("migrateV3ToV4", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds hapticsOnLongPress to a v3 appSettings table, on for the existing row", async () => {
		db.exec(V3_APP_SETTINGS);
		db.prepare(`INSERT INTO appSettings (id, theme) VALUES ('settings', 'grimoire')`).run();

		await migrateV3ToV4(adapt(db));

		const row = db.prepare("SELECT * FROM appSettings").get() as { theme: string; hapticsOnLongPress: number };
		expect(row.hapticsOnLongPress).toBe(1);
		expect(row.theme).toBe("grimoire");
	});

	it("is safe to run twice", async () => {
		db.exec(V3_APP_SETTINGS);
		await migrateV3ToV4(adapt(db));
		await expect(migrateV3ToV4(adapt(db))).resolves.toBeUndefined();
	});

	it("does nothing on a new database that already has the column", async () => {
		db.exec(CREATE_TABLES_SQL);
		await expect(migrateV3ToV4(adapt(db))).resolves.toBeUndefined();
		expect(await hasColumn(adapt(db), "appSettings", "hapticsOnLongPress")).toBe(true);
	});

	it("does nothing when there is no appSettings table", async () => {
		await migrateV3ToV4(adapt(db));
		expect(await hasTable(adapt(db), "appSettings")).toBe(false);
	});
});

describe("migrateV4ToV5", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds rememberPaneLayout after the v4 column, on for the existing row", async () => {
		db.exec(V3_APP_SETTINGS);
		db.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();
		await migrateV3ToV4(adapt(db));
		db.prepare(`UPDATE appSettings SET hapticsOnLongPress = 0`).run();

		await migrateV4ToV5(adapt(db));

		const row = db.prepare("SELECT * FROM appSettings").get() as { hapticsOnLongPress: number; rememberPaneLayout: number };
		expect(row.rememberPaneLayout).toBe(1);
		expect(row.hapticsOnLongPress).toBe(0);
	});

	it("is safe to run twice and does nothing on a new database or without the table", async () => {
		db.exec(V3_APP_SETTINGS);
		await migrateV4ToV5(adapt(db));
		await expect(migrateV4ToV5(adapt(db))).resolves.toBeUndefined();

		const fresh = new Database(":memory:");
		fresh.exec(CREATE_TABLES_SQL);
		await expect(migrateV4ToV5(adapt(fresh))).resolves.toBeUndefined();
		expect(await hasColumn(adapt(fresh), "appSettings", "rememberPaneLayout")).toBe(true);
		fresh.close();

		const empty = new Database(":memory:");
		await migrateV4ToV5(adapt(empty));
		expect(await hasTable(adapt(empty), "appSettings")).toBe(false);
		empty.close();
	});
});

describe("migrateV5ToV6", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds the Character pane columns with their defaults to existing rows", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL)`);
		db.exec(V3_APP_SETTINGS);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12)`).run();
		db.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();

		await migrateV5ToV6(adapt(db));

		const state = db.prepare("SELECT * FROM characterState").get() as Record<string, unknown>;
		expect(state).toMatchObject({ currentHp: 12, hitDiceUsed: "{}", inspiration: 0, maxHpOverride: null });
		const settings = db.prepare("SELECT * FROM appSettings").get() as Record<string, unknown>;
		expect(settings).toMatchObject({ critRule: "rollTwice", fastRollAutoAdvantage: 1 });
	});

	it("is safe to run twice, on a new database, or with no tables", async () => {
		db.exec(CREATE_TABLES_SQL);
		await migrateV5ToV6(adapt(db));
		await expect(migrateV5ToV6(adapt(db))).resolves.toBeUndefined();
		expect(await hasColumn(adapt(db), "characterState", "maxHpOverride")).toBe(true);

		const empty = new Database(":memory:");
		await migrateV5ToV6(adapt(empty));
		expect(await hasTable(adapt(empty), "characterState")).toBe(false);
		empty.close();
	});
});

describe("migrateV6ToV7", () => {
	let db: Database.Database;

	beforeEach(() => {
		db = new Database(":memory:");
	});

	afterEach(() => db.close());

	it("adds the Stats pane columns and table, and moves ability overrides into skill entries", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL, skillAbilityOverrides TEXT)`);
		db.exec(V3_APP_SETTINGS);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12, '{"intimidation":"STR"}')`).run();
		db.prepare(`INSERT INTO characterState VALUES ('c2', 9, NULL)`).run();
		db.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();

		await migrateV6ToV7(adapt(db));

		const rows = db.prepare("SELECT characterId, skillEntries FROM characterState ORDER BY characterId").all() as {
			characterId: string;
			skillEntries: string;
		}[];
		expect(JSON.parse(rows[0].skillEntries)).toEqual([
			{ id: "intimidation", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null },
		]);
		expect(rows[1].skillEntries).toBe("[]");
		expect(db.prepare("SELECT skillOrder FROM appSettings").get()).toEqual({ skillOrder: "alphabetical" });
		expect(await hasTable(adapt(db), "contentSkills")).toBe(true);
	});

	it("doesn't move overrides again on a second run", async () => {
		db.exec(`CREATE TABLE characterState (characterId TEXT PRIMARY KEY, currentHp INTEGER NOT NULL, skillAbilityOverrides TEXT)`);
		db.prepare(`INSERT INTO characterState VALUES ('c1', 12, '{"insight":"CHA"}')`).run();
		await migrateV6ToV7(adapt(db));
		db.prepare(`UPDATE characterState SET skillEntries = '[]'`).run();
		await migrateV6ToV7(adapt(db));
		expect(db.prepare("SELECT skillEntries FROM characterState").get()).toEqual({ skillEntries: "[]" });
	});

	it("is safe on a new database or with no tables", async () => {
		db.exec(CREATE_TABLES_SQL);
		await expect(migrateV6ToV7(adapt(db))).resolves.toBeUndefined();
		const empty = new Database(":memory:");
		await migrateV6ToV7(adapt(empty));
		expect(await hasTable(adapt(empty), "characterState")).toBe(false);
		empty.close();
	});
});

describe("overridesToEntries", () => {
	it("ignores bad JSON, non-objects and unknown abilities", () => {
		expect(overridesToEntries(null)).toEqual([]);
		expect(overridesToEntries("not json")).toEqual([]);
		expect(overridesToEntries("[1]")).toEqual([]);
		expect(overridesToEntries('{"arcana":"XYZ","stealth":"WIS"}').map((e) => e.id)).toEqual(["stealth"]);
	});
});
