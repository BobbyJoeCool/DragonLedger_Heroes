/**
 * Money rules for the Inventory pane: coin values, purse totals, adding and
 * spending under Lowest coins or Keep coins (with the change it makes),
 * coins that are turned off, coin weight, and item prices.
 *
 * Pure functions, no side effects.
 */

import type { CoinHandling, CoinKey, Purse } from "../types/character";

/** Every coin, most valuable first. */
export const COINS: CoinKey[] = ["pp", "gp", "ep", "sp", "cp"];

/** Each coin's value in copper pieces. */
export const COIN_VALUE: Record<CoinKey, number> = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

/** Coins per pound when coin weight is tracked (2024: 50 coins weigh 1 lb). */
export const COINS_PER_POUND = 50;

/** A purse with no coins. */
export const EMPTY_PURSE: Purse = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };

/** The money settings these rules read. */
export interface MoneySettings {
	coinHandling: CoinHandling;
	usePlatinum: boolean;
	useElectrum: boolean;
}

/** The result of an add or spend. */
export interface MoneyChange {
	/** The purse afterwards (the same purse when not allowed). */
	after: Purse;
	/** False when the purse can't cover a spend. */
	ok: boolean;
	/** Coins broken to make change, e.g. "1 pp into 10 gp". */
	breaks: string[];
}

/**
 * Reads a stored purse, filling missing or bad coins with 0.
 *
 * @param raw - A parsed JSON value.
 * @returns A full purse of whole, non-negative counts.
 */
export function toPurse(raw: unknown): Purse {
	const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
	const out = { ...EMPTY_PURSE };
	for (const c of COINS) {
		// Number() throws on some objects, and a purse from an edited file can hold anything.
		const n = typeof src[c] === "number" || typeof src[c] === "string" ? Number(src[c]) : 0;
		out[c] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
	}
	return out;
}

/**
 * The coins in use, most valuable first. Gold, silver and copper are always on.
 *
 * @param settings - Money settings.
 * @returns The coins shown and used for change.
 */
export function enabledCoins(settings: Pick<MoneySettings, "usePlatinum" | "useElectrum">): CoinKey[] {
	return COINS.filter((c) => (c === "pp" ? settings.usePlatinum : c === "ep" ? settings.useElectrum : true));
}

/**
 * A purse's value in copper pieces.
 *
 * @param purse - The coins.
 * @returns Total value in cp.
 */
export function purseValue(purse: Purse): number {
	return COINS.reduce((sum, c) => sum + purse[c] * COIN_VALUE[c], 0);
}

/**
 * The fewest coins worth an amount, using only the given coins.
 *
 * @param cp - Value in copper pieces (negative counts as 0).
 * @param coins - Coins to use; copper must be among them for exact change.
 * @returns The purse.
 */
export function fewestCoins(cp: number, coins: CoinKey[]): Purse {
	const out = { ...EMPTY_PURSE };
	let left = Math.max(0, Math.round(cp));
	for (const c of COINS) {
		if (!coins.includes(c)) continue;
		out[c] = Math.floor(left / COIN_VALUE[c]);
		left -= out[c] * COIN_VALUE[c];
	}
	return out;
}

/**
 * Converts coins that are turned off into the next coin down that's on
 * (1 pp into 10 gp, 1 ep into 5 sp). Under Lowest coins the purse is then
 * kept in the fewest coins.
 *
 * @param purse - The coins.
 * @param settings - Money settings.
 * @returns The purse with only enabled coins.
 */
export function normalizePurse(purse: Purse, settings: MoneySettings): Purse {
	const coins = enabledCoins(settings);
	if (settings.coinHandling === "lowest") return fewestCoins(purseValue(purse), coins);
	const out = { ...purse };
	for (const c of COINS) {
		if (coins.includes(c) || out[c] === 0) continue;
		const down = COINS.slice(COINS.indexOf(c) + 1).find((d) => coins.includes(d))!;
		out[down] += (out[c] * COIN_VALUE[c]) / COIN_VALUE[down];
		out[c] = 0;
	}
	return out;
}

/**
 * Adds coins to a purse.
 *
 * @param purse - The coins held.
 * @param coins - Coins to add.
 * @param settings - Money settings.
 * @returns The new purse.
 */
export function addCoins(purse: Purse, coins: Purse, settings: MoneySettings): MoneyChange {
	const sum = { ...EMPTY_PURSE };
	for (const c of COINS) sum[c] = purse[c] + Math.max(0, coins[c]);
	return { after: normalizePurse(sum, settings), ok: true, breaks: [] };
}

/**
 * Spends coins from a purse. The coins entered are paid; where the purse is
 * short of a coin, the nearest bigger coin is broken to make change, or
 * smaller coins pay for it when there's no bigger one. Under Lowest coins
 * the result is then put in the fewest coins.
 *
 * @param purse - The coins held.
 * @param coins - Coins to pay.
 * @param settings - Money settings.
 * @returns The new purse and the coins broken; `ok` is false (and the purse unchanged) when it can't cover the cost.
 */
export function spendCoins(purse: Purse, coins: Purse, settings: MoneySettings): MoneyChange {
	const enabled = enabledCoins(settings);
	const start = normalizePurse(purse, { ...settings, coinHandling: "keep" });
	const cost = normalizePurse(toPurse(coins), { ...settings, coinHandling: "keep" });
	if (purseValue(cost) > purseValue(start)) return { after: purse, ok: false, breaks: [] };
	const p = { ...start };
	const breaks: string[] = [];
	let owed = 0; // value in cp still to pay, carried down to smaller coins
	for (const c of enabled) {
		owed += cost[c] * COIN_VALUE[c];
		let need = Math.floor(owed / COIN_VALUE[c]);
		// Break bigger coins down to this one while short and one is available.
		while (p[c] < need) {
			const bigger = enabled.slice(0, enabled.indexOf(c)).reverse().find((b) => p[b] > 0);
			if (!bigger) break;
			breakDown(p, bigger, c, enabled, breaks);
		}
		const paid = Math.min(p[c], need);
		p[c] -= paid;
		owed -= paid * COIN_VALUE[c];
		need -= paid;
	}
	// Anything still owed is less than one of the smallest coin: break the smallest coin that's left.
	while (owed > 0) {
		const smallest = enabled[enabled.length - 1];
		const bigger = [...enabled].reverse().find((b) => p[b] > 0 && b !== smallest);
		if (p[smallest] * COIN_VALUE[smallest] >= owed) {
			const n = Math.ceil(owed / COIN_VALUE[smallest]);
			p[smallest] -= n;
			owed -= n * COIN_VALUE[smallest];
		} else if (bigger) breakDown(p, bigger, smallest, enabled, breaks);
		else break;
	}
	const after = settings.coinHandling === "lowest" ? fewestCoins(purseValue(p), enabled) : p;
	return { after, ok: true, breaks: mergeBreaks(breaks) };
}

/**
 * Breaks one coin into the next coin down, repeatedly, until there are coins
 * of the target kind. Records each break.
 *
 * Side effect: changes `p` and appends to `breaks`.
 *
 * @param p - The purse being changed.
 * @param from - The coin to break.
 * @param to - The coin wanted.
 * @param enabled - Coins in use, most valuable first.
 * @param breaks - Break notes, appended to.
 */
function breakDown(p: Purse, from: CoinKey, to: CoinKey, enabled: CoinKey[], breaks: string[]): void {
	let c = from;
	while (c !== to) {
		const down = enabled[enabled.indexOf(c) + 1];
		const n = COIN_VALUE[c] / COIN_VALUE[down];
		p[c] -= 1;
		p[down] += n;
		breaks.push(`1 ${c} into ${n} ${down}`);
		c = down;
	}
}

/**
 * Merges repeated break notes ("1 gp into 10 sp" twice becomes "2 gp into 20 sp").
 *
 * @param breaks - Notes in order.
 * @returns Merged notes, in first-seen order.
 */
function mergeBreaks(breaks: string[]): string[] {
	const counts = new Map<string, number>();
	for (const b of breaks) counts.set(b, (counts.get(b) ?? 0) + 1);
	return [...counts].map(([b, n]) => {
		if (n === 1) return b;
		// "1 gp into 10 sp" → ["1", "gp", "into", "10", "sp"]
		const [, from, , each, to] = b.split(" ");
		return `${n} ${from} into ${n * Number(each)} ${to}`;
	});
}

/**
 * Writes coins as text, most valuable first, skipping zeros ("12 gp 5 sp").
 *
 * @param purse - The coins.
 * @param separator - Between coins.
 * @returns The text, or "nothing" for an empty purse.
 */
export function coinsText(purse: Purse, separator = " "): string {
	const parts = COINS.filter((c) => purse[c] > 0).map((c) => `${purse[c]} ${c}`);
	return parts.length ? parts.join(separator) : "nothing";
}

/**
 * A purse's value in gold, for the "≈ 67.38 gp in all" line.
 *
 * @param purse - The coins.
 * @returns The value, with two decimals unless it's whole ("67.38 gp", "12 gp").
 */
export function goldText(purse: Purse): string {
	const gp = purseValue(purse) / 100;
	return `${Number.isInteger(gp) ? gp : gp.toFixed(2)} gp`;
}

/**
 * How much the coins weigh.
 *
 * @param purse - The coins.
 * @returns Pounds (50 coins = 1 lb).
 */
export function coinWeight(purse: Purse): number {
	return COINS.reduce((n, c) => n + purse[c], 0) / COINS_PER_POUND;
}

/**
 * Reads an item's stored cost (gold pieces as a decimal string, e.g. "2.00" or "0.05").
 *
 * @param cost - The stored cost.
 * @returns Value in copper pieces; 0 when missing or not a number.
 */
export function costToCp(cost: string | null | undefined): number {
	const gp = Number.parseFloat(cost ?? "");
	return Number.isFinite(gp) && gp > 0 ? Math.round(gp * 100) : 0;
}

/**
 * Writes a price in the biggest coin it divides into evenly ("50 gp", "5 sp", "2 cp").
 *
 * @param cp - Value in copper pieces.
 * @returns The text; "—" for no value.
 */
export function priceText(cp: number): string {
	if (cp <= 0) return "—";
	if (cp % 100 === 0) return `${cp / 100} gp`;
	if (cp % 10 === 0) return `${cp / 10} sp`;
	return `${cp} cp`;
}

/**
 * The coins that pay a price: the fewest coins worth it.
 *
 * @param cp - Value in copper pieces.
 * @param settings - Money settings (which coins are in use).
 * @returns The coins.
 */
export function priceCoins(cp: number, settings: Pick<MoneySettings, "usePlatinum" | "useElectrum">): Purse {
	return fewestCoins(cp, enabledCoins(settings));
}
