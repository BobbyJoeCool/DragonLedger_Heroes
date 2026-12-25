/**
 * Unit tests for ability score math in `src/engine/abilities.ts`:
 * modifiers, proficiency bonus by level, and passive scores.
 */

import {
	abilityModifier,
	passiveScore,
	proficiencyBonus,
	withoutScoreIncreases,
	withScoreIncreases,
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

describe("increases with a maximum", () => {
	const scores = { STR: 20, DEX: 14, CON: 23, INT: 8, WIS: 10, CHA: 27 };
	const increases = (["STR", "CON", "CHA"] as const).map((ability) => ({ ability, amount: 4, max: 25 }));

	it("stop at the maximum, and leave a score already past it alone", () => {
		expect(withScoreIncreases(scores, increases)).toEqual({ ...scores, STR: 24, CON: 25 });
	});

	it("come off scores that have them already, so adding them gives the same scores", () => {
		const final = { ...scores, STR: 24, CON: 25 };
		const base = withoutScoreIncreases(final, final, increases);
		expect(base).toEqual({ ...final, STR: 20, CON: 21 });
		expect(withScoreIncreases(base, increases)).toEqual(final);
	});

	it.each([12, 15, 17, 22])("come off a score of %i in the right order when two raise it", (STR) => {
		const two = [{ ability: "STR" as const, amount: 4, max: 12 }, { ability: "STR" as const, amount: 4, max: 20 }];
		const final = { ...scores, STR };
		expect(withScoreIncreases(withoutScoreIncreases(final, final, two), two)).toEqual(final);
	});

	it("count the lowest maximum first, whatever order they come in", () => {
		const champion = { ability: "STR" as const, amount: 4, max: 24 };
		const feat = { ability: "STR" as const, amount: 2, max: 20 };
		for (const both of [[champion, feat], [feat, champion]]) {
			expect(withScoreIncreases({ ...scores, STR: 18 }, both).STR).toBe(24);
			const final = { ...scores, STR: 23 };
			expect(withScoreIncreases(withoutScoreIncreases(final, final, both), both)).toEqual(final);
		}
	});

	it("never leave a base score below 1", () => {
		const low = { ...scores, STR: 4 };
		const toFour = [{ ability: "STR" as const, amount: 4, max: 4 }];
		const base = withoutScoreIncreases(low, low, toFour);
		expect(base.STR).toBe(1);
		expect(withScoreIncreases(base, toFour)).toEqual(low);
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
