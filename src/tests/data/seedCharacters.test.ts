/**
 * Checks the sample character definitions in `src/data/seedCharacters.ts`
 * refer to 2024 SRD content keys, which is what the app imports. Old 2014
 * keys ("srd_elf") failed their foreign keys and left new installs empty.
 * Also checks seeding marks the samples complete (so Home opens their sheet),
 * gives them HP rolls (max HP comes from those), and seeds only Elara in
 * release builds so the free-tier limit leaves room for the player.
 */

import { SEEDS, sampleHpRolls, samplesFor, seedCharactersIfEmpty } from "../../data/seedCharacters";
import { maxHp } from "../../engine/hp";
import * as charDb from "../../db/characterDb";

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => []),
	createCharacter: jest.fn(async (input: { name: string }) => ({ id: `id-${input.name}` })),
	upsertCharacterClass: jest.fn(async () => {}),
	saveCharacterState: jest.fn(async () => {}),
	updateCharacterIdentity: jest.fn(async () => {}),
	addHpRoll: jest.fn(async () => "roll"),
}));

let mockNextId = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `new-${++mockNextId}` }));

const KEY = /^srd-2024_[a-z0-9-]+$/;

describe("sample characters", () => {
	it("use 2024 SRD keys for every race, background, class, spell and item", () => {
		const ids = SEEDS.flatMap((seed) => [
			seed.raceId,
			seed.backgroundId,
			...seed.classes.map((c) => c.classId),
			...seed.knownSpells.flatMap((s) => [s.contentId, s.sourceClassId]),
			...seed.inventory.map((i) => i.itemContentId),
		]).filter((id): id is string => typeof id === "string");
		expect(ids.length).toBeGreaterThan(20);
		expect(ids.filter((id) => !KEY.test(id))).toEqual([]);
	});

	it("only use species from the 2024 SRD", () => {
		const species = [
			"dragonborn", "dwarf", "elf", "gnome", "goliath", "halfling", "human", "orc", "tiefling",
		].map((s) => `srd-2024_${s}`);
		for (const seed of SEEDS) expect(species).toContain(seed.raceId);
	});
});

describe("seedCharactersIfEmpty", () => {
	it("marks every sample complete so Home opens its sheet, not the wizard", async () => {
		expect(await seedCharactersIfEmpty()).toBe(true);
		// Jest runs as a development build, so every sample is seeded.
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledTimes(SEEDS.length);
		for (const seed of SEEDS) {
			expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith(`id-${seed.name}`, { isDraft: false });
		}
	});

	it("tells the samples' ids before the first one is saved", async () => {
		const create = charDb.createCharacter as jest.Mock;
		create.mockClear();
		const onIds = jest.fn(() => expect(create).not.toHaveBeenCalled());
		await seedCharactersIfEmpty(onIds);
		expect(onIds).toHaveBeenCalledTimes(1);
		expect(onIds).toHaveBeenCalledWith(create.mock.calls.map((call) => call[2]));
		expect(new Set(create.mock.calls.map((call) => call[2])).size).toBe(SEEDS.length);
	});

	it("adds nothing when characters already exist", async () => {
		(charDb.getAllCharacters as jest.Mock).mockResolvedValueOnce([{ id: "x" }]);
		(charDb.createCharacter as jest.Mock).mockClear();
		expect(await seedCharactersIfEmpty()).toBe(false);
		expect(charDb.createCharacter).not.toHaveBeenCalled();
	});
});

describe("samplesFor", () => {
	it("seeds every sample in development and only Elara in release builds", () => {
		expect(samplesFor(true)).toHaveLength(SEEDS.length);
		expect(samplesFor(false).map((s) => s.name)).toEqual(["Elara Brightleaf"]);
	});
});

describe("sampleHpRolls", () => {
	/** No feature bonuses: samples are seeded without features. */
	const noBonuses = { flatBonuses: { maxHp: 0 } } as never;

	it("gives the hit die maximum at level 1 and the average after, plus CON", () => {
		const elara = SEEDS.find((s) => s.name === "Elara Brightleaf")!;
		const rolls = sampleHpRolls(elara);
		expect(rolls.map((r) => [r.characterLevel, r.method, r.rollValue, r.conModifierSnapshot])).toEqual([
			[1, "max", 6, 1],
			[2, "average", 4, 1],
		]);
		expect(maxHp(rolls as never, rolls[0].conModifierSnapshot, noBonuses)).toBe(12);
	});

	it("matches each sample's level and numbers multiclass levels in order", () => {
		for (const seed of SEEDS) {
			const total = seed.classes.reduce((sum, c) => sum + c.level, 0);
			const rolls = sampleHpRolls(seed);
			expect(rolls.map((r) => r.characterLevel)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
			expect(maxHp(rolls as never, rolls[0].conModifierSnapshot, noBonuses)).toBeGreaterThan(total);
		}
		const borin = SEEDS.find((s) => s.name === "Borin Stonehammer")!;
		expect(maxHp(sampleHpRolls(borin) as never, sampleHpRolls(borin)[0].conModifierSnapshot, noBonuses)).toBe(76);
	});

	it("rejects a class with no known hit die", () => {
		expect(() => sampleHpRolls({ ...SEEDS[0], classes: [{ classId: "srd-2024_bard", level: 1 }] })).toThrow(
			"No hit die",
		);
	});
});
