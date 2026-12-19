/**
 * Checks the sample character definitions in `src/data/seedCharacters.ts`
 * refer to 2024 SRD content keys, which is what the app imports. Old 2014
 * keys ("srd_elf") failed their foreign keys and left new installs empty.
 */

import { SEEDS } from "../../data/seedCharacters";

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
