/**
 * Unit tests for hit point math in `src/engine/hp.ts`: damage through temp HP,
 * dropping to 0, instant death, healing caps, temp HP replacement and status bands.
 */

import {
	applyDamage,
	applyHealing,
	applyTempHp,
	hitDiceRemaining,
	hpPercentage,
	hpStatus,
} from "../../engine/hp";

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
