/**
 * Tests for the roll engine: automatic advantage from conditions, d20 tests,
 * Exhaustion's penalty, damage formulas and the three crit rules.
 */

import {
	combineAdvantage,
	conditionAdvantage,
	conditionKey,
	describeAdvantage,
	describeCritRule,
	exhaustionParts,
	formatDamage,
	parseDamageFormula,
	rollD20Test,
	rollDamage,
	signed,
	type DamageSpec,
} from "../../engine/rolls";

/**
 * Makes Math.random return values that roll the given faces in order.
 *
 * @param sides - Die size the faces are for.
 * @param faces - Faces to roll, in order.
 */
function rollFaces(sides: number, ...faces: number[]) {
	const spy = jest.spyOn(Math, "random");
	for (const f of faces) spy.mockReturnValueOnce((f - 1) / sides + 0.0001);
}

afterEach(() => jest.restoreAllMocks());

const GREATAXE: DamageSpec = { dice: [{ count: 1, sides: 12 }], modifier: 4, damageType: "slashing" };

describe("conditionKey", () => {
	it("strips source prefixes and lowercases", () => {
		expect(conditionKey("srd-2024_poisoned")).toBe("poisoned");
		expect(conditionKey("Prone")).toBe("prone");
	});
});

describe("conditionAdvantage", () => {
	it("gives disadvantage on attacks and checks for Poisoned", () => {
		expect(conditionAdvantage(["poisoned"], "attack")).toEqual([{ state: "disadvantage", reason: "Poisoned" }]);
		expect(conditionAdvantage(["poisoned"], "check")).toHaveLength(1);
		expect(conditionAdvantage(["poisoned"], "save")).toEqual([]);
	});

	it("applies check conditions to initiative, and Invisible gives advantage", () => {
		expect(conditionAdvantage(["frightened"], "initiative")[0].state).toBe("disadvantage");
		expect(conditionAdvantage(["invisible"], "initiative")[0].state).toBe("advantage");
		expect(conditionAdvantage(["incapacitated"], "initiative")[0].state).toBe("disadvantage");
	});

	it("gives Restrained disadvantage on Dexterity saves only", () => {
		expect(conditionAdvantage(["restrained"], "save", "DEX")).toHaveLength(1);
		expect(conditionAdvantage(["restrained"], "save", "STR")).toEqual([]);
	});

	it("ignores conditions that don't change the character's rolls", () => {
		expect(conditionAdvantage(["charmed", "deafened", "unknown"], "attack")).toEqual([]);
	});
});

describe("combineAdvantage and describeAdvantage", () => {
	it("cancels advantage against disadvantage however many there are", () => {
		const sources = conditionAdvantage(["invisible", "poisoned", "prone"], "attack");
		expect(combineAdvantage(sources)).toBeNull();
		expect(describeAdvantage(sources)).toBe("Advantage and disadvantage cancel: Invisible, Poisoned, Prone.");
	});

	it("names the reason for one-sided sources, and says nothing with none", () => {
		expect(describeAdvantage(conditionAdvantage(["poisoned"], "attack"))).toBe("Rolled with disadvantage: Poisoned.");
		expect(describeAdvantage([])).toBeNull();
	});
});

describe("exhaustionParts", () => {
	it("takes 2 per level off d20 tests (2024 rules)", () => {
		expect(exhaustionParts(0)).toEqual([]);
		expect(exhaustionParts(3)).toEqual([{ label: "Exhaustion 3", amount: -6 }]);
	});

	it("takes nothing off a bonus set by hand", () => {
		expect(exhaustionParts(3, true)).toEqual([]);
	});
});

describe("rollD20Test", () => {
	const parts = [
		{ label: "Strength modifier", amount: 4 },
		{ label: "Proficiency", amount: 4 },
	];

	it("rolls one d20 and adds the parts for a straight roll", () => {
		rollFaces(20, 9);
		const r = rollD20Test(parts);
		expect(r.dice).toEqual([9]);
		expect(r.total).toBe(17);
		expect(r.advantage).toBeNull();
	});

	it("keeps the lower of two with disadvantage and reports the sources", () => {
		rollFaces(20, 14, 6);
		const sources = conditionAdvantage(["poisoned"], "attack");
		const r = rollD20Test(parts, null, sources);
		expect(r.dice).toEqual([14, 6]);
		expect(r.keptIndex).toBe(1);
		expect(r.total).toBe(14);
		expect(r.sources).toBe(sources);
	});

	it("combines the player's choice with automatic sources", () => {
		rollFaces(20, 3);
		const r = rollD20Test(parts, "advantage", conditionAdvantage(["poisoned"], "attack"));
		expect(r.advantage).toBeNull();
		expect(r.dice).toHaveLength(1);
	});

	it("keeps the higher with advantage and flags a natural 20", () => {
		rollFaces(20, 20, 5);
		const r = rollD20Test(parts, "advantage");
		expect(r.natural).toBe(20);
		expect(r.isNat20).toBe(true);
	});
});

describe("parseDamageFormula and formatDamage", () => {
	it("reads dice and modifiers", () => {
		expect(parseDamageFormula("1d12")).toEqual({ dice: [{ count: 1, sides: 12 }], modifier: 0 });
		expect(parseDamageFormula("2d6 + 1d4 - 1")).toEqual({
			dice: [
				{ count: 2, sides: 6 },
				{ count: 1, sides: 4 },
			],
			modifier: -1,
		});
		expect(parseDamageFormula("d8")).toEqual({ dice: [{ count: 1, sides: 8 }], modifier: 0 });
	});

	it("rejects text that isn't a formula", () => {
		expect(parseDamageFormula("")).toBeNull();
		expect(parseDamageFormula("see text")).toBeNull();
		expect(parseDamageFormula("1d6-1d4")).toBeNull();
	});

	it("rejects dice that don't exist and counts far past any real roll", () => {
		for (const text of ["0d6", "1d0", "101d6", "60d6 + 60d6", "999999999d6", "1d1001"]) expect(parseDamageFormula(text)).toBeNull();
		expect(parseDamageFormula("100d6")).toMatchObject({ dice: [{ count: 100 }] });
	});

	it("writes damage with its type", () => {
		expect(formatDamage(GREATAXE)).toBe("1d12 + 4 slashing");
		expect(formatDamage({ dice: [{ count: 1, sides: 4 }], modifier: -1, damageType: null })).toBe("1d4 − 1");
	});
});

describe("rollDamage", () => {
	it("rolls normal damage once", () => {
		rollFaces(12, 11);
		const r = rollDamage(GREATAXE);
		expect(r.total).toBe(15);
		expect(r.breakdown).toBe("(11) + 4 slashing");
		expect(r.crit).toBeNull();
	});

	it("rolls the dice twice for rollTwice", () => {
		rollFaces(12, 7, 5);
		const r = rollDamage(GREATAXE, "rollTwice");
		expect(r.dice.map((d) => d.value)).toEqual([7, 5]);
		expect(r.total).toBe(16);
		expect(r.formula).toBe("Roll dice twice: 2d12 + 4");
	});

	it("maxes one set and rolls another for maxPlusRoll", () => {
		rollFaces(12, 7);
		const r = rollDamage(GREATAXE, "maxPlusRoll");
		expect(r.dice).toEqual([
			{ sides: 12, value: 12, maxed: true },
			{ sides: 12, value: 7, maxed: false },
		]);
		expect(r.total).toBe(23);
		expect(r.breakdown).toBe("12 (max) + (7) + 4 slashing");
	});

	it("doubles one roll for double", () => {
		rollFaces(12, 6);
		const r = rollDamage(GREATAXE, "double");
		expect(r.total).toBe(16);
	});

	it("never goes below 0", () => {
		rollFaces(4, 1);
		expect(rollDamage({ dice: [{ count: 1, sides: 4 }], modifier: -3, damageType: null }).total).toBe(0);
	});
});

describe("rollDamage with several damage types, and flat damage", () => {
	const REND = {
		dice: [{ count: 2, sides: 4 }, { count: 1, sides: 6 }],
		modifier: 4,
		damageType: "slashing + acid",
		parts: [
			{ dice: [{ count: 2, sides: 4 }], modifier: 4, damageType: "slashing" },
			{ dice: [{ count: 1, sides: 6 }], modifier: 0, damageType: "acid" },
		],
	};

	it("rolls each type on its own and keeps each one's total", () => {
		const spy = jest.spyOn(Math, "random");
		spy.mockReturnValueOnce(0.5001).mockReturnValueOnce(0.2501).mockReturnValueOnce(0.5001); // d4: 3, 2; d6: 4
		const r = rollDamage(REND);
		expect(r.parts?.map((p) => [p.damageType, p.total])).toEqual([["slashing", 9], ["acid", 4]]);
		expect(r.total).toBe(13);
		expect(r.breakdown).toBe("9 slashing + 4 acid");
		expect(formatDamage(REND)).toBe("2d4 + 4 slashing plus 1d6 acid");
	});

	it("names what adds a part", () => {
		rollFaces(4, 3);
		const r = rollDamage({ ...REND, parts: [{ dice: [], modifier: 5, damageType: "slashing" }, { dice: [{ count: 1, sides: 4 }], modifier: 0, damageType: "radiant", from: "Divine Favor" }] });
		expect(r.breakdown).toBe("5 slashing + 3 radiant (Divine Favor)");
		expect(r.parts?.map((p) => p.from)).toEqual([undefined, "Divine Favor"]);
	});

	it("doesn't double flat damage on a critical hit", () => {
		const flat = { dice: [], modifier: 1, damageType: "bludgeoning" };
		expect(rollDamage(flat, "rollTwice")).toEqual(expect.objectContaining({ total: 1, dice: [], breakdown: "1 bludgeoning" }));
		expect(formatDamage(flat)).toBe("1 bludgeoning");
	});
});

describe("describeCritRule and signed", () => {
	it("describes each rule with the example damage", () => {
		expect(describeCritRule("rollTwice", GREATAXE)).toBe("Critical: 2d12 + 4");
		expect(describeCritRule("maxPlusRoll", GREATAXE)).toBe("Critical: 12 + 1d12 + 4");
		expect(describeCritRule("double", GREATAXE)).toBe("Critical: (1d12 × 2) + 4");
	});

	it("signs numbers", () => {
		expect(signed(3)).toBe("+3");
		expect(signed(0)).toBe("+0");
		expect(signed(-2)).toBe("−2");
	});
});
