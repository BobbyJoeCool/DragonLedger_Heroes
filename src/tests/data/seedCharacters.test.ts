/**
 * Checks the sample character definitions in `src/data/seedCharacters.ts`
 * refer to 2024 SRD content keys, which is what the app imports. Old 2014
 * keys ("srd_elf") failed their foreign keys and left new installs empty.
 * Also checks seeding marks the samples complete, so Home opens their sheet.
 */

import { SEEDS, seedCharactersIfEmpty } from "../../data/seedCharacters";
import * as charDb from "../../db/characterDb";

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => []),
	createCharacter: jest.fn(async (input: { name: string }) => ({ id: `id-${input.name}` })),
	upsertCharacterClass: jest.fn(async () => {}),
	saveCharacterState: jest.fn(async () => {}),
	updateCharacterIdentity: jest.fn(async () => {}),
}));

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
		await seedCharactersIfEmpty();
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledTimes(SEEDS.length);
		for (const seed of SEEDS) {
			expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith(`id-${seed.name}`, { isDraft: false });
		}
	});

	it("adds nothing when characters already exist", async () => {
		(charDb.getAllCharacters as jest.Mock).mockResolvedValueOnce([{ id: "x" }]);
		(charDb.createCharacter as jest.Mock).mockClear();
		await seedCharactersIfEmpty();
		expect(charDb.createCharacter).not.toHaveBeenCalled();
	});
});
