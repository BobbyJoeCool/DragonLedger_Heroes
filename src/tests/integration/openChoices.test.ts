/**
 * Choices left for later, run against a real in-memory SQLite database: leaving
 * them in the builder and in Level up, making them in whole or in part, the
 * hit points and choices a late subclass brings, undoing one alone or with its
 * level, and turning one down.
 */

import Database from "better-sqlite3";
import * as charDb from "../../db/characterDb";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";
import { createDraft, finishDraft, type BuilderContent } from "../../data/builder";
import { applyLevelUp, latestUndoableLevelUp, undoLevelUp } from "../../data/levelUp";
import { latestUndoableChoice, makeOpenChoice, openChoiceLimits, takeBackChoice, turnDownChoice, undoOpenChoice } from "../../data/openChoices";
import type { ChoiceSlot } from "../../engine/builder";
import { readOpenChoices } from "../../engine/openChoices";
import { skillBreakdown } from "../../engine/skills";
import { initialWizardState, type ChoiceValue, type WizardState } from "../../screens/wizard/WizardState";
import { levelUpGainsSince } from "../../engine/levelUp";
import { useCharacterStore } from "../../store/characterStore";
import type { ContentBackground, ContentFeature, ContentRace } from "../../types/content";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

let mockDb: Database.Database;
let mockNextId = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `id-${++mockNextId}` }));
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

const TOUGH = { id: "champion_tough", sourceId: "srd", name: "Hardy", featureType: "CLASS", description: "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level." } as ContentFeature;
/** The shared fixtures with a species, a background, a Fighter subclass at 3 and a Champion with hit points. */
const CONTENT: BuilderContent = {
	...CHOICE_CONTENT,
	races: [{ id: "dwarf", name: "Dwarf" } as ContentRace],
	backgrounds: [{ id: "soldier", name: "Soldier", skillProficiencies: "[]", featureIds: "[]", equipment: "" } as unknown as ContentBackground],
	classes: CHOICE_CONTENT.classes.map((c) => (c.id === "fig" ? { ...c, progression: JSON.stringify([{ level: 1, featureId: "fig_style" }, { level: 3, featureId: "fig_subclass" }, { level: 4, featureId: "fig_asi" }]) } : c)),
	subclasses: CHOICE_CONTENT.subclasses.map((s) => (s.id === "champion" ? { ...s, progression: JSON.stringify([{ level: 3, featureId: TOUGH.id }, { level: 7, featureId: "champion_style" }]) } : s)),
	features: { ...CHOICE_CONTENT.features, [TOUGH.id]: TOUGH, fig_subclass: { ...CHOICE_CONTENT.features.wiz_subclass, id: "fig_subclass", name: "Fighter Subclass" } },
};

/** 15 STR + 2, 13 CON + 1 (a +2 modifier). */
const BASE: WizardState = {
	...initialWizardState(),
	raceId: "dwarf",
	backgroundId: "soldier",
	assigned: { STR: 0, DEX: 1, CON: 2, INT: 3, WIS: 4, CHA: 5 },
	bonus: { STR: 2, CON: 1 },
	name: "Drake",
};

beforeEach(() => {
	mockDb = new Database(":memory:");
	mockDb.pragma("foreign_keys = OFF");
	mockDb.exec(CREATE_TABLES_SQL);
	// The sheet's hit points read classes, subclasses and features from the content tables.
	for (const c of CONTENT.classes) mockDb.prepare("INSERT INTO contentClasses (id, sourceId, name, hitDie, primaryAbility, savingThrowProficiencies, casterType, progression) VALUES (?, 'srd', ?, 8, '', '[]', ?, ?)").run(c.id, c.name, c.casterType, c.progression);
	for (const s of CONTENT.subclasses) mockDb.prepare("INSERT INTO contentSubclasses (id, sourceId, classId, name, progression) VALUES (?, 'srd', ?, ?, ?)").run(s.id, s.classId, s.name, s.progression);
	mockDb.prepare("INSERT INTO contentFeatures (id, sourceId, name, featureType, description) VALUES (?, 'srd', ?, 'CLASS', ?)").run(TOUGH.id, TOUGH.name, TOUGH.description);
});

afterEach(() => {
	useCharacterStore.getState().clearActiveCharacter();
	mockDb.close();
});

/**
 * Creates a character with every class choice left for later, and opens it.
 *
 * @param classId - The class.
 * @param level - Its level.
 * @returns The character's id.
 */
async function make(classId: string, level: number): Promise<string> {
	const draft = { ...BASE, classes: [{ classId, level, subclassId: null }] };
	const id = await createDraft(draft);
	await finishDraft(id, draft, CONTENT);
	await useCharacterStore.getState().loadCharacter(id);
	return id;
}

/**
 * Levels a class up with the fixed value (5, +2 CON).
 *
 * @param id - The character.
 * @param classId - The class.
 * @param choices - What was picked.
 * @param open - What was left for later.
 */
async function levelUp(id: string, classId: string, choices: { slot: ChoiceSlot; value: ChoiceValue }[] = [], open: ChoiceSlot[] = []): Promise<void> {
	await applyLevelUp(id, { classId, hp: { method: "average", rollValue: 5, die: 8 }, conBefore: 2, conAfter: 2, choices, open }, CONTENT);
}

/**
 * Passes a database error on as one of this file's own errors. better-sqlite3
 * makes its errors from the class of the first test file that loaded it, and
 * in a later file in the same Jest worker toThrow doesn't see those as errors.
 *
 * @param e - The error.
 * @returns A rejected promise with the same message.
 */
const ownError = (e: Error): Promise<never> => Promise.reject(new Error(e.message));

/**
 * The saved open choices.
 *
 * @param id - The character.
 * @returns "key×count@character level", with " (down)" when turned down.
 */
async function openList(id: string): Promise<string[]> {
	return readOpenChoices((await charDb.getCharacterSettings(id)).openChoices).map((c) => `${c.slot.key}×${c.slot.count}@${c.characterLevel}${c.turnedDown ? " (down)" : ""}`);
}

/**
 * Current HP, saved, and the maximum on the sheet.
 *
 * @param id - The character.
 * @returns Both.
 */
async function hp(id: string): Promise<[number, number]> {
	return [(await charDb.getCharacterState(id)).currentHp, useCharacterStore.getState().computedMaxHp];
}

const ASI: ChoiceSlot = { key: "fig:asi:4", kind: "asi", classId: "fig", level: 4, count: 1, featureId: "fig_asi" };

it("keeps what the builder left, and makes a late subclass with its hit points and the choices from levels since", async () => {
	const id = await make("fig", 7);
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:subclass:3×1@3", "fig:asi:4×1@4"]);
	const before = await hp(id);
	// Champion's hit points: 1 at Fighter 3, and 1 for each of the four levels since.
	expect(await makeOpenChoice(id, "fig:subclass:3", { subclassId: "champion" }, CONTENT)).toBe(true);
	expect((await charDb.getCharacterClasses(id))[0].subclassId).toBe("champion");
	expect(await hp(id)).toEqual([before[0] + 5, before[1] + 5]);
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:asi:4×1@4", expect.stringMatching(/^fig:fightingStyle:7.*×1@7$/)]);

	const made = (await latestUndoableChoice(id))!;
	expect(made.label).toContain("Champion");
	expect(await undoOpenChoice(id, made)).toBe(true);
	expect((await charDb.getCharacterClasses(id))[0].subclassId).toBeNull();
	expect(await hp(id)).toEqual(before);
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:subclass:3×1@3", "fig:asi:4×1@4"]);
	expect(await charDb.getRollHistory(id)).toEqual([]);
});

it("raises hit points for a late Constitution increase, and not at 0 HP", async () => {
	const id = await make("fig", 4);
	const [current, max] = await hp(id);
	await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
	expect(await hp(id)).toEqual([current + 4, max + 4]);
	await undoOpenChoice(id, (await latestUndoableChoice(id))!);
	expect(await hp(id)).toEqual([current, max]);

	await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), currentHp: 0 });
	await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
	expect(await hp(id)).toEqual([0, max + 4]);
	await undoOpenChoice(id, (await latestUndoableChoice(id))!);
	expect(await hp(id)).toEqual([0, max]);
});

it("saves part of a list, leaves the rest open, and undoes the parts one by one", async () => {
	const id = await make("wiz", 1);
	const start = await openList(id);
	expect(start).toContain("wiz:spellbook:1×6@1");
	await makeOpenChoice(id, "wiz:spellbook:1", { ids: ["Alarm", "Sleep"] }, CONTENT);
	expect(await openList(id)).toContain("wiz:spellbook:1×4@1");
	await makeOpenChoice(id, "wiz:spellbook:1", { ids: ["Shield"] }, CONTENT);
	expect(await openList(id)).toContain("wiz:spellbook:1×3@1");
	/** @returns The spells the character has. */
	const spells = async () => (await charDb.getCharacterState(id)).knownSpells.map((k) => k.contentId);
	expect(await spells()).toEqual(["Alarm", "Sleep", "Shield"]);

	const [second, first] = await charDb.getRollHistory(id);
	// Only the newest can go.
	expect(await undoOpenChoice(id, first)).toBe(false);
	expect(await undoOpenChoice(id, second)).toBe(true);
	expect(await spells()).toEqual(["Alarm", "Sleep"]);
	expect(await openList(id)).toContain("wiz:spellbook:1×4@1");
	expect(await undoOpenChoice(id, first)).toBe(true);
	expect(await spells()).toEqual([]);
	expect(await openList(id)).toEqual(start);
});

it("takes choices made later for a level back with that level", async () => {
	const id = await make("fig", 3);
	const before = await hp(id);
	await levelUp(id, "fig", [], [ASI]);
	expect(await openList(id)).toContain("fig:asi:4×1@4");
	await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
	expect(await hp(id)).toEqual([before[0] + 7 + 4, before[1] + 7 + 4]);
	expect(await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT)).toBe(true);
	expect(await hp(id)).toEqual(before);
	expect((await charDb.getCharacterFeatures(id)).map((f) => f.name)).not.toContain("Ability Score Improvement");
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:subclass:3×1@3"]);
	expect(await charDb.getRollHistory(id)).toEqual([]);
});

it("keeps a choice made since for an earlier level, less what the undone level added to it", async () => {
	const id = await make("fig", 6);
	const before = await hp(id);
	await levelUp(id, "fig");
	await makeOpenChoice(id, "fig:subclass:3", { subclassId: "champion" }, CONTENT);
	expect(await hp(id)).toEqual([before[0] + 7 + 5, before[1] + 7 + 5]);
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect((await charDb.getCharacterClasses(id))[0]).toMatchObject({ level: 6, subclassId: "champion" });
	expect(await hp(id)).toEqual([before[0] + 4, before[1] + 4]);
	// The Fighter 7 style the subclass brought went with the level.
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:asi:4×1@4"]);
	// The choice can still be undone alone.
	expect(await undoOpenChoice(id, (await latestUndoableChoice(id))!)).toBe(true);
	expect(await hp(id)).toEqual(before);
	expect((await charDb.getCharacterClasses(id))[0].subclassId).toBeNull();
});

it("keeps damage taken after a late choice when the choice is undone, and corrects the logged HP", async () => {
	const id = await make("fig", 4);
	const [current, max] = await hp(id);
	await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
	const state = await charDb.getCharacterState(id);
	await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: "Took 10 damage", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: { currentHp: state.currentHp }, maxHp: { computed: max + 4, byHand: null } } });
	await charDb.saveCharacterState(id, { ...state, currentHp: state.currentHp - 10 });
	await undoOpenChoice(id, (await latestUndoableChoice(id))!);
	expect(await hp(id)).toEqual([current - 10, max]);
	expect((await charDb.getRollHistory(id))[0].context).toEqual({ undoPatch: { currentHp: current }, maxHp: { computed: max, byHand: null } });
});

it("can't be undone after a long rest or a level-up", async () => {
	const id = await make("fig", 4);
	await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT);
	expect(await latestUndoableChoice(id)).not.toBeNull();
	await levelUp(id, "fig");
	expect(await latestUndoableChoice(id)).toBeNull();
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect(await latestUndoableChoice(id)).not.toBeNull();
	await charDb.addRollHistoryEntry({ characterId: id, rollType: "rest", label: "Long rest", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { restType: "long" } });
	expect(await latestUndoableChoice(id)).toBeNull();
});

it("turns a choice down and brings it back; only an open one can be made", async () => {
	const id = await make("fig", 1);
	await turnDownChoice(id, "fig:fightingStyle:1", true);
	expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1 (down)"]);
	expect(await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT)).toBe(false);
	await turnDownChoice(id, "fig:fightingStyle:1", false);
	expect(await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT)).toBe(true);
	expect(await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT)).toBe(false);
	expect((await charDb.getCharacterFeatures(id)).filter((f) => f.name === "Archery")).toHaveLength(1);
});

it("saves nothing when a write fails halfway", async () => {
	const id = await make("fig", 4);
	const before = [await hp(id), await openList(id)];
	jest.spyOn(charDb, "addRollHistoryEntry").mockRejectedValueOnce(new Error("disk full"));
	await expect(makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT)).rejects.toThrow("disk full");
	expect([await hp(id), await openList(id)]).toEqual(before);
	expect((await charDb.getCharacterFeatures(id)).map((f) => f.name)).not.toContain("Ability Score Improvement");
});

it("checks a feat against the level the choice came at, and leaves out what the character has", async () => {
	const id = await make("fig", 4);
	await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT);
	const s = useCharacterStore.getState();
	const who = { character: s.activeCharacter!, classes: s.activeClasses, state: s.activeState!, features: s.activeFeatures, hpRolls: s.activeHpRolls, scores: s.effectiveScores!, proficiencies: s.resolvedEffects!.proficiencies };
	expect(openChoiceLimits({ slot: ASI, characterLevel: 4 }, who, CONTENT).featBlocks).not.toHaveProperty("grappler");
	const early = openChoiceLimits({ slot: { ...ASI, key: "fig:asi:3", level: 3 }, characterLevel: 3 }, who, CONTENT);
	expect(early.featBlocks).toHaveProperty("grappler");
	expect(early.taken).toContain("archery");
});

it("saves class skills as coming from the class, also ones picked later", async () => {
	const draft: WizardState = { ...BASE, classes: [{ classId: "rogue", level: 1, subclassId: null }], skills: ["Stealth"] };
	const id = await createDraft(draft);
	await finishDraft(id, draft, CONTENT);
	await useCharacterStore.getState().loadCharacter(id);
	/**
	 * What the sheet says about a skill.
	 *
	 * @param key - The skill.
	 * @returns The labels of its breakdown.
	 */
	const lines = (key: string) => {
		const { effectiveScores, resolvedEffects, activeState } = useCharacterStore.getState();
		return skillBreakdown(key, effectiveScores!, 1, resolvedEffects!, activeState!.skillEntries).parts.map((p) => p.label);
	};
	expect(useCharacterStore.getState().activeState!.skillEntries).toEqual([]);
	expect(lines("stealth")).toEqual(["Dexterity modifier", "Proficiency: Rogue skills (level 1)"]);
	expect(lines("insight")).toEqual(["Wisdom modifier"]);
	await makeOpenChoice(id, "rogue:skills:1", { ids: ["Insight"] }, CONTENT);
	expect(lines("insight")).toEqual(["Wisdom modifier", "Proficiency: Rogue skills (level 1)"]);
	expect(lines("stealth")).toHaveLength(2);
});

describe("preparing spells later", () => {
	/**
	 * Prepares and unprepares spells, as the Spells pane does.
	 *
	 * @param id - The character.
	 * @param prepared - The ids that are prepared from now on.
	 */
	const prepare = async (id: string, ...prepared: string[]) => {
		const state = await charDb.getCharacterState(id);
		await charDb.saveCharacterState(id, { ...state, knownSpells: state.knownSpells.map((k) => ({ ...k, isPrepared: prepared.includes(k.contentId) })) });
		await useCharacterStore.getState().loadCharacter(id);
	};
	/**
	 * The ids of the prepared spells.
	 *
	 * @param id - The character.
	 * @returns The ids.
	 */
	const preparedOf = async (id: string) => (await charDb.getCharacterState(id)).knownSpells.filter((k) => k.isPrepared).map((k) => k.contentId);
	const BOOK = ["Alarm", "Burning Hands", "Detect Magic", "Mage Armor", "Shield", "Sleep"];

	it("stops at the prepared limit, counting spells prepared on the Spells pane", async () => {
		const id = await make("wiz", 1);
		await makeOpenChoice(id, "wiz:spellbook:1", { ids: BOOK }, CONTENT);
		await prepare(id, "Alarm", "Shield", "Sleep");
		const { activeCharacter, activeClasses, activeState, activeFeatures, activeHpRolls, effectiveScores } = useCharacterStore.getState();
		const choice = readOpenChoices((await charDb.getCharacterSettings(id)).openChoices).find((c) => c.slot.kind === "prepared")!;
		const who = { character: activeCharacter!, classes: activeClasses, state: activeState!, features: activeFeatures, hpRolls: activeHpRolls, scores: effectiveScores!, proficiencies: [] };
		// 4 at level 1, 3 of them used.
		expect(openChoiceLimits(choice, who, CONTENT).room).toBe(1);
		await makeOpenChoice(id, "wiz:prepared:1", { ids: ["Mage Armor", "Detect Magic"] }, CONTENT);
		expect(await preparedOf(id)).toEqual(["Alarm", "Mage Armor", "Shield", "Sleep"]);
		expect(await openList(id)).toContain("wiz:prepared:1×3@1");
		// Full: nothing is saved.
		expect(await makeOpenChoice(id, "wiz:prepared:1", { ids: ["Detect Magic"] }, CONTENT)).toBe(false);
		expect(await openList(id)).toContain("wiz:prepared:1×3@1");
		// A limit set by hand counts in place of the table's.
		const state = await charDb.getCharacterState(id);
		await charDb.saveCharacterState(id, { ...state, numberOverrides: { "prepared:wiz": 5 } });
		expect(await makeOpenChoice(id, "wiz:prepared:1", { ids: ["Detect Magic", "Burning Hands"] }, CONTENT)).toBe(true);
		expect(await preparedOf(id)).toHaveLength(5);
	});

	it("opens every pick again when the level that brought a prepared spell is undone, and then the other pick", async () => {
		const id = await make("wiz", 1);
		await makeOpenChoice(id, "wiz:spellbook:1", { ids: BOOK }, CONTENT);
		await levelUp(id, "wiz", [{ slot: { key: "wiz:spellbook:2", kind: "spellbook", classId: "wiz", level: 2, count: 2, featureId: null }, value: { ids: ["Magic Missile"] } }]);
		await makeOpenChoice(id, "wiz:prepared:1", { ids: ["Magic Missile"] }, CONTENT);
		await makeOpenChoice(id, "wiz:prepared:1", { ids: ["Alarm"] }, CONTENT);
		expect(await openList(id)).toContain("wiz:prepared:1×2@1");
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
		expect(await openList(id)).toContain("wiz:prepared:1×3@1");
		await undoOpenChoice(id, (await latestUndoableChoice(id))!);
		expect(await openList(id)).toContain("wiz:prepared:1×4@1");
	});
});

it("takes HP a kept choice owes to an undone level off only once", async () => {
	const id = await make("fig", 4);
	const before = await hp(id);
	await levelUp(id, "fig");
	await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
	/**
	 * Logs an HP change and saves it.
	 *
	 * @param currentHp - Current HP after it.
	 */
	const change = async (currentHp: number) => {
		await useCharacterStore.getState().loadCharacter(id);
		const state = await charDb.getCharacterState(id);
		await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: "HP", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: { currentHp: state.currentHp }, maxHp: { computed: useCharacterStore.getState().computedMaxHp, byHand: null } } });
		await charDb.saveCharacterState(id, { ...state, currentHp });
	};
	// Down to 0 uses the gain up, so the 10 HP healed after it stay.
	await change(0);
	await change(10);
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	expect(await hp(id)).toEqual([10, before[1] + 4]);
});

it("doesn't count an item put on since as part of a kept choice", async () => {
	const id = await make("fig", 6);
	const before = await hp(id);
	await levelUp(id, "fig");
	await makeOpenChoice(id, "fig:subclass:3", { subclassId: "champion" }, CONTENT);
	mockDb.prepare("INSERT INTO contentItems (id, sourceId, name, type, weight, cost, description) VALUES ('amulet', 'srd', 'Amulet of Health', 'wondrous-item', 0, '0', 'Your Constitution is 19 while you wear this amulet.')").run();
	const state = await charDb.getCharacterState(id);
	await charDb.saveCharacterState(id, { ...state, inventory: [...state.inventory, { id: "a", itemContentId: "amulet", quantity: 1, equipped: true, attuned: true }] });
	await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
	// The level's 7 and the Champion's 1 for it are gone from current HP, and nothing for the amulet's 2 more a level.
	expect(await hp(id)).toEqual([before[0] + 4, before[1] + 4 + 6 * 2]);
	const [choice] = await charDb.getRollHistory(id);
	expect((choice.context as { choice: { hpGain: number } }).choice.hpGain).toBe(4);
});

describe("taking an increase or feat back", () => {
	/**
	 * The row that holds an Ability Score Improvement.
	 *
	 * @param id - The character.
	 * @returns The row's id.
	 */
	const asiRow = async (id: string) => (await charDb.getCharacterFeatures(id)).find((f) => f.name === "Ability Score Improvement")!.id;

	/**
	 * Sets current HP and reloads the character.
	 *
	 * @param id - The character.
	 * @param currentHp - Current HP.
	 */
	const setHp = async (id: string, currentHp: number) => {
		await charDb.saveCharacterState(id, { ...(await charDb.getCharacterState(id)), currentHp });
		await useCharacterStore.getState().loadCharacter(id);
	};

	it("works long after, opens the choice again, and only caps current HP", async () => {
		const id = await make("fig", 4);
		const [, max] = await hp(id);
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		await charDb.addRollHistoryEntry({ characterId: id, rollType: "rest", label: "Long rest", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { restType: "long" } });
		expect(await latestUndoableChoice(id)).toBeNull();

		await setHp(id, 10);
		expect(await takeBackChoice(id, await asiRow(id), CONTENT)).toBe(true);
		expect(await hp(id)).toEqual([10, max]);
		expect(useCharacterStore.getState().effectiveScores?.CON).toBe(14);
		expect(await openList(id)).toContain("fig:asi:4×1@4");
		expect((await charDb.getRollHistory(id))[0].label).toBe("Took back Ability Score Improvement: +2 Constitution");

		// Picked again and taken back at full HP, it comes down to the maximum.
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		await setHp(id, max + 4);
		await takeBackChoice(id, await asiRow(id), CONTENT);
		expect(await hp(id)).toEqual([max, max]);
	});

	it("lets damage from before the pick be undone to the full HP when the pick's HP stayed", async () => {
		const id = await make("fig", 4);
		const [current] = await hp(id);
		// 20 damage, then +4 from Constitution: below the old maximum, so taking the pick back leaves current HP alone.
		const damage = await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: "Took 20 damage", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: { currentHp: current - 10 } } });
		await setHp(id, current - 20);
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		await takeBackChoice(id, await asiRow(id), CONTENT);
		expect((await hp(id))[0]).toBe(current - 16);
		expect(levelUpGainsSince(await charDb.getRollHistory(id), damage)).toEqual([4]);
		expect(await latestUndoableChoice(id)).toBeNull();
	});

	it("keeps no HP for older damage when the maximum took it away", async () => {
		const id = await make("fig", 4);
		const damage = await charDb.addRollHistoryEntry({ characterId: id, rollType: "hp", label: "HP", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null, context: { undoPatch: { currentHp: 5 } } });
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		await takeBackChoice(id, await asiRow(id), CONTENT);
		expect(levelUpGainsSince(await charDb.getRollHistory(id), damage)).toEqual([]);
	});

	it("leaves nothing of it to undo, and says so when it's already gone", async () => {
		const id = await make("fig", 4);
		const before = await hp(id);
		await makeOpenChoice(id, "fig:fightingStyle:1", { featId: "archery" }, CONTENT);
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		const row = await asiRow(id);
		await takeBackChoice(id, row, CONTENT);
		expect(await hp(id)).toEqual(before);
		expect(await takeBackChoice(id, row, CONTENT)).toBe(false);
		// The choice before it is the one Undo takes now, and it takes no hit points.
		const still = (await latestUndoableChoice(id))!;
		expect(still.label).toContain("Fighting Style");
		await undoOpenChoice(id, still);
		expect(await hp(id)).toEqual(before);
		expect(await openList(id)).toEqual(["fig:fightingStyle:1×1@1", "fig:subclass:3×1@3", "fig:asi:4×1@4"]);
	});

	it("takes its hit points out of a level-up that can still be undone", async () => {
		const id = await make("fig", 4);
		const before = await hp(id);
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		await applyLevelUp(id, { classId: "fig", hp: { method: "average", rollValue: 5, die: 8 }, conBefore: 3, conAfter: 3, choices: [], open: [] }, CONTENT);
		expect(await hp(id)).toEqual([before[0] + 12, before[1] + 12]);
		await takeBackChoice(id, await asiRow(id), CONTENT);
		expect(await hp(id)).toEqual([before[0] + 7, before[1] + 7]);
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
		expect(await hp(id)).toEqual(before);
		expect(await openList(id)).toContain("fig:asi:4×1@4");
	});

	it("takes one picked in a level-up back, and the open choice goes when that level is undone", async () => {
		const id = await make("fig", 3);
		const before = await hp(id);
		await applyLevelUp(id, { classId: "fig", hp: { method: "average", rollValue: 5, die: 8 }, conBefore: 2, conAfter: 3, choices: [{ slot: ASI, value: { scores: { CON: 2 } } }], open: [] }, CONTENT);
		expect(await hp(id)).toEqual([before[0] + 11, before[1] + 11]);
		await takeBackChoice(id, await asiRow(id), CONTENT);
		expect(await hp(id)).toEqual([before[0] + 7, before[1] + 7]);
		expect(await openList(id)).toContain("fig:asi:4×1@4");
		await undoLevelUp(id, (await latestUndoableLevelUp(id))!, CONTENT);
		expect(await hp(id)).toEqual(before);
		expect(await openList(id)).not.toContain("fig:asi:4×1@4");
	});

	it("stops when the content can't be read, instead of counting without it", async () => {
		const id = await make("fig", 3);
		await levelUp(id, "fig", [{ slot: ASI, value: { scores: { CON: 2 } } }]);
		const before = [await hp(id), await openList(id), await charDb.getRollHistory(id)];
		const entry = (await latestUndoableLevelUp(id))!;
		const row = await asiRow(id);
		mockDb.exec("ALTER TABLE contentClasses RENAME TO unreadable");
		await expect(takeBackChoice(id, row, CONTENT).catch(ownError)).rejects.toThrow("contentClasses");
		await expect(undoLevelUp(id, entry, CONTENT).catch(ownError)).rejects.toThrow("contentClasses");
		mockDb.exec("ALTER TABLE unreadable RENAME TO contentClasses");
		expect([await hp(id), await openList(id), await charDb.getRollHistory(id)]).toEqual(before);
		// Readable again, both work.
		expect(await takeBackChoice(id, row, CONTENT)).toBe(true);
		expect(await undoLevelUp(id, entry, CONTENT)).toBe(true);
	});

	it("changes nothing when a write fails", async () => {
		const id = await make("fig", 4);
		await makeOpenChoice(id, "fig:asi:4", { scores: { CON: 2 } }, CONTENT);
		const before = [await hp(id), await openList(id), await charDb.getRollHistory(id)];
		mockDb.exec("CREATE TRIGGER full BEFORE INSERT ON rollHistory BEGIN SELECT RAISE(ABORT, 'disk full'); END");
		await expect(takeBackChoice(id, await asiRow(id), CONTENT).catch(ownError)).rejects.toThrow("disk full");
		expect([await hp(id), await openList(id), await charDb.getRollHistory(id)]).toEqual(before);
		expect(await asiRow(id)).toBeTruthy();
	});
});
