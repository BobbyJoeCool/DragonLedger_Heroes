/**
 * Unit tests for hit point math in `src/engine/hp.ts`: damage through temp HP,
 * dropping to 0, instant death, healing caps, temp HP replacement and status
 * bands, plus the Hit points popup's damage types, changes and max override.
 */

import {
	levelHp,
	shiftHpRolls,
	maxHp,
	applyDamage,
	applyHealing,
	applyTempHp,
	adjustForDamageType,
	applyHpChange,
	effectiveMaxHp,
	hitDiceRemaining,
	hpPercentage,
	hpStatus,
} from "../../engine/hp";

describe("maxHp", () => {
	const none = { flatBonuses: { maxHp: 0 } } as never;

	it("adds the current Constitution modifier to every level, ignoring the snapshots", () => {
		const rolls = [{ rollValue: 10 }, { rollValue: 6 }, { rollValue: 6 }];
		expect(maxHp(rolls, 2, none)).toBe(28);
		expect(maxHp(rolls, 3, none)).toBe(31);
		expect(maxHp(rolls, 3, { flatBonuses: { maxHp: 6 } } as never)).toBe(37);
	});

	it("never gives a level less than 1 hit point", () => {
		expect(levelHp(1, -1)).toBe(1);
		expect(maxHp([{ rollValue: 6 }, { rollValue: 1 }], -1, none)).toBe(6);
		expect(maxHp([], 0, none)).toBe(1);
	});
});

describe("applyDamage", () => {
	it("takes damage from temp HP first", () => {
		expect(applyDamage({ currentHp: 30, tempHp: 5 }, 8, 52)).toEqual({
			currentHp: 27,
			tempHp: 0,
			isUnconscious: false,
			isInstantDeath: false,
		});
	});

	it("leaves HP alone when temp HP absorbs it all", () => {
		const result = applyDamage({ currentHp: 30, tempHp: 10 }, 4, 52);
		expect(result.currentHp).toBe(30);
		expect(result.tempHp).toBe(6);
	});

	it("stops at 0 HP and marks unconscious", () => {
		const result = applyDamage({ currentHp: 10, tempHp: 0 }, 15, 52);
		expect(result.currentHp).toBe(0);
		expect(result.isUnconscious).toBe(true);
		expect(result.isInstantDeath).toBe(false);
	});

	it("is instant death when leftover damage reaches max HP", () => {
		expect(applyDamage({ currentHp: 10, tempHp: 0 }, 62, 52).isInstantDeath).toBe(true);
		expect(applyDamage({ currentHp: 10, tempHp: 0 }, 61, 52).isInstantDeath).toBe(false);
	});

	it("changes nothing for zero damage", () => {
		const result = applyDamage({ currentHp: 20, tempHp: 3 }, 0, 52);
		expect(result.currentHp).toBe(20);
		expect(result.tempHp).toBe(3);
	});
});

describe("applyHealing", () => {
	it("stops at max HP", () => {
		expect(applyHealing(48, 10, 52).currentHp).toBe(52);
	});

	it("brings a character up from 0", () => {
		expect(applyHealing(0, 7, 52).currentHp).toBe(7);
	});
});

describe("applyTempHp", () => {
	it("keeps the larger value instead of stacking", () => {
		expect(applyTempHp(5, 3)).toBe(5);
		expect(applyTempHp(3, 8)).toBe(8);
	});
});

describe("hpPercentage and hpStatus", () => {
	it("returns 0% when max HP is 0", () => {
		expect(hpPercentage(5, 0)).toBe(0);
	});

	it.each([
		[52, 52, 0, "healthy"],
		[26, 52, 0, "bloodied"],
		[13, 52, 0, "critical"],
		[0, 52, 0, "unconscious"],
		[52, 52, 6, "dead"],
	])("%i / %i HP at exhaustion %i is %s", (hp, max, exhaustion, expected) => {
		expect(hpStatus(hp, max, exhaustion)).toBe(expected);
	});
});

describe("hitDiceRemaining", () => {
	it("never goes below 0", () => {
		expect(hitDiceRemaining(6, 2)).toBe(4);
		expect(hitDiceRemaining(6, 9)).toBe(0);
	});
});

describe("adjustForDamageType", () => {
	const res = { fire: "resistance" as const, cold: "immunity" as const, radiant: "vulnerability" as const };

	it("halves rounding down, doubles, or stops damage", () => {
		expect(adjustForDamageType(9, "fire", res)).toEqual({ amount: 4, note: "Resistant to fire: halved" });
		expect(adjustForDamageType(9, "cold", res)).toEqual({ amount: 0, note: "Immune to cold" });
		expect(adjustForDamageType(9, "radiant", res)).toEqual({ amount: 18, note: "Vulnerable to radiant: doubled" });
	});

	it("leaves untyped or unresisted damage alone", () => {
		expect(adjustForDamageType(9, null, res)).toEqual({ amount: 9, note: null });
		expect(adjustForDamageType(9, "acid", res)).toEqual({ amount: 9, note: null });
	});
});

describe("applyHpChange", () => {
	const state = { currentHp: 40, tempHp: 5 };

	it("takes damage off temp HP first and stops at 0", () => {
		expect(applyHpChange(state, "damage", 12, 52)).toEqual({ currentHp: 33, tempHp: 0 });
		expect(applyHpChange(state, "damage", 100, 52)).toEqual({ currentHp: 0, tempHp: 0 });
	});

	it("stops healing at the maximum", () => {
		expect(applyHpChange(state, "heal", 50, 52)).toEqual({ currentHp: 52, tempHp: 5 });
	});

	it("replaces temp HP instead of stacking", () => {
		expect(applyHpChange(state, "temp", 3, 52)).toEqual({ currentHp: 40, tempHp: 3 });
	});

	it("ignores negative amounts", () => {
		expect(applyHpChange(state, "damage", -4, 52)).toEqual(state);
	});
});

describe("effectiveMaxHp", () => {
	it("uses the override when set, and is never below 1", () => {
		expect(effectiveMaxHp(52, null)).toBe(52);
		expect(effectiveMaxHp(52, 60)).toBe(60);
		expect(effectiveMaxHp(0, undefined)).toBe(1);
	});
});

describe("shiftHpRolls", () => {
	it("spreads what comes off over the levels, last one first", () => {
		const rolls = [{ rollValue: 10 }, { rollValue: 6 }, { rollValue: 6 }];
		expect(shiftHpRolls(rolls, 2, 4).map((r) => r.rollValue)).toEqual([9, 5, 4]);
		expect(rolls[2].rollValue).toBe(6);
		expect(shiftHpRolls(rolls, 2, 0)).toEqual(rolls);
		expect(shiftHpRolls(rolls, 2, -4).map((r) => r.rollValue)).toEqual([11, 7, 8]);
		expect(shiftHpRolls([], 2, -4)).toEqual([]);
	});

	it("handles any size of number at once", () => {
		expect(shiftHpRolls([{ rollValue: 10 }, { rollValue: 6 }], 0, 1e15).map((r) => r.rollValue)).toEqual([1, 1]);
		expect(shiftHpRolls([{ rollValue: 10 }, { rollValue: 6 }], 0, -1_000_001).map((r) => r.rollValue)).toEqual([500_010, 500_007]);
		for (const n of [1e300, Infinity, NaN]) expect(shiftHpRolls([{ rollValue: 10 }], 0, n)).toEqual([{ rollValue: 10 }]);
	});

	it("stops where a level can't count for less", () => {
		expect(shiftHpRolls([{ rollValue: 3 }], 2, 9)).toEqual([{ rollValue: 1 }]);
		// With -2 Constitution a roll of 3 already gives the least, 1.
		expect(shiftHpRolls([{ rollValue: 3 }], -2, 9)).toEqual([{ rollValue: 3 }]);
	});
});
