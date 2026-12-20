/**
 * Tests for `src/engine/freeRoll.ts`: the expression, die counts, rolling
 * with advantage on d20s only, and reading saved presets.
 */

import { changeCount, diceExpression, hasDice, rollFree, toPresets } from "../../engine/freeRoll";

/**
 * A die roller that returns the given values in order.
 *
 * @param values - Values to return.
 * @returns The roller.
 */
function sequence(...values: number[]) {
	let i = 0;
	return () => values[i++];
}

describe("diceExpression", () => {
	it("lists dice in size order with the modifier", () => {
		expect(diceExpression({ 8: 1, 6: 2 }, 3)).toBe("2d6 + 1d8 + 3");
		expect(diceExpression({ 20: 1 }, -2)).toBe("1d20 − 2");
		expect(diceExpression({}, 0)).toBe("");
		expect(diceExpression({}, 4)).toBe("4");
	});
});

describe("changeCount", () => {
	it("adds and removes, never below 0", () => {
		const one = changeCount({}, 6, 1);
		expect(one).toEqual({ 6: 1 });
		expect(changeCount(one, 6, -1)).toEqual({});
		expect(changeCount({}, 6, -1)).toEqual({});
		expect(hasDice({})).toBe(false);
		expect(hasDice(one)).toBe(true);
	});
});

describe("rollFree", () => {
	it("adds every die and the modifier", () => {
		const r = rollFree({ 6: 2, 8: 1 }, 3, null, sequence(4, 5, 7));
		expect(r.groups).toEqual([
			{ sides: 6, kept: [4, 5] },
			{ sides: 8, kept: [7] },
		]);
		expect(r.total).toBe(19);
		expect(r.advantage).toBeNull();
	});

	it("rolls each d20 twice with advantage and keeps the higher", () => {
		const r = rollFree({ 20: 1, 4: 1 }, 0, "advantage", sequence(3, 2, 15));
		expect(r.groups).toEqual([
			{ sides: 4, kept: [3] },
			{ sides: 20, kept: [15], pairs: [[2, 15]] },
		]);
		expect(r.total).toBe(18);
		expect(r.advantage).toBe("advantage");
	});

	it("keeps the lower with disadvantage, and ignores it without d20s", () => {
		expect(rollFree({ 20: 1 }, 0, "disadvantage", sequence(12, 5)).total).toBe(5);
		expect(rollFree({ 6: 1 }, 0, "disadvantage", sequence(6)).advantage).toBeNull();
	});
});

describe("toPresets", () => {
	it("keeps valid presets and drops the rest", () => {
		expect(
			toPresets([
				{ name: " Sneak attack ", counts: { 6: 3, 7: 2 }, modifier: 0, advantage: null },
				{ name: "", counts: { 6: 1 } },
				{ name: "Smite", counts: { 8: 2 }, modifier: 1.6, advantage: "advantage" },
				"junk",
			]),
		).toEqual([
			{ name: "Sneak attack", counts: { 6: 3 }, modifier: 0, advantage: null },
			{ name: "Smite", counts: { 8: 2 }, modifier: 1, advantage: "advantage" },
		]);
		expect(toPresets(undefined)).toEqual([]);
	});
});
