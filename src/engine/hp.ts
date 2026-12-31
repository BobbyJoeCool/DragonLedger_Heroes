/**
 * Hit point rules: maximum HP, damage through Temp HP, healing, status bands,
 * hit dice, damage types and the Hit points popup's changes. Pure functions.
 */

import type { CharacterHpRoll, CharacterState } from "../types/character";
import type { ResolvedEffects } from "./mechanicalEffects";

/** The 13 damage types. */
export const DAMAGE_TYPES = [
	"acid",
	"bludgeoning",
	"cold",
	"fire",
	"force",
	"lightning",
	"necrotic",
	"piercing",
	"poison",
	"psychic",
	"radiant",
	"slashing",
	"thunder",
] as const;

/**
 * One level's hit points: its roll (or fixed value) plus the Constitution
 * modifier, at least 1 (2024 rules: a level never adds less than 1 HP).
 *
 * @param rollValue - The die result or fixed value for that level.
 * @param conMod - The character's Constitution modifier now.
 * @returns The level's hit points.
 */
export function levelHp(rollValue: number, conMod: number): number {
	return Math.max(1, rollValue + conMod);
}

/**
 * Maximum HP from the HP roll records: each level's roll plus the current
 * Constitution modifier (at least 1 a level), plus feature bonuses. The
 * modifier is the current one, not the roll's conModifierSnapshot, so raising
 * Constitution raises every earlier level too, as the rules say.
 *
 * @param hpRolls - One record per character level.
 * @param conMod - The character's Constitution modifier now (effective scores).
 * @param resolved - Resolved feature effects (flatBonuses.maxHp).
 * @returns Maximum HP, at least 1.
 */
export function maxHp(
	hpRolls: Pick<CharacterHpRoll, "rollValue">[],
	conMod: number,
	resolved: ResolvedEffects,
): number {
	const base = hpRolls.reduce((sum, r) => sum + levelHp(r.rollValue, conMod), 0);
	return Math.max(1, base + resolved.flatBonuses.maxHp);
}

/**
 * Takes hit points off the HP rolls (or adds them), spread over the levels from the last one
 * back, so the maximum stays the same when something else starts adding more or fewer.
 * No level goes below a roll of 1, or below the 1 HP it always gives.
 *
 * @param hpRolls - One record per level, in order.
 * @param conMod - The Constitution modifier.
 * @param amount - Hit points to take off; below 0, how many to add.
 * @returns The records with the new rolls.
 */
export function shiftHpRolls<T extends Pick<CharacterHpRoll, "rollValue">>(hpRolls: T[], conMod: number, amount: number): T[] {
	const out = hpRolls.map((r) => ({ ...r }));
	// A damaged file can hold a number too big to count with; the caller sees that the total doesn't fit.
	if (!Number.isSafeInteger(amount)) return out;
	/**
	 * How much a level can lose and still count for less each time.
	 *
	 * @param r - The level's record.
	 * @returns The hit points.
	 */
	const room = (r: T) => Math.max(0, Math.min(r.rollValue, r.rollValue + conMod) - 1);
	let left = Math.abs(amount);
	while (left > 0) {
		const open = amount < 0 ? out : out.filter((r) => room(r) > 0);
		if (!open.length) break;
		// An even share for every level at once, then the rest 1 at a time from the last level.
		const share = Math.floor(left / open.length);
		for (const r of [...open].reverse()) {
			const change = Math.min(share || 1, left, amount < 0 ? left : room(r));
			r.rollValue += amount < 0 ? change : -change;
			left -= change;
		}
	}
	return out;
}

/** HP after damage, and whether it knocked the character out or killed them outright. */
export interface DamageResult {
	currentHp: number;
	tempHp: number;
	isUnconscious: boolean;
	isInstantDeath: boolean;
}

/**
 * Applies damage: Temp HP absorbs it first, HP stops at 0. Damage left over
 * at 0 HP that equals the maximum or more is instant death.
 *
 * @param state - Current HP and Temp HP.
 * @param damage - Damage taken.
 * @param maxHpValue - Maximum HP.
 * @returns The new HP and Temp HP, and the unconscious / instant-death flags.
 */
export function applyDamage(
	state: Pick<CharacterState, "currentHp" | "tempHp">,
	damage: number,
	maxHpValue: number,
): DamageResult {
	let remaining = damage;
	let tempHp = state.tempHp;
	let currentHp = state.currentHp;

	if (tempHp > 0) {
		const absorbed = Math.min(tempHp, remaining);
		tempHp -= absorbed;
		remaining -= absorbed;
	}

	currentHp -= remaining;
	const overkill = -currentHp;
	currentHp = Math.max(currentHp, 0);

	const isUnconscious = currentHp === 0;
	const isInstantDeath = overkill >= maxHpValue;

	return { currentHp, tempHp, isUnconscious, isInstantDeath };
}

/** HP after healing. */
export interface HealResult {
	currentHp: number;
}

/**
 * Applies healing, stopping at the maximum.
 *
 * @param currentHp - Current HP.
 * @param healing - HP regained.
 * @param maxHpValue - Maximum HP.
 * @returns The new HP.
 */
export function applyHealing(
	currentHp: number,
	healing: number,
	maxHpValue: number,
): HealResult {
	return { currentHp: Math.min(currentHp + healing, maxHpValue) };
}

/**
 * Gains Temp HP the way most effects do when the player keeps the better
 * value: the larger of current and new (they never add together).
 *
 * @param currentTempHp - Current Temp HP.
 * @param newTempHp - Temp HP gained.
 * @returns Temp HP to keep.
 */
export function applyTempHp(currentTempHp: number, newTempHp: number): number {
	return Math.max(currentTempHp, newTempHp);
}

/**
 * HP as a whole-number percentage of the maximum.
 *
 * @param currentHp - Current HP.
 * @param maxHpValue - Maximum HP.
 * @returns 0–100 (0 when the maximum is 0).
 */
export function hpPercentage(currentHp: number, maxHpValue: number): number {
	if (maxHpValue <= 0) return 0;
	return Math.round((currentHp / maxHpValue) * 100);
}

/** How hurt the character is, for colors and labels. */
export type HpStatus =
	| "healthy"
	| "bloodied"
	| "critical"
	| "unconscious"
	| "dead";

/**
 * Classifies the character's health: dead at Exhaustion 6, unconscious at 0
 * HP, critical at 25% or less, bloodied at 50% or less, otherwise healthy.
 *
 * @param currentHp - Current HP.
 * @param maxHpValue - Maximum HP.
 * @param exhaustionLevel - Exhaustion level.
 * @returns The status.
 */
export function hpStatus(
	currentHp: number,
	maxHpValue: number,
	exhaustionLevel: number,
): HpStatus {
	if (exhaustionLevel >= 6) return "dead";
	if (currentHp <= 0) return "unconscious";
	const pct = hpPercentage(currentHp, maxHpValue);
	if (pct <= 25) return "critical";
	if (pct <= 50) return "bloodied";
	return "healthy";
}

/**
 * Hit dice left after spending.
 *
 * @param totalHitDice - Hit dice the character has.
 * @param hitDiceUsed - Hit dice spent.
 * @returns Dice left, never below 0.
 */
export function hitDiceRemaining(
	totalHitDice: number,
	hitDiceUsed: number,
): number {
	return Math.max(0, totalHitDice - hitDiceUsed);
}

/**
 * Hit dice regained on a long rest. The 2024 rules give all of them back.
 *
 * @param totalHitDice - Hit dice the character has.
 * @returns Dice regained (all of them).
 */
export function hitDiceRegainedOnLongRest(totalHitDice: number): number {
	return Math.max(0, totalHitDice);
}

/** The three things the Hit points popup can do. */
export type HpChangeMode = "damage" | "heal" | "temp";

/**
 * Applies a damage type's resistance, immunity or vulnerability (2024 order:
 * resistance halves rounding down, vulnerability doubles, immunity stops it).
 *
 * @param amount - Damage before adjustment.
 * @param damageType - The damage type ("fire"), or null for untyped damage.
 * @param resistances - Resolved resistances by damage type.
 * @returns The adjusted damage and a note ("Resistant to fire: halved"), or null when nothing applied.
 */
export function adjustForDamageType(
	amount: number,
	damageType: string | null,
	resistances: ResolvedEffects["damageResistances"],
): { amount: number; note: string | null } {
	const level = damageType ? resistances[damageType.toLowerCase()] : undefined;
	if (level === "immunity") return { amount: 0, note: `Immune to ${damageType}` };
	if (level === "resistance") return { amount: Math.floor(amount / 2), note: `Resistant to ${damageType}: halved` };
	if (level === "vulnerability") return { amount: amount * 2, note: `Vulnerable to ${damageType}: doubled` };
	return { amount, note: null };
}

/**
 * Works out HP after a change from the Hit points popup: damage comes off
 * Temp HP first and stops at 0; healing stops at the maximum; Temp HP
 * replaces the current Temp HP (they never stack).
 *
 * @param state - Current HP and Temp HP.
 * @param mode - Damage, heal or temp.
 * @param amount - The amount (already adjusted for damage type).
 * @param maxHpValue - Maximum HP.
 * @returns The new HP and Temp HP.
 */
export function applyHpChange(
	state: Pick<CharacterState, "currentHp" | "tempHp">,
	mode: HpChangeMode,
	amount: number,
	maxHpValue: number,
): { currentHp: number; tempHp: number } {
	const n = Math.max(0, Math.floor(amount));
	if (mode === "damage") {
		const r = applyDamage(state, n, maxHpValue);
		return { currentHp: r.currentHp, tempHp: r.tempHp };
	}
	if (mode === "heal") return { currentHp: applyHealing(state.currentHp, n, maxHpValue).currentHp, tempHp: state.tempHp };
	return { currentHp: state.currentHp, tempHp: n };
}

/**
 * The maximum HP the sheet uses: the override when one is set, otherwise the computed value.
 *
 * @param computed - Maximum HP from HP rolls and features.
 * @param override - A maximum set by hand, or null.
 * @returns The maximum, at least 1.
 */
export function effectiveMaxHp(computed: number, override: number | null | undefined): number {
	return Math.max(1, override ?? computed);
}
