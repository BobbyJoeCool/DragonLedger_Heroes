/**
 * Tests for Level up's writes (data/levelUp): applying a level with its
 * record in Roll history, and undoing it until the next long rest.
 */

import * as charDb from "../../db/characterDb";
import { applyLevelUp, latestUndoableLevelUp, undoLevelUp } from "../../data/levelUp";
import { LEVEL_UP_ROLL_TYPE, type LevelUpRecord } from "../../engine/levelUp";
import type { BuilderContent } from "../../data/builder";
import type { CharacterClass, CharacterState, RollHistoryEntry } from "../../types/character";
import type { ContentClass, ContentFeature, ContentSpell } from "../../types/content";

/** Whether a (mock) transaction is open, so tests can check what's written inside it. */
let mockInTransaction = false;
jest.mock("../../db/schema", () => ({
	getDb: () => ({
		getAllAsync: async () => [],
		withTransactionAsync: async (fn: () => Promise<void>) => {
			mockInTransaction = true;
			try {
				await fn();
			} finally {
				mockInTransaction = false;
			}
		},
	}),
}));

jest.mock("../../store/characterStore", () => {
	const state = { activeCharacterId: "c1", loadCharacter: jest.fn(async () => {}), loadCharacterList: jest.fn(async () => {}) };
	return { ...jest.requireActual("../../store/characterStore"), useCharacterStore: { getState: () => state } };
});

jest.mock("../../db/characterDb", () => ({
	getCharacter: jest.fn(async () => ({ id: "c1", baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 14 } })),
	getCharacterFeatures: jest.fn(async () => []),
	getCharacterClasses: jest.fn(),
	getCharacterState: jest.fn(),
	getCharacterSettings: jest.fn(async () => ({ featureOverrides: {} })),
	getCharacterHpRolls: jest.fn(async () => []),
	upsertCharacterClass: jest.fn(async () => "k1"),
	removeCharacterClass: jest.fn(async () => {}),
	addHpRoll: jest.fn(async () => "hp-7"),
	deleteHpRoll: jest.fn(async () => {}),
	addCharacterFeature: jest.fn(async () => "feat-1"),
	removeCharacterFeature: jest.fn(async () => {}),
	saveCharacterState: jest.fn(async () => {}),
	saveCharacterSettings: jest.fn(async () => {}),
	addRollHistoryEntry: jest.fn(async () => "r1"),
	getRollHistory: jest.fn(async () => []),
	updateRollHistoryContext: jest.fn(async () => {}),
	deleteRollHistoryEntry: jest.fn(async () => {}),
}));

/** The transaction's writer: every write must be handed it, or it would wait behind its own transaction. */
const TX = expect.objectContaining({ runAsync: expect.any(Function) });

const PALADIN = { id: "pal", name: "Paladin", hitDie: 10, casterType: "HALF" } as ContentClass;
const WIZARD = { id: "wiz", name: "Wizard", hitDie: 6, casterType: "FULL" } as ContentClass;
const CONTENT = {
	classes: [PALADIN, WIZARD],
	subclasses: [],
	races: [],
	backgrounds: [],
	features: {},
	feats: [{ id: "grappler", name: "Grappler", featureType: "FEAT", description: "Grab.", mechanicalEffects: "[]" } as unknown as ContentFeature],
	items: [],
	spells: [{ id: "bless", name: "Bless", level: 1 } as ContentSpell, { id: "light", name: "Light", level: 0 } as ContentSpell],
} as unknown as BuilderContent;

const CLASSES: CharacterClass[] = [{ id: "k1", characterId: "c1", classId: "pal", subclassId: "devotion", level: 6, order: 0 }];

const STATE = {
	currentHp: 40,
	inventory: [],
	knownSpells: [{ contentId: "cure", isPrepared: true, source: "class", sourceClassId: "pal", usesSlot: true }],
	spellSlots: { "1": { current: 2, max: 4 }, "2": { current: 2, max: 2 } },
	numberOverrides: {},
	activeSpells: [],
} as unknown as CharacterState;

beforeEach(() => {
	jest.clearAllMocks();
	jest.mocked(charDb.getCharacterClasses).mockResolvedValue(CLASSES);
	jest.mocked(charDb.getCharacterState).mockResolvedValue(STATE);
});

describe("applyLevelUp", () => {
	it("raises the class, adds HP, choices and spells, and records it", async () => {
		const record = await applyLevelUp(
			"c1",
			{
				classId: "pal",
				hp: { method: "rolled", rollValue: 7, die: 10 },
				conBefore: 2,
				conAfter: 2,
				choices: [
					{ slot: { key: "pal:asi:8", kind: "asi", classId: "pal", level: 7, count: 1, featureId: "pal_asi" }, value: { featId: "grappler" } },
					{ slot: { key: "pal:spells:7", kind: "spells", classId: "pal", level: 7, count: 1, featureId: null }, value: { ids: ["bless", "cure"] } },
				],
			},
			CONTENT,
		);
		expect(charDb.upsertCharacterClass).toHaveBeenCalledWith("c1", "pal", 7, 0, "devotion", TX);
		expect(charDb.addHpRoll).toHaveBeenCalledWith({ characterId: "c1", classId: "pal", characterLevel: 7, method: "rolled", rollValue: 7, conModifierSnapshot: 2 }, TX);
		expect(jest.mocked(charDb.addCharacterFeature).mock.calls[0][0]).toMatchObject({ name: "Grappler", grantedAtLevel: 7 });
		const saved = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(saved.currentHp).toBe(49);
		expect(saved.knownSpells.map((k) => k.contentId)).toEqual(["cure", "bless"]);
		expect(saved.spellSlots).toEqual({ "1": { current: 2, max: 4 }, "2": { current: 3, max: 3 } });
		expect(charDb.saveCharacterSettings).toHaveBeenCalledWith("c1", { featureOverrides: {}, levelUpHp: "roll" }, TX);
		expect(record).toEqual({
			classId: "pal",
			fromLevel: 6,
			order: 0,
			subclassBefore: "devotion",
			characterLevel: 7,
			hpRollId: "hp-7",
			hpGain: 9,
			currentGain: 9,
			featureIds: ["feat-1"],
			addedSpells: [{ contentId: "bless", sourceClassId: "pal", pickedFor: null }],
			slotsBefore: STATE.spellSlots,
		});
		expect(charDb.addRollHistoryEntry).toHaveBeenCalledWith(
			expect.objectContaining({
				rollType: LEVEL_UP_ROLL_TYPE,
				label: "Level up: Paladin 7 (level 7)",
				grandTotal: 9,
				components: [{ label: "Hit points", formula: "1d10", rolls: [7], subtotal: 7 }],
				context: { levelUp: record },
			}),
			TX,
		);
	});

	it("adds a new class at level 1 last, with the fixed value", async () => {
		const record = await applyLevelUp("c1", { classId: "wiz", hp: { method: "average", rollValue: 4, die: 6 }, conBefore: -3, conAfter: -3, choices: [] }, CONTENT);
		expect(charDb.upsertCharacterClass).toHaveBeenCalledWith("c1", "wiz", 1, 1, null, TX);
		expect(record.hpGain).toBe(1);
		expect(jest.mocked(charDb.addRollHistoryEntry).mock.calls[0][0].components).toEqual([]);
		expect(charDb.saveCharacterSettings).toHaveBeenCalledWith("c1", expect.objectContaining({ levelUpHp: "fixed" }), TX);
	});
});

describe("applyLevelUp hit points and history", () => {
	/** Six earlier levels: 10, then 6 a level. */
	const sixLevels = [10, 6, 6, 6, 6, 6].map((rollValue, i) => ({ id: `h${i}`, characterId: "c1", classId: "pal", characterLevel: i + 1, method: "average", rollValue, conModifierSnapshot: 1 }));

	it("adds a hit point for every earlier level when the level's ASI raises Constitution", async () => {
		jest.mocked(charDb.getCharacterHpRolls).mockResolvedValue(sixLevels as never);
		const record = await applyLevelUp("c1", { classId: "pal", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 1, conAfter: 2, choices: [] }, CONTENT);
		// 6 + 2 for the new level, plus 1 for each of the 6 earlier ones.
		expect(record.hpGain).toBe(14);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].currentHp).toBe(54);
	});

	it("raises only maximum HP for a character at 0 HP", async () => {
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...STATE, currentHp: 0 });
		const record = await applyLevelUp("c1", { classId: "pal", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] }, CONTENT);
		expect(record.hpGain).toBe(8);
		expect(record.currentGain).toBe(0);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].currentHp).toBe(0);
	});

	it("leaves current HP alone when the maximum is set by hand", async () => {
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...STATE, currentHp: 25, maxHpOverride: 25 });
		const record = await applyLevelUp("c1", { classId: "pal", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] }, CONTENT);
		expect(record).toMatchObject({ hpGain: 8, currentGain: 0 });
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].currentHp).toBe(25);
	});

	it("writes the Roll history record in the same transaction, so a failed insert saves nothing", async () => {
		const inside: boolean[] = [];
		jest.mocked(charDb.addRollHistoryEntry).mockImplementationOnce(async () => {
			inside.push(mockInTransaction);
			throw new Error("disk full");
		});
		await expect(applyLevelUp("c1", { classId: "pal", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [] }, CONTENT)).rejects.toThrow("disk full");
		expect(inside).toEqual([true]);
	});
});

describe("undoLevelUp", () => {
	const record: LevelUpRecord = {
		classId: "pal",
		fromLevel: 6,
		order: 0,
		subclassBefore: "devotion",
		characterLevel: 7,
		hpRollId: "hp-7",
		hpGain: 9,
		featureIds: ["feat-1"],
		addedSpells: [{ contentId: "bless", sourceClassId: "pal" }],
	};
	const entry = { id: "r1", rollType: LEVEL_UP_ROLL_TYPE, context: { levelUp: record } } as unknown as RollHistoryEntry;
	const leveled: CharacterClass[] = [{ ...CLASSES[0], level: 7 }];
	/** Seven levels: 10, then 6 a level and the level-up's 7; with +2 CON, 52 HP before it and 61 after. */
	const rolls = [10, 6, 6, 6, 6, 6, 7].map((rollValue, i) => ({ id: `hp-${i + 1}`, rollValue }));

	beforeEach(() => jest.mocked(charDb.getCharacterHpRolls).mockResolvedValue(rolls as never));

	it("doesn't leave HP healed since above the maximum it goes back to", async () => {
		// Leveled up at 0 HP (no current HP gained), then healed to the new maximum.
		const atZero = { ...entry, context: { levelUp: { ...record, currentGain: 0 } } } as unknown as RollHistoryEntry;
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(leveled);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([atZero]);
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...STATE, currentHp: 61 });
		expect(await undoLevelUp("c1", atZero, CONTENT)).toBe(true);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].currentHp).toBe(52);
	});

	it("puts the class, HP, features, spells and slots back and removes the entry", async () => {
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(leveled);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([entry]);
		jest.mocked(charDb.getCharacterState).mockResolvedValue({
			...STATE,
			currentHp: 45,
			knownSpells: [...STATE.knownSpells, { contentId: "bless", isPrepared: true, source: "class", sourceClassId: "pal", usesSlot: true }],
			spellSlots: { "1": { current: 4, max: 4 }, "2": { current: 3, max: 3 } },
		});
		expect(await latestUndoableLevelUp("c1")).toBe(entry);
		expect(await undoLevelUp("c1", entry, CONTENT)).toBe(true);
		expect(charDb.upsertCharacterClass).toHaveBeenCalledWith("c1", "pal", 6, 0, "devotion", TX);
		expect(charDb.deleteHpRoll).toHaveBeenCalledWith("hp-7", TX);
		expect(charDb.removeCharacterFeature).toHaveBeenCalledWith("feat-1", TX);
		const saved = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(saved.currentHp).toBe(36);
		expect(saved.knownSpells.map((k) => k.contentId)).toEqual(["cure"]);
		expect(saved.spellSlots).toEqual({ "1": { current: 4, max: 4 }, "2": { current: 2, max: 2 } });
		expect(charDb.deleteRollHistoryEntry).toHaveBeenCalledWith("r1", TX);
	});

	it("removes a class that was new", async () => {
		const fresh = { ...entry, context: { levelUp: { ...record, classId: "wiz", fromLevel: 0, order: 1 } } } as unknown as RollHistoryEntry;
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue([CLASSES[0], { ...CLASSES[0], id: "k2", classId: "wiz", level: 1, order: 1, subclassId: null }]);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([fresh]);
		expect(await undoLevelUp("c1", fresh, CONTENT)).toBe(true);
		expect(charDb.removeCharacterClass).toHaveBeenCalledWith("c1", "wiz", TX);
		expect(charDb.upsertCharacterClass).not.toHaveBeenCalled();
	});

	it("refuses after a long rest and changes nothing", async () => {
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(leveled);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([{ id: "rest", rollType: "rest", context: { restType: "long" } } as unknown as RollHistoryEntry, entry]);
		expect(await undoLevelUp("c1", entry, CONTENT)).toBe(false);
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
		expect(charDb.deleteRollHistoryEntry).not.toHaveBeenCalled();
	});
});

describe("a Wizard's spellbook", () => {
	/**
	 * A known Wizard spell.
	 *
	 * @param contentId - The spell.
	 * @param isPrepared - Whether it's prepared.
	 * @returns The entry.
	 */
	const known = (contentId: string, isPrepared: boolean) => ({ contentId, isPrepared, source: "class" as const, sourceClassId: "wiz", usesSlot: true });
	/**
	 * The character's Wizard row.
	 *
	 * @param level - Its level.
	 * @returns The rows.
	 */
	const wizard = (level: number): CharacterClass[] => [{ id: "k1", characterId: "c1", classId: "wiz", subclassId: null, level, order: 0 }];

	it("adds spells unprepared, prepares the ones picked, and puts both back on undo", async () => {
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(wizard(1));
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...STATE, knownSpells: [known("shield", true), known("alarm", false)] });
		const slot = { classId: "wiz", level: 2, count: 1, featureId: null };
		const record = await applyLevelUp(
			"c1",
			{
				classId: "wiz",
				hp: { method: "average", rollValue: 4, die: 6 },
				conBefore: 2,
				conAfter: 2,
				choices: [
					{ slot: { ...slot, key: "wiz:spellbook:2", kind: "spellbook" }, value: { ids: ["bless"] } },
					{ slot: { ...slot, key: "wiz:prepared:2", kind: "prepared" }, value: { ids: ["alarm"] } },
				],
			},
			CONTENT,
		);
		const after = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(after.knownSpells).toEqual([known("shield", true), known("alarm", true), known("bless", false)]);
		expect(record.addedSpells).toEqual([{ contentId: "bless", sourceClassId: "wiz", pickedFor: null }]);
		expect(record.preparedSpells).toEqual([{ contentId: "alarm", sourceClassId: "wiz" }]);

		const entry = { id: "r1", rollType: LEVEL_UP_ROLL_TYPE, context: { levelUp: record } } as unknown as RollHistoryEntry;
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(wizard(2));
		jest.mocked(charDb.getCharacterState).mockResolvedValue(after);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([entry]);
		expect(await undoLevelUp("c1", entry, CONTENT)).toBe(true);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[1][1].knownSpells).toEqual([known("shield", true), known("alarm", false)]);
	});
});

describe("a skill set by hand to not proficient", () => {
	const arcana = { id: "arcana", kind: "skill" as const, baseKey: "arcana", name: null, ability: "INT" as const, proficiency: "none" as const, description: null };

	/**
	 * Levels Paladin 6 to 7 with Arcana picked.
	 *
	 * @returns The level-up's entry and the state it saved.
	 */
	const level = async () => {
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue(CLASSES);
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...STATE, skillEntries: [arcana] });
		const slot = { key: "pal:skills:7:f", kind: "skills" as const, classId: "pal", level: 7, count: 1, featureId: "f" };
		const record = await applyLevelUp("c1", { classId: "pal", hp: { method: "average", rollValue: 6, die: 10 }, conBefore: 2, conAfter: 2, choices: [{ slot, value: { ids: ["Arcana"] } }] }, CONTENT);
		const entry = { id: "r1", rollType: LEVEL_UP_ROLL_TYPE, context: { levelUp: record } } as unknown as RollHistoryEntry;
		jest.mocked(charDb.getCharacterClasses).mockResolvedValue([{ ...CLASSES[0], level: 7 }]);
		jest.mocked(charDb.getRollHistory).mockResolvedValue([entry]);
		return { entry, after: jest.mocked(charDb.saveCharacterState).mock.calls[0][1] };
	};

	it("counts once a level-up grants it, and goes back on undo", async () => {
		const { entry, after } = await level();
		expect(after.skillEntries).toEqual([{ ...arcana, proficiency: null }]);
		jest.mocked(charDb.getCharacterState).mockResolvedValue(after);
		expect(await undoLevelUp("c1", entry, CONTENT)).toBe(true);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[1][1].skillEntries).toEqual([arcana]);
	});

	it("keeps a proficiency set by hand after the level-up when it's undone", async () => {
		const { entry, after } = await level();
		jest.mocked(charDb.getCharacterState).mockResolvedValue({ ...after, skillEntries: [{ ...arcana, proficiency: "expertise" }] });
		await undoLevelUp("c1", entry, CONTENT);
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[1][1].skillEntries).toEqual([{ ...arcana, proficiency: "expertise" }]);
	});
});
