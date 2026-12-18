/**
 * Unit tests for ability score math in `src/engine/abilities.ts`:
 * modifiers, proficiency bonus by level, and passive scores.
 */

import {
	abilityModifier,
	passiveScore,
	proficiencyBonus,
} from "../../engine/abilities";

describe("abilityModifier", () => {
	it.each([
		[1, -5],
		[8, -1],
		[9, -1],
		[10, 0],
		[11, 0],
		[12, 1],
		[20, 5],
		[30, 10],
	])("score %i gives %i", (score, expected) => {
		expect(abilityModifier(score)).toBe(expected);
	});
});

describe("proficiencyBonus", () => {
	it.each([
		[1, 2],
		[4, 2],
		[5, 3],
		[8, 3],
		[9, 4],
		[13, 5],
		[17, 6],
		[20, 6],
	])("level %i gives +%i", (level, expected) => {
		expect(proficiencyBonus(level)).toBe(expected);
	});
});

describe("passiveScore", () => {
	it("is 10 plus the check bonus", () => {
		expect(passiveScore(0)).toBe(10);
		expect(passiveScore(5)).toBe(15);
		expect(passiveScore(-1)).toBe(9);
	});
});
