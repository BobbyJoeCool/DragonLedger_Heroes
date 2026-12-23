/**
 * Saves imported characters into a real in-memory SQLite database with foreign
 * keys on, as in the app: a content id that doesn't exist, or a write outside
 * the transaction, fails here.
 */

import Database from "better-sqlite3";
import * as charDb from "../../db/characterDb";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";
import { buildExportFile, loadCharacterBundle } from "../../data/characterExport";
import { readDragonLedger } from "../../data/import/dragonLedger";
import { findUnmatched } from "../../data/import/match";
import { contentReady, loadCatalog, saveImports } from "../../data/import/save";
import { OLD, bundle, fileText, state } from "../helpers/importFixtures";

let mockDb: Database.Database;
let mockNextId = 0;
// UUID-shaped, like the app's.
jest.mock("../../utils/uuid", () => ({ newId: () => `00000000-0000-4000-8000-${String(++mockNextId).padStart(12, "0")}` }));
jest.mock("../../db/schema", () => {
	const db = {
		runAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).run(...params),
		getFirstAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).get(...params) ?? null,
		getAllAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).all(...params),
		withTransactionAsync: async (work: () => Promise<void>) => {
			mockDb.exec("BEGIN");
			try {
				await work();
				mockDb.exec("COMMIT");
			} catch (e) {
				mockDb.exec("ROLLBACK");
				throw e;
			}
		},
	};
	return { getDb: () => db };
});

beforeEach(() => {
	mockDb = new Database(":memory:");
	mockDb.exec(CREATE_TABLES_SQL);
	// The content rows' other columns don't matter here; the foreign keys to their ids do.
	mockDb.pragma("foreign_keys = OFF");
	mockDb.pragma("ignore_check_constraints = ON");
	insertContent("contentClasses", "srd_paladin", "Paladin");
	insertContent("contentSubclasses", "srd_devotion", "Oath of Devotion", { classId: "srd_paladin" });
	insertContent("contentRaces", "srd_dwarf", "Dwarf");
	insertContent("contentBackgrounds", "srd_soldier", "Soldier");
	insertContent("contentMonsters", "srd_owl", "Owl");
	insertContent("contentItems", "srd_backpack", "Backpack", { description: "A backpack holds up to 30 pounds." });
	insertContent("contentItems", "srd_lyre", "Lyre", { type: "tools" });
	insertContent("contentItems", "srd_rope", "Rope", { description: "50 feet long." });
	mockDb.pragma("foreign_keys = ON");
});

afterEach(() => mockDb.close());

/**
 * Inserts a content row, filling every other required column with an empty value.
 *
 * @param table - The content table.
 * @param id - Its id.
 * @param name - Its name.
 * @param fields - Other columns that matter.
 */
function insertContent(table: string, id: string, name: string, fields: Record<string, string> = {}): void {
	const columns = mockDb.prepare(`SELECT name FROM pragma_table_info('${table}') WHERE "notnull" = 1 OR name = 'id'`).all() as { name: string }[];
	const row: Record<string, string> = Object.fromEntries(columns.map((c) => [c.name, ""]));
	Object.assign(row, { id, name }, fields);
	const keys = Object.keys(row);
	mockDb.prepare(`INSERT INTO ${table} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...keys.map((k) => row[k]));
}

/** A character that uses every table an import writes. */
const FULL = bundle(
	{
		state: state({
			activeTransformId: OLD.form,
			transformTempHp: 3,
			quickAccessPins: [{ id: "p", pinType: "feature", referenceId: OLD.feature, label: "Lucky", subtitle: null }],
		}),
		features: [
			{ id: OLD.feature, characterId: OLD.character, grantSource: "manual", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, name: "Lucky", description: "Three points" },
		],
		companions: [{ id: "k", characterId: OLD.character, contentMonsterId: "srd_owl", customName: "Hoot", source: "Find Familiar", currentHp: 1, maxHpOverride: null, conditions: [], isActive: true }],
		transforms: [{ id: OLD.form, characterId: OLD.character, contentMonsterId: "srd_owl", source: "wildShape" }],
		notes: [{ id: OLD.note, characterId: OLD.character, title: "Phandalin", body: "Met Gundren", sortOrder: 0, updatedAt: 5, tags: [], pinned: false, noteDate: null, sessionNumber: null }],
		settings: { featureOverrides: { [`custom:${OLD.feature}`]: { pinned: true } } },
	},
	{ classes: [{ id: "c", characterId: OLD.character, classId: "srd_paladin", subclassId: "srd_devotion", level: 3, order: 0 }] },
);

/**
 * Reads a file and saves everyone in it.
 *
 * @param text - The file.
 * @returns The new characters' ids.
 */
function importText(text: string): Promise<string[]> {
	return saveImports(readDragonLedger(text).characters.map((c) => ({ bundle: c.bundle, origin: { source: "dragonLedger", fileName: "Drake.json", original: c.original } })));
}

it("saves every part of a character, with references pointing at the new rows", async () => {
	const [id] = await importText(fileText(FULL));
	expect(id).not.toBe(OLD.character);
	const saved = await loadCharacterBundle(id);
	expect(saved.character).toMatchObject({ name: "Drake", isDraft: false, raceId: "srd_dwarf", backgroundId: "srd_soldier" });
	expect(saved.character.classes[0]).toMatchObject({ classId: "srd_paladin", subclassId: "srd_devotion", level: 3 });
	expect(saved.hpRolls).toHaveLength(1);
	expect(saved.companions[0]).toMatchObject({ customName: "Hoot", characterId: id });
	expect(saved.notes[0]).toMatchObject({ title: "Phandalin", characterId: id });
	const feature = saved.features[0].id;
	expect(feature).not.toBe(OLD.feature);
	expect(saved.settings.featureOverrides).toEqual({ [`custom:${feature}`]: { pinned: true } });
	expect(saved.state.quickAccessPins[0].referenceId).toBe(feature);
	expect(saved.state).toMatchObject({ activeTransformId: saved.transforms[0].id, transformTempHp: 3 });
});

it("imports an exported character again and again as separate copies", async () => {
	const [first] = await importText(fileText(FULL));
	const text = JSON.stringify(buildExportFile([await loadCharacterBundle(first)], 1));
	const [second] = await importText(text);
	const [third] = await importText((await charDb.getCharacterImport(second))!.original);
	expect((await charDb.getAllCharacters()).map((c) => c.id)).toEqual([first, second, third]);
	const [a, b] = await Promise.all([loadCharacterBundle(first), loadCharacterBundle(third)]);
	expect(b.state.currentHp).toBe(a.state.currentHp);
	expect(b.settings.featureOverrides).toEqual({ [`custom:${b.features[0].id}`]: { pinned: true } });
});

it("keeps the original file with the character, and deletes it with them", async () => {
	const [id] = await importText(fileText(FULL));
	expect(await charDb.getImportedCharacterIds()).toEqual([id]);
	expect(await charDb.getCharacterImport(id)).toMatchObject({ source: "dragonLedger", fileName: "Drake.json" });
	await charDb.deleteCharacter(id);
	expect(await charDb.getImportedCharacterIds()).toEqual([]);
	expect(await charDb.getCharacterImport(id)).toBeNull();
});

it("saves nobody when one character in the file fails", async () => {
	const broken = bundle({}, { name: "Vigo", raceId: "x_half-orc" });
	await expect(importText(fileText(FULL, broken))).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" });
	expect(await charDb.getAllCharacters()).toEqual([]);
	expect(await charDb.getImportedCharacterIds()).toEqual([]);
});

it("reads the names on this device for matching", async () => {
	const catalog = await loadCatalog();
	expect(catalog.subclass).toEqual([{ id: "srd_devotion", name: "Oath of Devotion", classId: "srd_paladin" }]);
	expect(catalog.item).toEqual([
		{ id: "srd_backpack", name: "Backpack", container: true, tool: false },
		{ id: "srd_lyre", name: "Lyre", container: false, tool: true },
		{ id: "srd_rope", name: "Rope", container: false, tool: false },
	]);
	expect(catalog.class[0]).toHaveProperty("hitDie");
	expect(findUnmatched([FULL], catalog)).toEqual([]);
});

it("moves references for row ids of any shape, and never touches text the player wrote", async () => {
	const file = bundle({
		state: state({ activeTransformId: "form-1", classResources: { "feature:custom:f1": { current: 1, max: 3 }, rage: { current: 2, max: 2 } } }),
		features: [{ ...FULL.features[0], id: "f1" }],
		transforms: [{ ...FULL.transforms[0], id: "form-1" }],
		settings: { featureOverrides: { "custom:f1": { text: "See custom:f1", uses: { name: "Luck", max: 3, resetOn: "longRest" } }, "srd_rage": { hidden: true } } },
	});
	const [id] = await importText(fileText(file));
	const saved = await loadCharacterBundle(id);
	const key = `custom:${saved.features[0].id}`;
	expect(saved.state.activeTransformId).toBe(saved.transforms[0].id);
	expect(saved.state.classResources).toEqual({ [`feature:${key}`]: { current: 1, max: 3 }, rage: { current: 2, max: 2 } });
	expect(saved.settings.featureOverrides).toEqual({ [key]: { text: "See custom:f1", uses: { name: "Luck", max: 3, resetOn: "longRest" } }, srd_rage: { hidden: true } });
});

it("keeps when a journal note was last changed", async () => {
	const [id] = await importText(fileText(FULL));
	expect((await loadCharacterBundle(id)).notes[0].updatedAt).toBe(5);
});

it("knows when what a file needs is still downloading", async () => {
	const catalog = await loadCatalog();
	expect(await contentReady([], catalog)).toBe(true);
	expect(await contentReady(["creature"], catalog)).toBe(true);
	expect(await contentReady(["creature"], { ...catalog, creature: [] })).toBe(false);
	// Mundane items are saved before the magic ones.
	expect(await contentReady(["item"], catalog)).toBe(false);
	mockDb.pragma("foreign_keys = OFF");
	insertContent("contentItems", "srd_bag", "Bag of Holding", { sourceId: "srd2024", type: "wondrous-item", requiresAttunement: "0" });
	expect(await contentReady(["item"], catalog)).toBe(true);
});
