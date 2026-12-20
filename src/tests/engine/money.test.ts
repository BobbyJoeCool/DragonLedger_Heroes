/**
 * Tests for the money rules: reading a stored purse, values and totals,
 * fewest coins, coins turned off, adding, spending under Lowest coins and
 * Keep coins (with the change made), not enough money, coin weight and prices.
 */

import {
	addCoins,
	coinsText,
	coinWeight,
	costToCp,
	enabledCoins,
	fewestCoins,
	goldText,
	normalizePurse,
	priceCoins,
	priceText,
	purseValue,
	spendCoins,
	toPurse,
	type MoneySettings,
} from "../../engine/money";
import type { Purse } from "../../types/character";

const LOWEST: MoneySettings = { coinHandling: "lowest", usePlatinum: true, useElectrum: false };
const KEEP: MoneySettings = { ...LOWEST, coinHandling: "keep" };

/**
 * A purse from some coins.
 *
 * @param coins - Coins to set.
 * @returns The full purse.
 */
function purse(coins: Partial<Purse>): Purse {
	return { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0, ...coins };
}

describe("reading and totals", () => {
	it("reads a stored purse, dropping bad and negative values", () => {
		expect(toPurse({ gp: 5, sp: "3", cp: -2, xx: 9, pp: 1.7 })).toEqual(purse({ gp: 5, sp: 3, pp: 1 }));
		expect(toPurse(null)).toEqual(purse({}));
	});

	it("values a purse and writes the gold total", () => {
		const p = purse({ pp: 6, gp: 7, sp: 3, cp: 8 });
		expect(purseValue(p)).toBe(6738);
		expect(goldText(p)).toBe("67.38 gp");
		expect(goldText(purse({ gp: 12 }))).toBe("12 gp");
		expect(coinsText(p, " · ")).toBe("6 pp · 7 gp · 3 sp · 8 cp");
		expect(coinsText(purse({}))).toBe("nothing");
	});

	it("knows which coins are on", () => {
		expect(enabledCoins(LOWEST)).toEqual(["pp", "gp", "sp", "cp"]);
		expect(enabledCoins({ usePlatinum: false, useElectrum: true })).toEqual(["gp", "ep", "sp", "cp"]);
	});

	it("makes the fewest coins from the coins that are on", () => {
		expect(fewestCoins(6738, ["pp", "gp", "sp", "cp"])).toEqual(purse({ pp: 6, gp: 7, sp: 3, cp: 8 }));
		expect(fewestCoins(6738, ["gp", "sp", "cp"])).toEqual(purse({ gp: 67, sp: 3, cp: 8 }));
		expect(fewestCoins(-5, ["gp"])).toEqual(purse({}));
	});

	it("converts coins that are turned off", () => {
		expect(normalizePurse(purse({ pp: 2, ep: 3 }), { ...KEEP, usePlatinum: false })).toEqual(purse({ gp: 20, sp: 15 }));
		expect(normalizePurse(purse({ sp: 25 }), LOWEST)).toEqual(purse({ gp: 2, sp: 5 }));
	});
});

describe("adding", () => {
	it("keeps the coins added under Keep coins, and the fewest under Lowest coins", () => {
		expect(addCoins(purse({ gp: 1 }), purse({ sp: 25 }), KEEP).after).toEqual(purse({ gp: 1, sp: 25 }));
		expect(addCoins(purse({ gp: 1 }), purse({ sp: 25 }), LOWEST).after).toEqual(purse({ gp: 3, sp: 5 }));
	});
});

describe("spending", () => {
	it("breaks bigger coins to make change (the design's example)", () => {
		const r = spendCoins(purse({ pp: 6, gp: 7, sp: 3, cp: 8 }), purse({ gp: 12, sp: 5 }), KEEP);
		expect(r).toEqual({ ok: true, after: purse({ pp: 5, gp: 4, sp: 8, cp: 8 }), breaks: ["1 pp into 10 gp", "1 gp into 10 sp"] });
	});

	it("pays with smaller coins when there's no bigger one", () => {
		expect(spendCoins(purse({ sp: 20 }), purse({ gp: 1 }), KEEP).after).toEqual(purse({ sp: 10 }));
		expect(spendCoins(purse({ sp: 3 }), purse({ cp: 5 }), KEEP)).toMatchObject({ after: purse({ sp: 2, cp: 5 }), breaks: ["1 sp into 10 cp"] });
	});

	it("merges repeated breaks", () => {
		expect(spendCoins(purse({ gp: 5 }), purse({ sp: 15 }), KEEP).breaks).toEqual(["2 gp into 20 sp"]);
	});

	it("puts the rest in the fewest coins under Lowest coins", () => {
		expect(spendCoins(purse({ sp: 30 }), purse({ sp: 5 }), LOWEST).after).toEqual(purse({ gp: 2, sp: 5 }));
	});

	it("refuses when the purse can't cover it", () => {
		const p = purse({ gp: 1 });
		expect(spendCoins(p, purse({ gp: 2 }), KEEP)).toEqual({ ok: false, after: p, breaks: [] });
	});

	it("spends exactly everything", () => {
		expect(spendCoins(purse({ gp: 1, cp: 5 }), purse({ gp: 1, cp: 5 }), KEEP).after).toEqual(purse({}));
	});
});

describe("weight and prices", () => {
	it("weighs coins at 50 to the pound", () => {
		expect(coinWeight(purse({ gp: 75, sp: 25 }))).toBe(2);
	});

	it("reads and writes prices", () => {
		expect(costToCp("2.00 gp")).toBe(200);
		expect(costToCp("0.05")).toBe(5);
		expect(costToCp(null)).toBe(0);
		expect(costToCp("free")).toBe(0);
		expect([5000, 50, 7, 0].map(priceText)).toEqual(["50 gp", "5 sp", "7 cp", "—"]);
		expect(priceCoins(1250, LOWEST)).toEqual(purse({ pp: 1, gp: 2, sp: 5 }));
	});
});
