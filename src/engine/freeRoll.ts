/**
 * The dice roller's free rolls (docs/UI_DESIGN.md, "HP, rests, combat and
 * dice → Dice roller"): a count per die size and a modifier, written as an
 * expression ("2d6 + 1d8 + 3") and rolled. Advantage and disadvantage apply to
 * d20s only: each d20 is rolled twice and the higher (or lower) is kept.
 * Pure apart from the die roller passed in.
 */

import type { AdvantageState } from "./dice";
import { rollDie } from "./dice";

/** Die sizes on the roller, in button order. */
export const DIE_SIZES = [4, 6, 8, 10, 12, 20, 100] as const;

/** A die size on the roller. */
export type DieSize = (typeof DIE_SIZES)[number];

/** How many of each die to roll; missing sizes count as 0. */
export type DiceCounts = Partial<Record<DieSize, number>>;

/** A saved roll ("Sneak attack 3d6"), kept per character. */
export interface DicePreset {
	name: string;
	counts: DiceCounts;
	modifier: number;
	advantage: AdvantageState;
}

/** The dice rolled for one size. */
export interface DieGroup {
	sides: DieSize;
	/** The kept value of each die. */
	kept: number[];
	/** For d20s with advantage or disadvantage: both rolls of each die. */
	pairs?: [number, number][];
}

/** A free roll's result. */
export interface FreeRollResult {
	expression: string;
	groups: DieGroup[];
	modifier: number;
	total: number;
	/** Advantage or disadvantage, when it applied (there were d20s). */
	advantage: AdvantageState;
}

/**
 * Writes the expression for counts and a modifier ("2d6 + 1d8 − 2").
 *
 * @param counts - Dice per size.
 * @param modifier - Flat modifier.
 * @returns The expression; "" when there are no dice and no modifier.
 */
export function diceExpression(counts: DiceCounts, modifier: number): string {
	const dice = DIE_SIZES.filter((s) => (counts[s] ?? 0) > 0).map((s) => `${counts[s]}d${s}`);
	let text = dice.join(" + ");
	if (modifier) text = text ? `${text} ${modifier > 0 ? "+" : "−"} ${Math.abs(modifier)}` : String(modifier);
	return text;
}

/**
 * Adds or removes one die of a size (never below 0, at most 99).
 *
 * @param counts - Dice per size.
 * @param sides - The size.
 * @param delta - +1 or −1.
 * @returns The new counts.
 */
export function changeCount(counts: DiceCounts, sides: DieSize, delta: number): DiceCounts {
	const n = Math.max(0, Math.min(99, (counts[sides] ?? 0) + delta));
	const next = { ...counts };
	if (n) next[sides] = n;
	else delete next[sides];
	return next;
}

/**
 * Whether there are any dice to roll.
 *
 * @param counts - Dice per size.
 * @returns True with at least one die.
 */
export function hasDice(counts: DiceCounts): boolean {
	return DIE_SIZES.some((s) => (counts[s] ?? 0) > 0);
}

/**
 * Rolls the dice.
 *
 * @param counts - Dice per size.
 * @param modifier - Flat modifier.
 * @param advantage - Advantage or disadvantage for d20s, or null.
 * @param roll - The die roller (for tests); defaults to a random roll.
 * @returns The result.
 */
export function rollFree(
	counts: DiceCounts,
	modifier: number,
	advantage: AdvantageState,
	roll: (sides: number) => number = rollDie,
): FreeRollResult {
	const groups: DieGroup[] = [];
	for (const sides of DIE_SIZES) {
		const n = counts[sides] ?? 0;
		if (!n) continue;
		if (sides === 20 && advantage) {
			const pairs = Array.from({ length: n }, () => [roll(20), roll(20)] as [number, number]);
			const kept = pairs.map(([a, b]) => (advantage === "advantage" ? Math.max(a, b) : Math.min(a, b)));
			groups.push({ sides, kept, pairs });
		} else {
			groups.push({ sides, kept: Array.from({ length: n }, () => roll(sides)) });
		}
	}
	const total = groups.reduce((sum, g) => sum + g.kept.reduce((a, b) => a + b, 0), 0) + modifier;
	return {
		expression: diceExpression(counts, modifier),
		groups,
		modifier,
		total,
		advantage: advantage && (counts[20] ?? 0) > 0 ? advantage : null,
	};
}

/**
 * Reads saved presets, dropping anything malformed.
 *
 * @param raw - The stored value.
 * @returns The presets.
 */
export function toPresets(raw: unknown): DicePreset[] {
	if (!Array.isArray(raw)) return [];
	const out: DicePreset[] = [];
	for (const p of raw) {
		if (!p || typeof p !== "object") continue;
		const { name, counts, modifier, advantage } = p as Record<string, unknown>;
		if (typeof name !== "string" || !name.trim() || !counts || typeof counts !== "object") continue;
		const clean: DiceCounts = {};
		for (const s of DIE_SIZES) {
			const n = (counts as Record<string, unknown>)[s];
			if (typeof n === "number" && n > 0) clean[s] = Math.min(99, Math.floor(n));
		}
		out.push({
			name: name.trim(),
			counts: clean,
			modifier: typeof modifier === "number" ? Math.trunc(modifier) : 0,
			advantage: advantage === "advantage" || advantage === "disadvantage" ? advantage : null,
		});
	}
	return out;
}
