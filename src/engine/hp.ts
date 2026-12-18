import type { CharacterHpRoll, CharacterState } from "../types/character";
import type { ResolvedEffects } from "./mechanicalEffects";

export function maxHp(
	hpRolls: CharacterHpRoll[],
	resolved: ResolvedEffects,
): number {
	const base = hpRolls.reduce(
		(sum, r) => sum + r.rollValue + r.conModifierSnapshot,
		0,
	);
	return Math.max(1, base + resolved.flatBonuses.maxHp);
}

export interface DamageResult {
	currentHp: number;
	tempHp: number;
	isUnconscious: boolean;
	isInstantDeath: boolean;
}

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

export interface HealResult {
	currentHp: number;
}

export function applyHealing(
	currentHp: number,
	healing: number,
	maxHpValue: number,
): HealResult {
	return { currentHp: Math.min(currentHp + healing, maxHpValue) };
}

export function applyTempHp(currentTempHp: number, newTempHp: number): number {
	return Math.max(currentTempHp, newTempHp);
}

export function hpPercentage(currentHp: number, maxHpValue: number): number {
	if (maxHpValue <= 0) return 0;
	return Math.round((currentHp / maxHpValue) * 100);
}

export type HpStatus =
	| "healthy"
	| "bloodied"
	| "critical"
	| "unconscious"
	| "dead";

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

export function hitDiceRemaining(
	totalHitDice: number,
	hitDiceUsed: number,
): number {
	return Math.max(0, totalHitDice - hitDiceUsed);
}

export function hitDiceRegainedOnLongRest(totalHitDice: number): number {
	return Math.max(1, Math.floor(totalHitDice / 2));
}
