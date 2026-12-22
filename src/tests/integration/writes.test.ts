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
import { createDraft, finishDraft, loadDraft, saveDraft, type BuilderContent } from "../../data/builder";
import { applyLevelUp, latestUndoableLevelUp, undoLevelUp } from "../../data/levelUp";
import { applyUndo, undoPatch, type UndoPatch } from "../../engine/undo";
import { initialWizardState, type WizardState } from "../../screens/wizard/WizardState";
import type { ContentBackground, ContentClass, ContentRace } from "../../types/content";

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

/**
 * Waits long enough that the next Roll history entry gets a later time (they're sorted by the millisecond).
 *
 * @returns Resolves after a few milliseconds.
 */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 3));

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

/** A level-up taking the fixed value, with +2 CON. */
const LEVEL = { hp: { method: "average" as const, rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] };
/** The content with a Wizard. */
const WITH_WIZARD = { ...CONTENT, classes: [FIGHTER, { ...FIGHTER, id: "wiz", name: "Wizard", hitDie: 6, casterType: "FULL" } as ContentClass] };

it("undoes a level-up, then damage taken after it, back to the HP from before both", async () => {
	const id = await fighter();
	await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), currentHp: 10 });
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	const leveled = await charDb.getCharacterState(id);
	const hurt = { ...leveled, currentHp: leveled.currentHp - 5 };
	await tick();
	await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: "5 damage", components: [], grandTotal: 5, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: undoPatch(leveled, hurt) } });
	await charDb.saveCharacterState(id, hurt);

	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	const state = await charDb.getCharacterState(id);
	expect(state.currentHp).toBe(5);
	const [damage] = await charDb.getRollHistory(id);
	expect(applyUndo(state, (damage.context as { undoPatch: UndoPatch }).undoPatch, 20).currentHp).toBe(10);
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
	await tick();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT)).toBe(true);
	expect((await charDb.getCharacterClasses(id))[0].level).toBe(3);
	expect(await latestUndoableLevelUp(id)).toBeNull();
	// A new level-up can be undone as usual.
	await tick();
	await applyLevelUp(id, { ...LEVEL, classId: "fig" }, CONTENT);
	expect(await latestUndoableLevelUp(id)).not.toBeNull();
});

it("keeps a draft saved while another transaction is open, even when that one rolls back", async () => {
	const id = await createDraft(DRAFT);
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
