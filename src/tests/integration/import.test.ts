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
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { loadCatalog, pendingKinds, saveImports, withFeatures } from "../../data/import/save";
import { useContentStore } from "../../store/contentStore";
import { setDownloads } from "../helpers/contentStatus";
import { OLD, bundle, fileText, state } from "../helpers/importFixtures";

const mockDownload = jest.fn();
jest.mock("../../data/import/portraitLink", () => ({ downloadPortrait: (link: string) => mockDownload(link) }));

const mockFiles = { save: jest.fn((id: string) => `portraits/${id}.png`), remove: jest.fn(), opens: jest.fn(async () => true) };
jest.mock("../../data/portraits", () => ({ savePortrait: (id: string) => mockFiles.save(id), portraitOpens: () => mockFiles.opens(), deletePortrait: (stored: string | null) => mockFiles.remove(stored) }));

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
async function importText(text: string): Promise<string[]> {
	const saved = await saveImports(readDragonLedger(text).characters.map((c) => ({ bundle: c.bundle, origin: { source: "dragonLedger", fileName: "Drake.json", original: c.original } })));
	return saved.map((s) => s.id);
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
		{ id: "srd_backpack", name: "Backpack", container: true, weightless: false, tool: false },
		{ id: "srd_lyre", name: "Lyre", container: false, weightless: false, tool: true },
		{ id: "srd_rope", name: "Rope", container: false, weightless: false, tool: false },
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

it("knows which kinds of content aren't all here, whether slow or failed", () => {
	setDownloads();
	expect(pendingKinds(useContentStore.getState().status)).toEqual([]);
	setDownloads({ classes: "failed", items: "downloading", skills: "waiting" });
	// Subclasses come with the classes. Files don't refer to skills' descriptions.
	expect(pendingKinds(useContentStore.getState().status)).toEqual(["class", "subclass", "item"]);
});

/** A character with a picture, ready to save. */
const WITH_PICTURE = { bundle: bundle(), origin: { source: "fightClub" as const, fileName: "Drake.xml", original: "<pc/>" }, portrait: { base64: "iVBORw0KGgo=", type: "png" as const } };

it("saves the picture and points the character at it", async () => {
	const [{ id, pictureLost }, plain] = await saveImports([WITH_PICTURE, { ...WITH_PICTURE, portrait: undefined }]);
	expect((await charDb.getCharacter(id)).portraitUri).toBe(`portraits/${id}.png`);
	expect((await charDb.getCharacter(plain.id)).portraitUri).toBeNull();
	expect([pictureLost, plain.pictureLost]).toEqual([false, false]);
});

it("deletes a picture that doesn't open and says it's missing", async () => {
	mockFiles.opens.mockResolvedValueOnce(false);
	mockFiles.remove.mockClear();
	const [{ id, pictureLost }] = await saveImports([WITH_PICTURE]);
	expect(pictureLost).toBe(true);
	expect((await charDb.getCharacter(id)).portraitUri).toBeNull();
	expect(mockFiles.remove).toHaveBeenCalledWith(`portraits/${id}.png`);
});

it("downloads linked pictures a few at a time, and says which ones couldn't be had", async () => {
	let [running, most] = [0, 0];
	mockDownload.mockImplementation(async (link: string) => {
		most = Math.max(most, ++running);
		await new Promise((resolve) => setTimeout(resolve, 1));
		running--;
		return link.endsWith("2") ? null : WITH_PICTURE.portrait;
	});
	const saved = await saveImports([0, 1, 2, 3, 4].map((i) => ({ ...WITH_PICTURE, portrait: undefined, portraitLink: `https://i.example.com/${i}` })));
	expect(saved.map((s) => s.pictureLost)).toEqual([false, false, true, false, false]);
	expect((await charDb.getCharacter(saved[4].id)).portraitUri).toBe(`portraits/${saved[4].id}.png`);
	expect((await charDb.getCharacter(saved[2].id)).portraitUri).toBeNull();
	expect(most).toBe(3);
});

it("imports without the picture when it can't be written, and removes it when the import fails", async () => {
	mockFiles.save.mockImplementationOnce(() => {
		throw new Error("disk full");
	});
	const [{ id, pictureLost }] = await saveImports([WITH_PICTURE]);
	expect(pictureLost).toBe(true);
	expect((await charDb.getCharacter(id)).portraitUri).toBeNull();
	mockFiles.remove.mockClear();
	const broken = { ...WITH_PICTURE, bundle: bundle({}, { raceId: "nowhere" }) };
	await expect(saveImports([broken])).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT_FOREIGNKEY" });
	expect(mockFiles.remove.mock.calls[0][0]).toMatch(/^portraits\/.+\.png$/);
});

it("lists the features each class, subclass, species and background gives", async () => {
	mockDb.pragma("foreign_keys = OFF");
	for (const name of ["Smite", "Aura", "Darkvision", "Feat"]) insertContent("contentFeatures", `f_${name}`, name);
	/**
	 * Fills in a JSON column.
	 *
	 * @param table - The content table.
	 * @param column - The column.
	 * @param value - What to store.
	 */
	const set = (table: string, column: string, value: unknown) => mockDb.prepare(`UPDATE ${table} SET ${column} = ?`).run(JSON.stringify(value));
	set("contentClasses", "progression", [{ level: 2, featureId: "f_Smite" }, { level: 3, featureId: "f_gone" }]);
	set("contentSubclasses", "progression", [{ level: 7, featureId: "f_Aura" }]);
	set("contentRaces", "featureIds", ["f_Darkvision"]);
	set("contentBackgrounds", "featureIds", ["f_Feat"]);
	set("contentBackgrounds", "skillProficiencies", ["Stealth and Sleight of Hand"]);
	const c = await withFeatures(await loadCatalog());
	expect(c.background[0].skills).toEqual(["sleightOfHand", "stealth"]);
	expect([c.class, c.subclass, c.species, c.background].map((rows) => rows[0].features)).toEqual([[{ id: "f_Smite", name: "Smite", level: 2 }], [{ id: "f_Aura", name: "Aura", level: 7 }], [{ id: "f_Darkvision", name: "Darkvision", level: 1 }], [{ id: "f_Feat", name: "Feat", level: 1 }]]);
});

it("keeps another app's hit point maximum when the matched species adds to it too", async () => {
	mockDb.pragma("foreign_keys = OFF");
	insertContent("contentFeatures", "srd_dwarven-toughness", "Dwarven Toughness", { description: "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level." });
	mockDb.prepare("UPDATE contentRaces SET featureIds = ?").run('["srd_dwarven-toughness"]');
	/**
	 * Imports the fixture as if from an app, and opens it.
	 *
	 * @param source - The app.
	 * @param rollValue - The level 1 hit points before Constitution.
	 * @param savedHp - Hit points saved on the character's own Dwarven Toughness, or 0 for none.
	 * @returns The maximum on the sheet.
	 */
	const maximum = async (source: "fightClub" | "dragonLedger" | "characterCraft", rollValue = 10, savedHp = 0) => {
		const file = bundle();
		if (savedHp) file.features = [{ ...FULL.features[0], name: "Dwarven Toughness", mechanicalEffectsOverride: [{ type: "FlatBonus", id: "hp", target: "maxHp", amount: savedHp }] }];
		file.hpRolls[0].rollValue = rollValue;
		const [{ id }] = await saveImports([{ bundle: file, origin: { source, fileName: null, original: "" } }]);
		await useCharacterStore.getState().loadCharacter(id);
		const { computedMaxHp, activeState } = useCharacterStore.getState();
		return activeState!.maxHpOverride ?? computedMaxHp;
	};
	// 10 + 2 in the file.
	expect(await maximum("fightClub")).toBe(12);
	// A roll of 1 can't go lower, so the file's 3 is set by hand.
	expect(await maximum("fightClub", 1)).toBe(3);
	// The file's own +3 becomes the rules' +1, and the total stays 15.
	expect(await maximum("fightClub", 10, 3)).toBe(15);
	// These files keep the rolls themselves and leave features out.
	expect(await maximum("dragonLedger")).toBe(13);
	expect(await maximum("characterCraft")).toBe(13);
	// Except when the rules give less than the file's own bonus did: 12 and 3 stay 15.
	expect(await maximum("characterCraft", 10, 3)).toBe(15);
});

it("keeps another app's hit point maximum when a worn item adds to it", async () => {
	mockDb.pragma("foreign_keys = OFF");
	insertContent("contentItems", "srd_axe", "Berserker Axe", { description: "While attuned to this weapon, your Hit Point maximum increases by 1 for each level you have attained." });
	insertContent("contentItems", "srd_amulet", "Amulet of Health", { description: "Your Constitution is 19 while you wear this amulet." });
	/**
	 * Imports the fixture (12 hit points) with an item, and opens it.
	 *
	 * @param itemContentId - The item.
	 * @param equipped - Whether it's in use.
	 * @returns The maximum on the sheet, and with the item taken off.
	 */
	const maximum = async (itemContentId: string, equipped = true) => {
		const file = bundle();
		file.state.inventory = [{ id: "i", itemContentId, quantity: 1, equipped, attuned: true }];
		const [{ id }] = await saveImports([{ bundle: file, origin: { source: "fightClub", fileName: null, original: "" } }]);
		await useCharacterStore.getState().loadCharacter(id);
		expect(useCharacterStore.getState().activeState!.maxHpOverride).toBeNull();
		return [useCharacterStore.getState().computedMaxHp, activeNumbersWith({ inventory: [] }).computedMaxHp];
	};
	expect(await maximum("srd_axe")).toEqual([12, 11]);
	expect(await maximum("srd_amulet")).toEqual([12, 10]);
	expect(await maximum("srd_rope")).toEqual([12, 12]);
});

it("keeps another app's final scores when a class feature raises them too", async () => {
	mockDb.pragma("foreign_keys = OFF");
	insertContent("contentFeatures", "srd_primal-champion", "Primal Champion", { description: "Your Strength and Constitution scores increase by 4, to a maximum of 25." });
	mockDb.prepare("UPDATE contentClasses SET progression = ?").run('[{"level":1,"featureId":"srd_primal-champion"}]');
	/**
	 * Imports the fixture as if from an app, and opens it.
	 *
	 * @param source - The app.
	 * @param STR - The Strength in the file.
	 * @returns Strength, Constitution and maximum HP on the sheet.
	 */
	const sheet = async (source: "fightClub" | "dragonLedger" | "characterCraft", STR: number) => {
		const file = bundle();
		file.character.baseAbilityScores = { ...file.character.baseAbilityScores, STR };
		const [{ id }] = await saveImports([{ bundle: file, origin: { source, fileName: null, original: "" } }]);
		await useCharacterStore.getState().loadCharacter(id);
		const { effectiveScores, computedMaxHp } = useCharacterStore.getState();
		return [effectiveScores!.STR, effectiveScores!.CON, computedMaxHp];
	};
	const { CON } = bundle().character.baseAbilityScores;
	for (const source of ["fightClub", "characterCraft"] as const) {
		expect(await sheet(source, 24)).toEqual([24, CON, 12]);
		// Past the feature's maximum (a magic item, say) it stays as well.
		expect((await sheet(source, 27))[0]).toBe(27);
	}
	// This app's own file has the scores without features: Constitution's 4 more is 2 more hit points.
	expect(await sheet("dragonLedger", 20)).toEqual([24, CON + 4, 14]);
});
