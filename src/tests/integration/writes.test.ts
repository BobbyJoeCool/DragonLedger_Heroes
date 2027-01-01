/**
 * Runs the builder's and Level up's real writes against a real in-memory
 * SQLite database (better-sqlite3 behind expo-sqlite's method shapes), to check
 * that every write inside a transaction uses the transaction's writer (one that
 * doesn't would wait behind its own transaction and time out here), that writes
 * outside one survive its rollback, and that Discard can't delete a finished character.
 */

import Database from "better-sqlite3";
import * as charDb from "../../db/characterDb";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";
import { inTransaction } from "../../db/transaction";
import { createDraft, defaultPackages, finishDraft, levelUpScores, loadDraft, saveDraft, type BuilderContent } from "../../data/builder";
import { NO_GEAR } from "../../data/gear";
import { applyLevelUp, latestUndoableLevelUp, undoLevelUp } from "../../data/levelUp";
import { abilityModifier } from "../../engine/abilities";
import { applyUndo, undoPatch, type UndoPatch } from "../../engine/undo";
import { initialWizardState, type WizardState } from "../../screens/wizard/WizardState";
import type { ContentBackground, ContentClass, ContentFeature, ContentRace } from "../../types/content";
import { useCharacterStore } from "../../store/characterStore";
import { saveNumber } from "../../components/character/numberByHand";
import { latestUndoable, undoChange } from "../../components/character/stateHistory";
import { useContentStore } from "../../store/contentStore";

let mockDb: Database.Database;
let mockNextId = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `id-${++mockNextId}` }));
jest.mock("../../db/schema", () => {
	const db = {
		runAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).run(...params),
		getFirstAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).get(...params) ?? null,
		getAllAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).all(...params),
		// The same steps as expo-sqlite's, so other work can run between the writes.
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

const FIGHTER = { id: "fig", sourceId: "srd", name: "Fighter", hitDie: 10, casterType: "NONE", progression: "[]" } as unknown as ContentClass;
const CONTENT = {
	classes: [FIGHTER],
	subclasses: [],
	races: [{ id: "dwarf", name: "Dwarf" } as ContentRace],
	backgrounds: [{ id: "soldier", name: "Soldier", skillProficiencies: "[]", featureIds: "[]", equipment: "" } as unknown as ContentBackground],
	feats: [],
	features: {},
	spells: [],
	items: [],
	totals: { classes: 1, races: 1, backgrounds: 1 },
} as BuilderContent;

/** A level 2 Fighter ready to create: 15 STR + 2, 13 CON + 1. */
const DRAFT: WizardState = {
	...initialWizardState(),
	classes: [{ classId: "fig", level: 2, subclassId: null }],
	raceId: "dwarf",
	backgroundId: "soldier",
	assigned: { STR: 0, DEX: 1, CON: 2, INT: 3, WIS: 4, CHA: 5 },
	bonus: { STR: 2, CON: 1 },
	name: "Drake",
};

beforeEach(() => {
	mockDb = new Database(":memory:");
	// Content rows live in the CONTENT object here, so references to them aren't checked.
	mockDb.pragma("foreign_keys = OFF");
	mockDb.exec(CREATE_TABLES_SQL);
});

afterEach(() => mockDb.close());

it("creates a character from a draft, levels it up and undoes it", async () => {
	const id = await createDraft(DRAFT);
	expect((await loadDraft(id)).name).toBe("Drake");
	await finishDraft(id, DRAFT, CONTENT);
	expect(await charDb.getCharacter(id)).toMatchObject({ name: "Drake", isDraft: false, raceId: "dwarf" });
	// 10 + 2, then 6 + 2.
	expect((await charDb.getCharacterState(id)).currentHp).toBe(20);

	await applyLevelUp(id, { classId: "fig", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] }, CONTENT);
	expect((await charDb.getCharacterClasses(id))[0].level).toBe(3);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(28);

	const entry = await latestUndoableLevelUp(id);
	expect(await undoLevelUp(id, entry!, CONTENT)).toBe(true);
	expect((await charDb.getCharacterClasses(id))[0].level).toBe(2);
	expect(await charDb.getCharacterHpRolls(id)).toHaveLength(2);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(20);
	expect(await charDb.getRollHistory(id)).toEqual([]);
});

/**
 * A level 2 Fighter with a Wizard class to multiclass into.
 *
 * @returns The character's id.
 */
async function fighter(): Promise<string> {
	const id = await createDraft(DRAFT);
	await finishDraft(id, DRAFT, CONTENT);
	return id;
}

it("raises two scores at level 20, with the hit points Constitution brings, and undoes it", async () => {
	const champion = { id: "fig_primal-champion", sourceId: "srd", name: "Primal Champion", featureType: "CLASS", description: "Your Strength and Constitution scores increase by 4, to a maximum of 25." } as ContentFeature;
	const cls = { ...FIGHTER, progression: JSON.stringify([{ level: 20, featureId: champion.id }]) };
	const content = { ...CONTENT, classes: [cls], features: { [champion.id]: champion } };
	// The sheet reads the class and its features from the database.
	mockDb.prepare("INSERT INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, casterType, progression) VALUES (?, ?, ?, ?, '', '[]', ?, ?)").run(cls.id, "srd", cls.name, 10, "NONE", cls.progression);
	mockDb.prepare("INSERT INTO contentFeatures (id, sourceId, name, featureType, mechanicalEffects, description) VALUES (?, ?, ?, ?, ?, ?)").run(champion.id, "srd", champion.name, "CLASS", "[]", champion.description);
	const draft: WizardState = { ...DRAFT, classes: [{ classId: "fig", level: 19, subclassId: null }] };
	const id = await createDraft(draft);
	await finishDraft(id, draft, content);
	/**
	 * Opens the character.
	 *
	 * @returns Strength, Constitution, maximum HP and current HP on the sheet.
	 */
	const sheet = async () => {
		await useCharacterStore.getState().loadCharacter(id);
		const { effectiveScores, computedMaxHp, activeState } = useCharacterStore.getState();
		return [effectiveScores!.STR, effectiveScores!.CON, computedMaxHp, activeState!.currentHp];
	};
	// 10 + 2, then 18 levels of 6 + 2.
	expect(await sheet()).toEqual([17, 14, 156, 156]);

	const base = (await charDb.getCharacter(id)).baseAbilityScores;
	const after = levelUpScores(base, {}, NO_GEAR, { raceId: "dwarf", subraceId: null, backgroundId: "soldier" }, await charDb.getCharacterFeatures(id), await charDb.getCharacterClasses(id), "fig", [], content);
	await applyLevelUp(id, { classId: "fig", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: abilityModifier(after.CON), choices: [] }, content);
	// Constitution 18 is +4 for all 20 levels: 14, then 19 of 10. Full hit points stay full.
	expect(await sheet()).toEqual([21, 18, 204, 204]);

	expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, content)).toBe(true);
	expect(await sheet()).toEqual([17, 14, 156, 156]);
	useCharacterStore.getState().clearActiveCharacter();
});

describe("numbers set by hand", () => {
	/**
	 * The open character's state, scores and maximum HP, after checking the saved state is the same.
	 *
	 * @param id - The character.
	 * @returns The state, scores and maximum.
	 */
	const open = async (id: string) => {
		const { activeState, effectiveScores, computedMaxHp } = useCharacterStore.getState();
		expect(await charDb.getCharacterState(id)).toEqual(activeState);
		return { state: activeState!, scores: effectiveScores!, max: computedMaxHp };
	};
	/** Undoes the latest change in Roll history. */
	const undo = async () => {
		const { entry, patch } = (await latestUndoable())!;
		await undoChange(entry, patch);
	};

	afterEach(() => useCharacterStore.getState().clearActiveCharacter());

	it("moves maximum HP with Constitution, keeps current HP within it, and puts both back on undo", async () => {
		const id = await fighter();
		await useCharacterStore.getState().loadCharacter(id);
		const con = { key: "score:CON", name: "Constitution score", value: 14 };
		await saveNumber(con, 8);
		// 10 − 1, then 6 − 1.
		let now = await open(id);
		expect([now.scores.CON, now.max, now.state.currentHp]).toEqual([8, 14, 14]);
		// It's still there after opening the character again.
		await useCharacterStore.getState().loadCharacter(id);
		expect(await open(id)).toEqual(now);
		await undo();
		now = await open(id);
		expect([now.scores.CON, now.max, now.state.currentHp]).toEqual([14, 20, 20]);
		expect(now.state.numberOverrides).toEqual({});
		expect(await charDb.getRollHistory(id)).toEqual([]);
	});

	it("keeps spell slots set by hand through a level-up, and goes back to what the classes give", async () => {
		const draft: WizardState = { ...DRAFT, classes: [{ classId: "wiz", level: 2, subclassId: null }] };
		mockDb.prepare("INSERT INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, casterType, progression) VALUES ('wiz', 'srd', 'Wizard', 6, '', '[]', 'FULL', '[]')").run();
		const id = await createDraft(draft);
		await finishDraft(id, draft, WITH_WIZARD);
		await useCharacterStore.getState().loadCharacter(id);
		await useCharacterStore.getState().updateSpellSlots({ "1": { current: 2, max: 3 } });
		const first = { key: "slots:1", name: "1st Level slots", value: 3 };
		await saveNumber(first, 6);
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 5, max: 6, own: 3 } });

		await applyLevelUp(id, { classId: "wiz", ...LEVEL }, WITH_WIZARD);
		await useCharacterStore.getState().loadCharacter(id);
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 5, max: 6 }, "2": { current: 2, max: 2 } });

		// Undoing the older change gives what level 3 has, not what level 2 had.
		await undo();
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 3, max: 4 }, "2": { current: 2, max: 2 } });
		// The level-up's own record doesn't bring the cleared number back.
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, WITH_WIZARD);
		await useCharacterStore.getState().loadCharacter(id);
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 2, max: 3 } });

		await saveNumber(first, 0);
		await saveNumber({ ...first, worked: 3 }, null);
		expect((await open(id)).state).toMatchObject({ numberOverrides: {}, spellSlots: { "1": { max: 3 } } });
	});

	it("saves a number and its Roll history entry together, or neither", async () => {
		const id = await fighter();
		await useCharacterStore.getState().loadCharacter(id);
		const before = await open(id);
		mockDb.exec("CREATE TRIGGER full BEFORE INSERT ON rollHistory BEGIN SELECT RAISE(ABORT, 'disk full'); END");
		// better-sqlite3's own errors aren't always seen as errors by toThrow, so this passes the message on.
		await expect(saveNumber({ key: "armorClass", name: "Armor Class", value: 12 }, 18).catch((e: Error) => Promise.reject(new Error(e.message)))).rejects.toThrow("disk full");
		// Neither the sheet nor the database has the new number.
		expect(await open(id)).toEqual(before);
		mockDb.exec("DROP TRIGGER full");
		await saveNumber({ key: "armorClass", name: "Armor Class", value: 12 }, 18);
		expect((await open(id)).state.numberOverrides).toEqual({ armorClass: 18 });
		expect(await charDb.getRollHistory(id)).toHaveLength(1);
	});

	it("goes back to a character's own slots when the number set by hand is cleared", async () => {
		const id = await fighter();
		await useCharacterStore.getState().loadCharacter(id);
		// A Fighter's classes give none, so these came with the character (a sample or an import).
		await useCharacterStore.getState().updateSpellSlots({ "1": { current: 1, max: 4 } });
		const first = { key: "slots:1", name: "1st Level slots", value: 4 };
		await saveNumber(first, 1);
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 0, max: 1, over: 2, own: 4 } });
		await saveNumber({ ...first, worked: 4 }, null);
		expect((await open(id)).state.spellSlots).toEqual({ "1": { current: 1, max: 4 } });
	});

	it("keeps a number set after a level-up when that level-up is undone", async () => {
		const id = await fighter();
		await applyLevelUp(id, { classId: "fig", ...LEVEL }, CONTENT);
		await useCharacterStore.getState().loadCharacter(id);
		await saveNumber({ key: "hitDice:d10", name: "Hit dice", value: 3 }, 5);
		await useCharacterStore.getState().saveState({ ...useCharacterStore.getState().activeState!, hitDiceUsed: { d10: 4 } });
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
		expect(await charDb.getCharacterState(id)).toMatchObject({ numberOverrides: { "hitDice:d10": 5 }, hitDiceUsed: { d10: 4 } });
	});
});

/** A level-up taking the fixed value, with +2 CON. */
const LEVEL = { hp: { method: "average" as const, rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] };
/** The content with a Wizard. */
const WITH_WIZARD = { ...CONTENT, classes: [FIGHTER, { ...FIGHTER, id: "wiz", name: "Wizard", hitDie: 6, casterType: "FULL" } as ContentClass] };

/**
 * Changes current HP and logs it with its undo patch, as the HP buttons do.
 *
 * @param id - The character.
 * @param currentHp - The new HP.
 * @param computed - The computed maximum at the time.
 * @returns Resolves when saved.
 */
async function changeHp(id: string, currentHp: number, computed = 28): Promise<void> {
	const before = await charDb.getCharacterState(id);
	const after = { ...before, currentHp };
	await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: `HP ${currentHp}`, components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: undoPatch(before, after), maxHp: { computed, byHand: after.maxHpOverride } } });
	await charDb.saveCharacterState(id, after);
}

/**
 * The HP each logged change would put back.
 *
 * @param id - The character.
 * @returns The HP, newest change first.
 */
async function savedHp(id: string): Promise<(number | undefined)[]> {
	return (await charDb.getRollHistory(id)).map((e) => (e.context as { undoPatch: UndoPatch }).undoPatch.currentHp);
}

it("remembers the spell lists picked in the builder and in Level up, class by class", async () => {
	// "gone" was removed from the draft after its list was switched.
	const draft: WizardState = { ...DRAFT, spellLists: { fig: "wiz", gone: "bard" } };
	const id = await createDraft(draft);
	expect((await loadDraft(id)).spellLists).toEqual({ fig: "wiz", gone: "bard" });
	await finishDraft(id, draft, CONTENT);
	expect(await charDb.getCharacterSettings(id)).toEqual({ spellLists: { fig: "wiz" } });

	const plan = { classId: "fig", hp: { method: "average" as const, rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] };
	await applyLevelUp(id, plan, CONTENT);
	expect((await charDb.getCharacterSettings(id)).spellLists).toEqual({ fig: "wiz" });
	await applyLevelUp(id, { ...plan, spellLists: { fig: "all" } }, CONTENT);
	expect((await charDb.getCharacterSettings(id)).spellLists).toEqual({ fig: "all" });
});

it("undoes a level-up, then damage taken after it, back to the HP from before both", async () => {
	const id = await fighter();
	await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), currentHp: 10 });
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	await changeHp(id, 13);

	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	const state = await charDb.getCharacterState(id);
	expect(state.currentHp).toBe(5);
	const [damage] = await charDb.getRollHistory(id);
	expect(applyUndo(state, (damage.context as { undoPatch: UndoPatch }).undoPatch, 20).currentHp).toBe(10);
});

it("keeps HP saved under a maximum set by hand, even when that maximum was lowered since", async () => {
	const id = await fighter();
	await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), currentHp: 20, maxHpOverride: 20 });
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	await changeHp(id, 5);
	await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), maxHpOverride: 10 });
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect(await savedHp(id)).toEqual([20]);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(5);
});

it("keeps HP healed after dropping to 0 when the level-up is undone", async () => {
	const id = await fighter();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	await changeHp(id, 0);
	await changeHp(id, 12);
	await changeHp(id, 9);
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect(await savedHp(id)).toEqual([12, 0, 20]);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(9);
});

it("takes off healing that only the level-up's maximum allowed, after a drop to 0", async () => {
	const id = await fighter();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	for (const hp of [0, 28, 18]) await changeHp(id, hp);
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(10);
	expect(await savedHp(id)).toEqual([20, 0, 20]);
});

it("goes by the maximum set by hand when the healing happened, not the one now", async () => {
	/**
	 * Undoes a level-up after a drop to 0, a heal to 28 and 10 damage.
	 *
	 * @param healing - The maximum set by hand during the heal, or null.
	 * @param now - The one set by hand afterwards, or null.
	 * @returns HP after the undo.
	 */
	const undone = async (healing: number | null, now: number | null) => {
		const id = await fighter();
		/**
		 * Sets the maximum by hand, which Roll history doesn't log.
		 *
		 * @param maxHpOverride - The maximum, or null to clear it.
		 */
		const setMax = async (maxHpOverride: number | null) => charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), maxHpOverride });
		await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
		await changeHp(id, 0);
		await setMax(healing);
		await changeHp(id, 28);
		await setMax(now);
		await changeHp(id, 18);
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
		return (await charDb.getCharacterState(id)).currentHp;
	};
	expect(await undone(28, null)).toBe(18);
	expect(await undone(null, 30)).toBe(10);
});

it("goes by the maximum when the healing happened, also when a feature that raised it is gone", async () => {
	const id = await fighter();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	// A feature gave 4 more: 24 without the level-up, 32 with it.
	for (const hp of [0, 24, 18]) await changeHp(id, hp, 32);
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect((await charDb.getCharacterState(id)).currentHp).toBe(18);
});

it("orders changes saved in the same millisecond by when they were saved", async () => {
	const id = await fighter();
	const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
	try {
		await changeHp(id, 15);
		await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
		await changeHp(id, 13);
		expect((await charDb.getRollHistory(id)).map((e) => e.rollType)).toEqual(["hp", "levelUp", "hp"]);
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	} finally {
		now.mockRestore();
	}
	// The older damage was saved before the level-up, so its 20 HP stays.
	expect(await savedHp(id)).toEqual([15, 20]);
});

it("trims the older of two entries from the same millisecond when history is full", async () => {
	const id = await fighter();
	const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
	try {
		// The two oldest share a time, and 999 newer ones leave room for only one of them.
		await changeHp(id, 15);
		await changeHp(id, 14);
		now.mockReturnValue(2_000_000);
		for (let i = 0; i < 999; i++) await changeHp(id, i % 2 ? 13 : 12);
	} finally {
		now.mockRestore();
	}
	const kept = await charDb.getRollHistory(id, 2000);
	expect(kept).toHaveLength(1000);
	expect(kept[kept.length - 1].label).toBe("HP 14");
});

it("gives a character the equipment and gold of a background picked late", async () => {
	/**
	 * A background's starting equipment line, as the SRD writes it.
	 *
	 * @param item - The item in package A.
	 * @param gp - The gold in package A.
	 * @returns The line, with 50 GP as package B.
	 */
	const equipment = (item: string, gp: number) => `*Choose A or B:* (A) ${item}, ${gp} GP; or (B) 50 GP`;
	const content = {
		...CONTENT,
		backgrounds: [
			{ ...CONTENT.backgrounds[0], equipment: equipment("Spear", 14) },
			{ ...CONTENT.backgrounds[0], id: "criminal", name: "Criminal", equipment: equipment("Crowbar", 16) },
		],
	};
	const picked = { ...DRAFT, ...defaultPackages(DRAFT, content) };
	const changed = { ...picked, backgroundId: "criminal", backgroundEquipment: null };
	const id = await createDraft(picked);
	await finishDraft(id, { ...changed, ...defaultPackages(changed, content) }, content);
	const state = await charDb.getCharacterState(id);
	expect(state.money.gp).toBe(16);
	expect(state.inventory.map((i) => i.customName)).toEqual(["Crowbar"]);
});

it("undoing a new class takes its slots and spent hit dice with it", async () => {
	const id = await fighter();
	await applyLevelUp(id, { ...LEVEL, classId: "wiz" }, WITH_WIZARD);
	const state = await charDb.getCharacterState(id);
	expect(state.spellSlots).toEqual({ "1": { current: 2, max: 2 } });
	await charDb.saveCharacterState(id, { ...state, hitDiceUsed: { d6: 1, d10: 1 } });
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, WITH_WIZARD);
	expect(await charDb.getCharacterState(id)).toMatchObject({ spellSlots: {}, hitDiceUsed: { d10: 1 } });
});

it("doesn't let the level-up before an undone one be undone", async () => {
	const id = await fighter();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT)).toBe(true);
	expect((await charDb.getCharacterClasses(id))[0].level).toBe(3);
	expect(await latestUndoableLevelUp(id)).toBeNull();
	// A new level-up can be undone as usual.
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	expect(await latestUndoableLevelUp(id)).not.toBeNull();
});

it("keeps a draft saved while another transaction is open, even when that one rolls back", async () => {
	const id = await createDraft(DRAFT);
	/** Ends the wait, so the other transaction fails; set by the promise below. */
	let fail: () => void = () => undefined;
	const blocked = new Promise<void>((resolve) => (fail = resolve));
	const failing = inTransaction(async (tx) => {
		await tx.runAsync(`UPDATE characters SET name = ? WHERE id = ?`, ["From the import", id]);
		await blocked;
		throw new Error("import failed");
	});
	const saved = saveDraft(id, { ...DRAFT, name: "Drake the Bold" });
	fail();
	await expect(failing).rejects.toThrow("import failed");
	await saved;
	expect((await charDb.getCharacter(id)).name).toBe("Drake the Bold");
	expect((await loadDraft(id)).name).toBe("Drake the Bold");
});

it("discards a draft but leaves a character that was just created", async () => {
	const draft = await createDraft(DRAFT);
	await charDb.deleteCharacter(draft, { onlyDraft: true });
	expect(await charDb.getAllCharacters()).toEqual([]);

	const id = await createDraft(DRAFT);
	await finishDraft(id, DRAFT, CONTENT);
	await charDb.deleteCharacter(id, { onlyDraft: true });
	expect((await charDb.getAllCharacters()).map((c) => c.id)).toEqual([id]);
	await charDb.deleteCharacter(id);
	expect(await charDb.getAllCharacters()).toEqual([]);
});

describe("hit points from a species trait", () => {
	const TOUGH = { id: "dwarf_dwarven-toughness", name: "Dwarven Toughness", description: "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level." } as ContentFeature;
	const DWARF = { ...CONTENT, races: [{ id: "dwarf", name: "Dwarf", featureIds: `["${TOUGH.id}"]` } as ContentRace], features: { [TOUGH.id]: TOUGH } };

	/** Puts the trait in the content tables too, where the sheet reads it. */
	function insertTrait(): void {
		mockDb.prepare("INSERT INTO contentFeatures (id, sourceId, name, featureType, description) VALUES (?, 'srd', ?, 'RACE_TRAIT', ?)").run(TOUGH.id, TOUGH.name, TOUGH.description);
		mockDb.prepare("INSERT INTO contentRaces (id, sourceId, name, size, speed, featureIds, progression) VALUES ('dwarf', 'srd', 'Dwarf', 'Medium', 30, ?, '[]')").run(`["${TOUGH.id}"]`);
	}

	it("counts on creating, leveling up and undoing, the same as on the sheet", async () => {
		insertTrait();
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, DWARF);
		// 10 + 2, 6 + 2, and 1 a level.
		expect((await charDb.getCharacterState(id)).currentHp).toBe(22);
		await useCharacterStore.getState().loadCharacter(id);
		expect(useCharacterStore.getState().computedMaxHp).toBe(22);

		await applyLevelUp(id, { ...LEVEL, classId: "fig" }, DWARF);
		expect((await charDb.getCharacterState(id)).currentHp).toBe(31);
		expect(useCharacterStore.getState().computedMaxHp).toBe(31);

		expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, DWARF)).toBe(true);
		expect((await charDb.getCharacterState(id)).currentHp).toBe(22);
		expect(useCharacterStore.getState().computedMaxHp).toBe(22);
	});

	it("shows up on an open sheet once the rules are downloaded", async () => {
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, CONTENT);
		await useCharacterStore.getState().loadCharacter(id);
		expect(useCharacterStore.getState().computedMaxHp).toBe(20);
		insertTrait();
		useContentStore.getState().bump();
		await new Promise((done) => setTimeout(done, 0));
		expect(useCharacterStore.getState().computedMaxHp).toBe(22);
	});

	it("lowers current HP when the feat that raised the maximum is removed", async () => {
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, CONTENT);
		const store = useCharacterStore.getState();
		await store.loadCharacter(id);
		const tough = await store.addFeature({ characterId: id, grantSource: "feat", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, name: "Tough", description: "Your Hit Point maximum increases by an amount equal to twice your character level." });
		expect(useCharacterStore.getState().computedMaxHp).toBe(24);
		await store.updateHp(24);
		await store.removeFeature(tough);
		expect((await charDb.getCharacterState(id)).currentHp).toBe(20);
	});

	it("counts a condition from when it's added until it's removed, also after the character is opened again", async () => {
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, CONTENT);
		const store = useCharacterStore.getState();
		await store.loadCharacter(id);
		/** @returns The names of what gives the character advantage or disadvantage. */
		const sources = () => useCharacterStore.getState().resolvedEffects!.advantages.map((a) => a.source?.name);
		expect(sources()).toEqual([]);
		await store.saveState({ ...useCharacterStore.getState().activeState!, conditions: [{ conditionContentId: "srd-2024_poisoned" }] });
		expect(sources()).toEqual(["Poisoned", "Poisoned"]);
		await store.loadCharacter(id);
		expect(sources()).toEqual(["Poisoned", "Poisoned"]);
		await store.saveSettings({ featureOverrides: { "condition:srd-2024_poisoned": { switchedOff: true } } });
		expect(sources()).toEqual([]);
		await store.saveSettings({ featureOverrides: {} });
		await store.saveState({ ...useCharacterStore.getState().activeState!, conditions: [] });
		expect(sources()).toEqual([]);
	});

	it("lowers the maximum and current HP when an effect is switched off, and gives the maximum back", async () => {
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, CONTENT);
		const store = useCharacterStore.getState();
		await store.loadCharacter(id);
		const tough = await store.addFeature({ characterId: id, grantSource: "feat", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, name: "Tough", description: "Your Hit Point maximum increases by an amount equal to twice your character level." });
		await store.updateHp(24);
		await store.saveSettings({ featureOverrides: { [`saved:${tough}`]: { effectsOff: ["flat:maxHp:"] } } });
		expect(useCharacterStore.getState().computedMaxHp).toBe(20);
		expect((await charDb.getCharacterState(id)).currentHp).toBe(20);
		// Still off after the character is opened again.
		await store.loadCharacter(id);
		expect(useCharacterStore.getState().computedMaxHp).toBe(20);
		await store.saveSettings({ featureOverrides: {} });
		expect(useCharacterStore.getState().computedMaxHp).toBe(24);
	});

	it("saves only the label and amount of a roll's parts", async () => {
		const id = await createDraft(DRAFT);
		await charDb.addRollHistoryEntry({ characterId: id, rollType: "initiative", label: "Initiative", components: [], grandTotal: 5, advantageState: null, rawD20Rolls: null, modifiers: [{ label: "Alert", amount: 2, source: { kind: "feature", key: "a", name: "Alert" } } as never], context: null });
		expect((await charDb.getRollHistory(id, 1))[0].modifiers).toEqual([{ label: "Alert", amount: 2 }]);
	});

	it("changes what a roll's history row says, and nothing else of it", async () => {
		const id = await createDraft(DRAFT);
		const roll = { characterId: id, rollType: "savingThrow", label: "Wisdom saving throw", components: [{ label: "d20", formula: "1d20", rolls: [4], subtotal: 4 }], grandTotal: 5, advantageState: null, rawD20Rolls: [4], modifiers: [{ label: "Wisdom modifier", amount: 1 }], context: { reasons: [] } };
		const other = await charDb.addRollHistoryEntry(roll);
		const row = await charDb.addRollHistoryEntry(roll);
		const change = { components: [{ label: "d20", formula: "2d20", rolls: [4, 17], subtotal: 17 }], grandTotal: 18, advantageState: "advantage" as const, rawD20Rolls: [4, 17], context: { reasons: ["Mantle"] } };
		await charDb.updateRollHistoryRoll(row, change);
		const history = await charDb.getRollHistory(id, 5);
		expect(history.find((e) => e.id === row)).toMatchObject({ ...change, label: roll.label, modifiers: roll.modifiers });
		expect(history.find((e) => e.id === other)).toMatchObject({ grandTotal: 5, rawD20Rolls: [4] });
	});

	it("keeps damage that was still being saved when the feat was removed, and follows edited text", async () => {
		const id = await createDraft(DRAFT);
		await finishDraft(id, DRAFT, CONTENT);
		const store = useCharacterStore.getState();
		await store.loadCharacter(id);
		const row = { characterId: id, sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, description: "Your Hit Point maximum increases by an amount equal to twice your character level." };
		const tough = await store.addFeature({ ...row, grantSource: "feat", name: "Tough" });
		await store.updateHp(24);
		await Promise.all([store.updateHp(5), store.removeFeature(tough)]);
		expect((await charDb.getCharacterState(id)).currentHp).toBe(5);

		const mine = await store.addFeature({ ...row, grantSource: "manual", name: "Mine" });
		await store.updateHp(24);
		await store.saveSettings({ featureOverrides: { [`custom:${mine}`]: { text: "Nothing now." } } });
		expect(useCharacterStore.getState()).toMatchObject({ computedMaxHp: 20, activeState: { currentHp: 20 } });
		expect((await charDb.getCharacterState(id)).currentHp).toBe(20);
	});
});

describe("items that change numbers", () => {
	/** Puts an Amulet of Health and a Cloak of Protection in the content tables. */
	function insertItems(): void {
		const add = mockDb.prepare("INSERT INTO contentItems (id, sourceId, name, type, cost, requiresAttunement, description) VALUES (?, 'srd', ?, 'wondrous-item', '0', 1, ?)");
		add.run("amulet", "Amulet of Health", "Your Constitution is 19 while you wear this amulet. It has no effect on you if your Constitution is 19 or higher without it.");
		add.run("cloak", "Cloak of Protection", "You gain a +1 bonus to Armor Class and saving throws while you wear this cloak.");
	}

	/**
	 * A level 2 Fighter with both items in the pack, open on the sheet.
	 *
	 * @returns The character's id.
	 */
	async function withItems(): Promise<string> {
		insertItems();
		const id = await fighter();
		await useCharacterStore.getState().loadCharacter(id);
		await useCharacterStore.getState().updateInventory(["amulet", "cloak"].map((item) => ({ id: item, itemContentId: item, quantity: 1, equipped: false, attuned: false })));
		return id;
	}

	/**
	 * Wears and attunes to an item, or takes it off.
	 *
	 * @param itemId - The entry.
	 * @param on - Whether it's in use.
	 */
	async function use(itemId: string, on: boolean): Promise<void> {
		const { activeState, updateInventory } = useCharacterStore.getState();
		await updateInventory(activeState!.inventory.map((e) => (e.id === itemId ? { ...e, equipped: on, attuned: on } : e)));
	}

	/**
	 * What the sheet and the database have.
	 *
	 * @param id - The character.
	 * @returns Constitution, maximum HP and saved current HP.
	 */
	const numbers = async (id: string) => {
		const { effectiveScores, computedMaxHp } = useCharacterStore.getState();
		return [effectiveScores!.CON, computedMaxHp, (await charDb.getCharacterState(id)).currentHp];
	};

	it("counts a new item once it's worn and attuned, and caps current HP when it comes off", async () => {
		const id = await withItems();
		expect(await numbers(id)).toEqual([14, 20, 20]);
		// Constitution 19 is +4 for both levels.
		await use("amulet", true);
		expect(await numbers(id)).toEqual([19, 24, 20]);
		await useCharacterStore.getState().updateHp(24);
		await use("cloak", true);
		expect(useCharacterStore.getState().resolvedEffects!.ac.bonuses).toBe(1);
		// The same after opening the character again.
		await useCharacterStore.getState().loadCharacter(id);
		expect(await numbers(id)).toEqual([19, 24, 24]);
		await use("amulet", false);
		expect(await numbers(id)).toEqual([14, 20, 20]);
	});

	it("keeps an item's effect switched off, with the maximum it gave", async () => {
		const id = await withItems();
		await use("amulet", true);
		await useCharacterStore.getState().updateHp(24);
		await useCharacterStore.getState().saveSettings({ featureOverrides: { "item:amulet": { switchedOff: true } } });
		expect(await numbers(id)).toEqual([14, 20, 20]);
	});

	it("adds a level with the hit points of the worn item's Constitution", async () => {
		const id = await withItems();
		await use("amulet", true);
		await useCharacterStore.getState().updateHp(24);
		// Fixed 6, and 4 for Constitution 19.
		await applyLevelUp(id, { classId: "fig", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 4, conAfter: 4, choices: [] }, CONTENT);
		expect(await numbers(id)).toEqual([19, 34, 34]);
		expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT)).toBe(true);
		expect(await numbers(id)).toEqual([19, 24, 24]);
	});
});
