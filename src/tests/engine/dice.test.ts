/**
 * Unit tests for the dice engine (`src/engine/dice.ts`): single dice, pools,
 * d20 advantage and disadvantage, and dice formula parsing.
 * `Math.random` is stubbed where a test needs known rolls.
 */

import {
	parseDiceFormula,
	rollD20,
	rollDie,
	rollPool,
} from "../../engine/dice";

/**
 * Makes `Math.random` return the given values in order, one per call, so each
 * call to `rollDie` produces a known face.
 *
 * @param faces - The die faces to produce, each 1..sides.
 * @param sides - Number of sides of the die being rolled.
 * @returns Nothing. Side effect: replaces `Math.random` until the test's mocks are restored.
 */
function stubRolls(faces: number[], sides: number): void {
	const spy = jest.spyOn(Math, "random");
	for (const face of faces) {
		spy.mockReturnValueOnce((face - 1) / sides);
	}
}

afterEach(() => {
	jest.restoreAllMocks();
});

describe("rollDie", () => {
	it("stays within 1..sides over many rolls", () => {
		for (let i = 0; i < 500; i++) {
			const face = rollDie(6);
			expect(face).toBeGreaterThanOrEqual(1);
			expect(face).toBeLessThanOrEqual(6);
		}
	});

	it("can produce the lowest and highest face", () => {
		stubRolls([1, 20], 20);
		expect(rollDie(20)).toBe(1);
		expect(rollDie(20)).toBe(20);
	});
});

describe("rollPool", () => {
	it("sums every die in the pool", () => {
		stubRolls([3, 5, 6], 6);
		expect(rollPool(3, 6)).toEqual({ rolls: [3, 5, 6], total: 14 });
	});

	it("returns an empty pool with total 0 for zero dice", () => {
		expect(rollPool(0, 6)).toEqual({ rolls: [], total: 0 });
	});
});

describe("rollD20", () => {
	it("keeps the higher roll with advantage", () => {
		stubRolls([4, 17], 20);
		expect(rollD20("advantage").chosen).toBe(17);
	});

	it("keeps the lower roll with disadvantage", () => {
		stubRolls([4, 17], 20);
		expect(rollD20("disadvantage").chosen).toBe(4);
	});

	it("uses the first roll on a normal roll", () => {
		stubRolls([12, 2], 20);
		const result = rollD20();
		expect(result.chosen).toBe(12);
		expect(result.advantageState).toBeNull();
	});
});

describe("parseDiceFormula", () => {
	it("reads count and sides, case-insensitively", () => {
		expect(parseDiceFormula("2d10")).toEqual({ count: 2, sides: 10 });
		expect(parseDiceFormula("1D20")).toEqual({ count: 1, sides: 20 });
	});

	it("returns null for anything that is not NdM", () => {
		expect(parseDiceFormula("")).toBeNull();
		expect(parseDiceFormula("d20")).toBeNull();
		expect(parseDiceFormula("2d6+3")).toBeNull();
		expect(parseDiceFormula("banana")).toBeNull();
	});
});
