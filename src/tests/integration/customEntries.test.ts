/**
 * Custom entries against a real in-memory SQLite database, with foreign keys
 * on: creating, copying, editing, deleting and putting back a condition, what
 * a character who has it sees, what stays in the database afterwards, and the
 * definitions a character's file carries to another device.
 */

import Database from "better-sqlite3";
import { createEntry, deleteEntry, editEntry, getEntryUsers, putBackEntry, readEntry } from "../../data/customEntries";
import { buildExportFile, loadCharacterBundle } from "../../data/characterExport";
import { loadConditionRows } from "../../data/gear";
import { readDragonLedger } from "../../data/import/dragonLedger";
import { findUnmatched } from "../../data/import/match";
import { loadCatalog, saveImports } from "../../data/import/save";
import * as charDb from "../../db/characterDb";
import { getAll, getContentNames, getContentSources, getFeats } from "../../db/contentDb";
import { removeUnusedDeleted } from "../../db/customEntryDb";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";
import { conditionEffectList, conditionSourceKey } from "../../engine/conditionEffects";
import { useCharacterStore } from "../../store/characterStore";
import { useContentStore } from "../../store/contentStore";

let mockDb: Database.Database;
jest.mock("../../utils/uuid", () => ({ newId: () => jest.requireActual<typeof import("crypto")>("crypto").randomUUID() }));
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

const POISONED = { id: "srd-2024_poisoned", sourceId: "srd2024", name: "Poisoned", featureIds: '["poison"]', description: "You have Disadvantage on attack rolls and ability checks.", extraData: '{"page":1}' };

/**
 * The customEntries row of an entry.
 *
 * @param id - The entry.
 * @returns The row, or undefined.
 */
const record = (id: string) => mockDb.prepare("SELECT * FROM customEntries WHERE id = ?").get(id) as { kind: string; createdAt: number; updatedAt: number; deletedAt: number | null } | undefined;

/**
 * The names a list to pick conditions from shows.
 *
 * @returns The names.
 */
const listed = async () => (await getAll<{ name: string }>("contentConditions")).map((c) => c.name);

/**
 * Makes a character and opens it, with conditions on it.
 *
 * @param name - Its name.
 * @param conditions - The conditions' content ids.
 * @returns Its id.
 */
async function openCharacter(name: string, conditions: string[]): Promise<string> {
	const id = `c-${name}`;
	mockDb.prepare("INSERT INTO characters (id, name, baseAbilityScores, createdAt, updatedAt) VALUES (?, ?, ?, 0, 0)").run(id, name, '{"STR":10,"DEX":10,"CON":10,"INT":10,"WIS":10,"CHA":10}');
	mockDb
		.prepare("INSERT INTO characterState (characterId, currentHp, inventory, spellSlots, knownSpells, classResources, conditions, loadouts) VALUES (?, 1, '[]', '{}', '[]', '{}', ?, '[]')")
		.run(id, JSON.stringify(conditions.map((conditionContentId) => ({ conditionContentId }))));
	await useCharacterStore.getState().loadCharacter(id);
	return id;
}

/** Waits for the open character to read its content again after a change. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

/**
 * The d20 disadvantages counting on the open character, as what they're from.
 *
 * @returns The sources' names.
 */
const disadvantages = () => useCharacterStore.getState().resolvedEffects!.advantages.filter((a) => a.state === "disadvantage").map((a) => a.source?.name);

let now = 1000;
beforeEach(() => {
	now = 1000;
	jest.spyOn(Date, "now").mockImplementation(() => now);
	mockDb = new Database(":memory:");
	mockDb.pragma("foreign_keys = ON");
	mockDb.exec(CREATE_TABLES_SQL);
	mockDb.prepare("INSERT INTO contentSources (id, name, importedAt) VALUES ('srd2024', 'SRD', 0)").run();
	mockDb.prepare("INSERT INTO contentConditions (id, sourceId, name, featureIds, description, extraData) VALUES (@id, @sourceId, @name, @featureIds, @description, @extraData)").run(POISONED);
});

afterEach(async () => {
	useCharacterStore.getState().clearActiveCharacter();
	await settled();
	mockDb.close();
	jest.restoreAllMocks();
});

it("creates a blank entry under Homebrew, and tells the screens", async () => {
	const before = useContentStore.getState().revision;
	const id = await createEntry("condition", { name: "Hexed", description: null });
	expect(id).toMatch(/^homebrew_[0-9a-f-]{36}$/);
	expect(await readEntry("condition", id)).toEqual({ id, sourceId: "homebrew", name: "Hexed", featureIds: "[]", description: null, extraData: null });
	expect(record(id)).toMatchObject({ kind: "condition", createdAt: 1000, updatedAt: 1000, deletedAt: null });
	expect(await getContentSources()).toContainEqual({ id: "homebrew", name: "Homebrew" });
	expect(useContentStore.getState().revision).toBe(before + 1);
	// The second one finds the source there.
	await createEntry("condition", { name: "Dazed", description: null });
	expect(await listed()).toEqual(expect.arrayContaining(["Hexed", "Dazed", "Poisoned"]));
});

it("copies an entry with what the form doesn't show, and leaves the original alone", async () => {
	const original = await readEntry("condition", POISONED.id);
	const id = await createEntry("condition", { name: "Queasy", description: "Your Speed is 0." }, original);
	expect(await readEntry("condition", id)).toEqual({ ...POISONED, id, sourceId: "homebrew", name: "Queasy", description: "Your Speed is 0." });
	expect(await readEntry("condition", POISONED.id)).toEqual(POISONED);
});

it("saves nothing when part of it fails", async () => {
	await expect(createEntry("condition", { name: null })).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT_NOTNULL" });
	expect(mockDb.prepare("SELECT count(*) AS n FROM customEntries").get()).toEqual({ n: 0 });
	expect(await getContentSources()).toHaveLength(1);
});

it("edits only the player's own entries", async () => {
	await editEntry("condition", POISONED.id, { name: "Changed" });
	expect((await readEntry("condition", POISONED.id))?.name).toBe("Poisoned");
	await deleteEntry("condition", POISONED.id);
	expect(await listed()).toEqual(["Poisoned"]);
});

it("updates a character who has an edited entry, and keeps what they switched off", async () => {
	const id = await createEntry("condition", { name: "Hexed", description: "You have Disadvantage on ability checks." });
	const characterId = await openCharacter("Drake", [id]);
	expect(disadvantages()).toEqual(["Hexed"]);

	// Switch that effect off, then give the condition a second one and another name.
	const [{ effectKey }] = conditionEffectList([{ conditionContentId: id }], await loadConditionRows(), []);
	await useCharacterStore.getState().saveSettings({ featureOverrides: { [conditionSourceKey(id)]: { effectsOff: [effectKey] } } });
	expect(disadvantages()).toEqual([]);

	now = 2000;
	await editEntry("condition", id, { name: "Hexed badly", description: "You have Disadvantage on ability checks. You have Disadvantage on attack rolls." });
	await settled();
	expect(disadvantages()).toEqual(["Hexed badly"]);
	expect(useCharacterStore.getState().resolvedEffects!.advantages.map((a) => a.roll)).toEqual(["attack"]);
	expect(record(id)).toMatchObject({ createdAt: 1000, updatedAt: 2000 });
	expect((await charDb.getCharacterState(characterId)).conditions).toEqual([{ conditionContentId: id }]);
});

it("removes an entry nobody has, and remembers that it was deleted", async () => {
	const id = await createEntry("condition", { name: "Hexed", description: null });
	expect(await getEntryUsers(id)).toEqual([]);
	now = 3000;
	await deleteEntry("condition", id);
	expect(await readEntry("condition", id)).toBeNull();
	expect(record(id)).toMatchObject({ updatedAt: 3000, deletedAt: 3000 });
	// With its content gone it can't come back.
	await putBackEntry("condition", id);
	expect(record(id)?.deletedAt).toBe(3000);
});

it("hides an entry a character has from every list, keeps it working there, and puts it back", async () => {
	const id = await createEntry("condition", { name: "Hexed", description: "You have Disadvantage on ability checks." });
	await openCharacter("Mira", []);
	mockDb
		.prepare("INSERT INTO contentMonsters (id, sourceId, name, cr, size, type, ac, hitDice, proficiencyBonus, speeds, abilityScores, senses, languages) VALUES ('owl', 'srd2024', 'Owl', 0, 'tiny', 'beast', 11, '1d4', 2, '{}', '{}', '{}', '')")
		.run();
	// A companion's condition counts as the character's.
	mockDb.prepare("INSERT INTO characterCompanions (id, characterId, contentMonsterId, source, currentHp, conditions) VALUES ('p', 'c-Mira', 'owl', 'Find Familiar', 1, ?)").run(JSON.stringify([{ conditionContentId: id }]));
	await openCharacter("drake", [id]);
	expect((await getEntryUsers(id)).map((u) => u.name)).toEqual(["drake", "Mira"]);

	await deleteEntry("condition", id);
	await settled();
	expect(await listed()).toEqual(["Poisoned"]);
	expect((await getContentNames("contentConditions")).map((c) => c.name)).toEqual(["Poisoned"]);
	expect(disadvantages()).toEqual(["Hexed"]);
	expect(useCharacterStore.getState().activeConditionRows[id].deletedAt).toBe(1000);
	expect(useCharacterStore.getState().activeConditionRows[POISONED.id].deletedAt).toBeNull();

	now = 4000;
	await putBackEntry("condition", id);
	await settled();
	expect(await listed()).toEqual(expect.arrayContaining(["Hexed"]));
	expect(record(id)).toMatchObject({ updatedAt: 4000, deletedAt: null });
	expect(useCharacterStore.getState().activeConditionRows[id].deletedAt).toBeNull();
});

it("tidies up a deleted entry once nobody has it, unless Undo could bring it back", async () => {
	const id = await createEntry("condition", { name: "Hexed", description: null });
	await openCharacter("Drake", [id]);
	await deleteEntry("condition", id);
	await removeUnusedDeleted();
	expect(await readEntry("condition", id)).not.toBeNull();

	await useCharacterStore.getState().updateConditions([]);
	await charDb.addRollHistoryEntry({ characterId: "c-Drake", rollType: "custom", label: "Long rest", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: { conditions: [{ conditionContentId: id }] } } } as never);
	await removeUnusedDeleted();
	expect(await readEntry("condition", id)).not.toBeNull();

	mockDb.prepare("DELETE FROM rollHistory").run();
	await removeUnusedDeleted();
	expect(await readEntry("condition", id)).toBeNull();
	expect(record(id)?.deletedAt).toBe(1000);
});

it("leaves deleted feats out of the feat list", async () => {
	mockDb.prepare("INSERT INTO contentFeatures (id, sourceId, name, featureType) VALUES ('alert', 'srd2024', 'Alert', 'FEAT'), ('mine', 'srd2024', 'Mine', 'FEAT')").run();
	mockDb.prepare("INSERT INTO customEntries (id, kind, createdAt, updatedAt, deletedAt) VALUES ('mine', 'feat', 0, 0, 5)").run();
	expect((await getFeats<{ id: string }>()).map((f) => f.id)).toEqual(["alert"]);
	// A kind this version doesn't know isn't touched.
	await removeUnusedDeleted();
	expect(mockDb.prepare("SELECT id FROM contentFeatures WHERE id = 'mine'").get()).toBeTruthy();
});

it("ends concentration for a custom condition that brings Incapacitated", async () => {
	const id = await createEntry("condition", { name: "Dazzled", description: "You have the Incapacitated condition." });
	await openCharacter("Elara", []);
	const { activeState, saveState } = useCharacterStore.getState();
	await saveState({ ...activeState!, combat: { ...activeState!.combat, concentration: { spellId: "bless", name: "Bless" } as never } });
	expect(useCharacterStore.getState().activeState?.combat.concentration).not.toBeNull();
	await useCharacterStore.getState().updateConditions([{ conditionContentId: id }]);
	expect(useCharacterStore.getState().activeState?.combat.concentration).toBeNull();
});

describe("conditions that bring another by name", () => {
	/**
	 * Hexed, and Jinxed, which brings it.
	 *
	 * @returns Their ids.
	 */
	const pair = async () => {
		const hexed = await createEntry("condition", { name: "Deep Hex", description: "You have Disadvantage on ability checks." });
		return { hexed, jinxed: await createEntry("condition", { name: "Jinxed", description: "You have the Deep Hex condition." }) };
	};

	it("count as having it: deleting keeps it working until the last one loses it", async () => {
		const { hexed, jinxed } = await pair();
		await openCharacter("Drake", [jinxed]);
		expect(disadvantages()).toEqual(["Jinxed"]);
		expect((await getEntryUsers(hexed)).map((u) => u.name)).toEqual(["Drake"]);
		await deleteEntry("condition", hexed);
		await settled();
		expect(await listed()).not.toContain("Deep Hex");
		expect(disadvantages()).toEqual(["Jinxed"]);

		await useCharacterStore.getState().updateConditions([]);
		await removeUnusedDeleted();
		expect(await readEntry("condition", hexed)).toBeNull();
		expect(await readEntry("condition", jinxed)).not.toBeNull();
	});

	it("are in a character's file too", async () => {
		const { hexed, jinxed } = await pair();
		const id = await openCharacter("Drake", [jinxed, POISONED.id]);
		expect((await loadCharacterBundle(id)).customEntries?.map((e) => e.id).sort()).toEqual([hexed, jinxed].sort());
	});
});

describe("editing a condition a character has", () => {
	it("ends concentration when it now leaves them Incapacitated, for a closed character and the open one", async () => {
		const id = await createEntry("condition", { name: "Hexed", description: null });
		const concentrating = JSON.stringify({ concentration: { spellId: "bless", name: "Bless" }, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 });
		for (const name of ["Mira", "Drake"]) {
			await openCharacter(name, [id]);
			mockDb.prepare("UPDATE characterState SET combat = ? WHERE characterId = ?").run(concentrating, `c-${name}`);
		}
		await useCharacterStore.getState().loadCharacter("c-Drake");
		expect(useCharacterStore.getState().activeState?.combat.concentration).not.toBeNull();
		await editEntry("condition", id, { name: "Hexed", description: "You have the Incapacitated condition." });
		expect((await charDb.getCharacterState("c-Mira")).combat.concentration).toBeNull();
		expect(useCharacterStore.getState().activeState?.combat.concentration).toBeNull();
	});

	it("lowers current HP with the maximum, and leaves it alone when the maximum didn't change", async () => {
		const id = await createEntry("condition", { name: "Blessed", description: "Your Hit Point maximum and current Hit Points increase by 5." });
		const characterId = await openCharacter("Drake", [id]);
		const max = useCharacterStore.getState().computedMaxHp;
		useCharacterStore.getState().clearActiveCharacter();
		mockDb.prepare("UPDATE characterState SET currentHp = ? WHERE characterId = ?").run(max, characterId);
		await editEntry("condition", id, { name: "Blessed", description: "Your Hit Point maximum and current Hit Points increase by 2." });
		expect((await charDb.getCharacterState(characterId)).currentHp).toBe(max - 3);

		// Above the maximum for another reason, such as rules still downloading: a new name doesn't touch it.
		mockDb.prepare("UPDATE characterState SET currentHp = 50 WHERE characterId = ?").run(characterId);
		await editEntry("condition", id, { name: "Blessed again", description: "Your Hit Point maximum and current Hit Points increase by 2." });
		expect((await charDb.getCharacterState(characterId)).currentHp).toBe(50);
	});
});

describe("a character's file", () => {
	/**
	 * Exports a character and imports the file again.
	 *
	 * @param id - The character.
	 * @param meanwhile - Changes this device in between, as if the file went to another one.
	 * @returns The new character's id, and what the import would have asked about.
	 */
	const roundTrip = async (id: string, meanwhile: () => unknown = () => {}) => {
		mockDb.prepare("INSERT OR IGNORE INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, progression) VALUES ('fig', 'srd2024', 'Fighter', 10, '', '[]', '[]')").run();
		mockDb.prepare("INSERT OR IGNORE INTO characterClasses (id, characterId, classId, level) VALUES (?, ?, 'fig', 1)").run(`k-${id}`, id);
		const text = JSON.stringify(buildExportFile([await loadCharacterBundle(id)], 1));
		useCharacterStore.getState().clearActiveCharacter();
		await meanwhile();
		const [{ bundle, original }] = readDragonLedger(text).characters;
		const asked = findUnmatched([bundle], await loadCatalog()).map((u) => u.id);
		const [saved] = await saveImports([{ bundle, origin: { source: "dragonLedger", fileName: null, original } }]);
		return { newId: saved.id, asked };
	};

	/** Takes every trace of custom entries and characters off this device. */
	const otherDevice = () => {
		// Every table with a character's rows first: they point at the character.
		const tables = mockDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'character_%'").pluck().all() as string[];
		for (const table of [...tables.filter((t) => t !== "characters"), "characters", "customEntries"]) mockDb.exec(`DELETE FROM ${table}`);
		mockDb.exec("DELETE FROM contentConditions WHERE sourceId = 'homebrew'; DELETE FROM contentSources WHERE id = 'homebrew'");
	};

	it("brings its custom conditions to another device", async () => {
		const id = await createEntry("condition", { name: "Hexed", description: "You have Disadvantage on ability checks." });
		const { newId, asked } = await roundTrip(await openCharacter("Drake", [id]), otherDevice);
		expect(asked).toEqual([]);
		expect(await listed()).toContain("Hexed");
		expect(record(id)).toMatchObject({ kind: "condition", deletedAt: null });
		await useCharacterStore.getState().loadCharacter(newId);
		expect(disadvantages()).toEqual(["Hexed"]);
	});

	it("keeps a deleted one deleted, here and on another device", async () => {
		const id = await createEntry("condition", { name: "Hexed", description: null });
		const characterId = await openCharacter("Drake", [id]);
		await deleteEntry("condition", id);
		const here = await roundTrip(characterId);
		expect(here.asked).toEqual([]);
		expect(await listed()).not.toContain("Hexed");
		const there = await roundTrip(here.newId, otherDevice);
		expect(await listed()).not.toContain("Hexed");
		expect((await loadConditionRows())[id].deletedAt).toBe(1000);
		expect((await charDb.getCharacterState(there.newId)).conditions).toEqual([{ conditionContentId: id }]);
	});

	it("doesn't replace this device's text", async () => {
		const id = await createEntry("condition", { name: "Hexed", description: "Old." });
		await roundTrip(await openCharacter("Drake", [id]), () => editEntry("condition", id, { description: "New." }));
		expect((await readEntry("condition", id))?.description).toBe("New.");
	});

	it("leaves out broken definitions and columns the app doesn't know", async () => {
		const id = await createEntry("condition", { name: "Hexed", description: null });
		const characterId = await openCharacter("Drake", [id]);
		mockDb.prepare("INSERT INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, progression) VALUES ('fig', 'srd2024', 'Fighter', 10, '', '[]', '[]')").run();
		mockDb.prepare("INSERT INTO characterClasses (id, characterId, classId, level) VALUES ('k', ?, 'fig', 1)").run(characterId);
		const bundle = await loadCharacterBundle(characterId);
		const good = bundle.customEntries![0];
		const customEntries = [{ ...good, fields: { ...good.fields, "id) VALUES (1); --": "x" } }, { ...good, id: "srd-2024_poisoned" }, { ...good, id: "homebrew_2", fields: { name: " " } }, { ...good, id: "homebrew_3", kind: "curse" }, "x"];
		const read = readDragonLedger(JSON.stringify(buildExportFile([{ ...bundle, customEntries } as never], 1))).characters[0].bundle;
		expect(read.customEntries).toEqual([good]);
	});
});

it("checks only hidden entries when it tidies up, not every one ever deleted", async () => {
	const gone = await createEntry("condition", { name: "Hexed", description: null });
	await deleteEntry("condition", gone);
	const prepare = jest.spyOn(mockDb, "prepare");
	await removeUnusedDeleted();
	expect(prepare).toHaveBeenCalledTimes(1);
});
