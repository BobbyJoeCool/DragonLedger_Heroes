/**
 * Tests for the roll engine: the advantage a roll gets from effects, saves that fail by themselves, d20 tests,
 * Exhaustion's penalty, damage formulas and the three crit rules.
 */

import {
	advantageForTest,
	automaticFailures,
	combineAdvantage,
	conditionKey,
	describeAdvantage,
	describeCritRule,
	exhaustionParts,
	formatDamage,
	parseDamageFormula,
	readD20Test,
	rollD20Test,
	rollDamage,
	signed,
	situationLabel,
	type D20Test,
	type DamageSpec,
} from "../../engine/rolls";
import { conditionEffectList } from "../../engine/conditionEffects";
import { resolveSourcedEffects } from "../../engine/mechanicalEffects";

/**
 * What conditions come to, from the short version of the rules the app keeps.
 *
 * @param ids - The conditions.
 * @returns The resolved effects.
 */
const effects = (ids: string[]) => resolveSourcedEffects(conditionEffectList(ids.map((conditionContentId) => ({ conditionContentId })), {}, []), 5);

/**
 * The advantage that conditions always give a test.
 *
 * @param ids - The conditions.
 * @param test - The test.
 * @returns The sources.
 */
const always = (ids: string[], test: D20Test) => advantageForTest(effects(ids).advantages, test).always;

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

describe("advantageForTest", () => {
	it("gives disadvantage on attacks and checks for Poisoned", () => {
		expect(always(["poisoned"], { kind: "attack" })).toEqual([{ state: "disadvantage", reason: "Poisoned" }]);
		expect(always(["poisoned"], { kind: "check", ability: "STR" })).toHaveLength(1);
		expect(always(["poisoned"], { kind: "save", ability: "STR" })).toEqual([]);
		expect(always(["poisoned"], { kind: "deathSave" })).toEqual([]);
	});

	it("applies what's for checks to initiative, and Invisible gives advantage", () => {
		expect(always(["poisoned"], { kind: "initiative" })[0].state).toBe("disadvantage");
		expect(always(["invisible"], { kind: "initiative" })[0].state).toBe("advantage");
		expect(always(["incapacitated"], { kind: "initiative" })[0].state).toBe("disadvantage");
	});

	it("gives Restrained disadvantage on Dexterity saves only", () => {
		expect(always(["restrained"], { kind: "save", ability: "DEX" })).toHaveLength(1);
		expect(always(["restrained"], { kind: "save", ability: "STR" })).toEqual([]);
	});

	it("ignores conditions that don't change the character's rolls", () => {
		expect(always(["charmed", "deafened", "unknown", "exhaustion"], { kind: "attack" })).toEqual([]);
	});

	it("keeps what depends on the situation apart", () => {
		const { always: counts, situations } = advantageForTest(effects(["frightened"]).advantages, { kind: "attack" });
		expect(counts).toEqual([]);
		expect(situations).toMatchObject([{ state: "disadvantage", when: "while the source of fear is within line of sight", reason: "Frightened" }]);
		expect(situationLabel(situations[0])).toBe("While the source of fear is within line of sight: Disadvantage");
	});

	it("matches the roll, the ability and the skill", () => {
		const stealth = [{ state: "advantage" as const, roll: "check" as const, skillKey: "stealth" }];
		expect(advantageForTest(stealth, { kind: "check", ability: "STR", skillKey: "stealth" }).always).toHaveLength(1);
		expect(advantageForTest(stealth, { kind: "check", ability: "DEX" }).always).toEqual([]);
		const dexterity = [{ state: "advantage" as const, roll: "check" as const, ability: "DEX" as const }];
		expect(advantageForTest(dexterity, { kind: "initiative" }).always).toHaveLength(1);
		expect(advantageForTest(dexterity, { kind: "check", ability: "STR", skillKey: "athletics" }).always).toEqual([]);
		const saves = [{ state: "advantage" as const, roll: "save" as const }];
		expect(advantageForTest(saves, { kind: "deathSave" }).always).toHaveLength(1);
		expect(advantageForTest([{ ...saves[0], ability: "WIS" }], { kind: "deathSave" }).always).toEqual([]);
		for (const kind of ["attack", "check", "save", "initiative", "deathSave"] as const) {
			expect(advantageForTest([{ state: "advantage", roll: "d20" }], { kind }).always).toHaveLength(1);
		}
	});

	it("names two sources of the same situation on one button, and each only once", () => {
		/**
		 * Makes a source with a name.
		 *
		 * @param name - The name, also its key.
		 * @returns The source.
		 */
		const source = (name: string) => ({ kind: "item" as const, key: name, name });
		const spells = { state: "advantage" as const, roll: "save" as const, when: "against spells" };
		const { situations } = advantageForTest([{ ...spells, source: source("Cloak") }, { ...spells, source: source("Ring") }, { ...spells, source: source("Ring") }], { kind: "save", ability: "WIS" });
		expect(situations).toMatchObject([{ reason: "Cloak, Ring" }]);
	});

	it("doesn't count advantage that's only for some concentration saves", () => {
		const ward = [{ state: "advantage" as const, roll: "save" as const, when: "to maintain concentration against spell damage" }];
		expect(advantageForTest(ward, { kind: "save", ability: "CON", concentration: true }).always).toEqual([]);
		const caster = [{ ...ward[0], when: "to maintain your concentration on a spell when you take damage" }];
		expect(advantageForTest(caster, { kind: "save", ability: "CON", concentration: true }).always).toHaveLength(1);
	});

	it("counts advantage for concentration by itself on that save only", () => {
		const mind = [{ state: "advantage" as const, roll: "save" as const, ability: "CON" as const, when: "to maintain concentration" }];
		expect(advantageForTest(mind, { kind: "save", ability: "CON", concentration: true })).toMatchObject({ always: [{}], situations: [] });
		expect(advantageForTest(mind, { kind: "save", ability: "CON" })).toMatchObject({ always: [], situations: [{}] });
	});

	it("stops what an Incapacitated character loses", () => {
		const danger = [{ state: "advantage" as const, roll: "save" as const, ability: "DEX" as const, unlessIncapacitated: true }];
		expect(advantageForTest(danger, { kind: "save", ability: "DEX" }).always).toHaveLength(1);
		expect(advantageForTest(danger, { kind: "save", ability: "DEX", incapacitated: true }).always).toEqual([]);
	});
});

describe("automaticFailures", () => {
	it("names what makes a save fail, for the abilities it's about", () => {
		const { saveFailures } = effects(["paralyzed", "stunned"]);
		expect(automaticFailures(saveFailures, { kind: "save", ability: "DEX" })).toEqual(["Paralyzed", "Stunned"]);
		expect(automaticFailures(saveFailures, { kind: "save", ability: "WIS" })).toEqual([]);
		expect(automaticFailures(saveFailures, { kind: "check", ability: "DEX" })).toEqual([]);
	});
});

describe("combineAdvantage and describeAdvantage", () => {
	it("cancels advantage against disadvantage however many there are", () => {
		const sources = always(["invisible", "poisoned", "prone"], { kind: "attack" });
		expect(combineAdvantage(sources)).toBeNull();
		expect(describeAdvantage(sources)).toBe("Advantage and disadvantage cancel: Invisible, Poisoned, Prone.");
	});

	it("names the reason for one-sided sources, and says nothing with none", () => {
		expect(describeAdvantage(always(["poisoned"], { kind: "attack" }))).toBe("Rolled with disadvantage: Poisoned.");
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
		const sources = always(["poisoned"], { kind: "attack" });
		const r = rollD20Test(parts, null, sources);
		expect(r.dice).toEqual([14, 6]);
		expect(r.keptIndex).toBe(1);
		expect(r.total).toBe(14);
		expect(r.sources).toBe(sources);
	});

	it("combines the player's choice with automatic sources", () => {
		rollFaces(20, 3);
		const r = rollD20Test(parts, "advantage", always(["poisoned"], { kind: "attack" }));
		expect(r.advantage).toBeNull();
		expect(r.dice).toHaveLength(1);
	});

	it("works out the same dice again when a situation is added or taken back", () => {
		const spells = [{ state: "advantage" as const, reason: "Mantle" }];
		rollFaces(20, 7, 15);
		const first = rollD20Test(parts);
		const added = readD20Test(first.dice, parts, null, spells);
		expect(added).toMatchObject({ dice: [7, 15], keptIndex: 1, natural: 15, total: 23, advantage: "advantage" });
		// The first d20 is the one that stays when advantage and disadvantage cancel.
		expect(readD20Test(added.dice, parts, "disadvantage", spells)).toMatchObject({ dice: [7], natural: 7, advantage: null });
		expect(readD20Test(added.dice, parts, null, [])).toMatchObject({ dice: [7], total: 15 });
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
