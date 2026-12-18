import type { AbilityScores, CharacterState } from "../types/character";
import type { AbilityKey } from "../types/mechanicalEffects";
import type { ResolvedEffects } from "./mechanicalEffects";
import { abilityModifier, proficiencyBonus } from "./abilities";
import { rollD20, type AdvantageState, type D20RollResult } from "./dice";

export interface ActionEconomyState {
	actionUsed: boolean;
	bonusActionUsed: boolean;
	reactionUsed: boolean;
	actionSurgeAvailable: boolean;
}

export function newTurnEconomy(hasActionSurge: boolean): ActionEconomyState {
	return {
		actionUsed: false,
		bonusActionUsed: false,
		reactionUsed: false,
		actionSurgeAvailable: hasActionSurge,
	};
}

export function useAction(state: ActionEconomyState): ActionEconomyState {
	return { ...state, actionUsed: true };
}

export function useBonusAction(state: ActionEconomyState): ActionEconomyState {
	return { ...state, bonusActionUsed: true };
}

export function useReaction(state: ActionEconomyState): ActionEconomyState {
	return { ...state, reactionUsed: true };
}

export function useActionSurge(state: ActionEconomyState): ActionEconomyState {
	if (!state.actionSurgeAvailable) return state;
	return { ...state, actionUsed: false, actionSurgeAvailable: false };
}

export interface AttackRollResult {
	d20: D20RollResult;
	modifier: number;
	total: number;
	isCrit: boolean;
	isCritMiss: boolean;
}

export function rollAttack(
	abilityScore: number,
	characterLevel: number,
	isProficient: boolean,
	resolved: ResolvedEffects,
	exhaustionLevel: number,
	advantageState?: AdvantageState,
	extraBonus?: number,
): AttackRollResult {
	const d20 = rollD20(advantageState);
	const mod = abilityModifier(abilityScore);
	const prof = isProficient ? proficiencyBonus(characterLevel) : 0;
	const flatBonus = resolved.flatBonuses.attackRoll;
	const modifier = mod + prof + flatBonus + (extraBonus ?? 0);
	const total = d20.chosen + modifier - exhaustionLevel;
	return {
		d20,
		modifier,
		total,
		isCrit: d20.chosen === 20,
		isCritMiss: d20.chosen === 1,
	};
}

export function deathSavingThrow(
	exhaustionLevel: number,
	advantageState?: AdvantageState,
): {
	d20: D20RollResult;
	total: number;
	isSuccess: boolean;
	isCritSuccess: boolean;
	isCritFail: boolean;
} {
	const d20 = rollD20(advantageState);
	const total = d20.chosen - exhaustionLevel;
	return {
		d20,
		total,
		isSuccess: total >= 10,
		isCritSuccess: d20.chosen === 20,
		isCritFail: d20.chosen === 1,
	};
}

export interface DeathSaveState {
	successes: number;
	failures: number;
	isStabilized: boolean;
	isDead: boolean;
}

export function applyDeathSave(
	current: Pick<CharacterState, "deathSaveSuccesses" | "deathSaveFailures">,
	isSuccess: boolean,
	isCritSuccess: boolean,
	isCritFail: boolean,
): DeathSaveState {
	let successes = current.deathSaveSuccesses;
	let failures = current.deathSaveFailures;

	if (isCritSuccess) {
		return { successes: 0, failures: 0, isStabilized: false, isDead: false };
	}

	if (isCritFail) {
		failures += 2;
	} else if (isSuccess) {
		successes += 1;
	} else {
		failures += 1;
	}

	return {
		successes: Math.min(successes, 3),
		failures: Math.min(failures, 3),
		isStabilized: successes >= 3,
		isDead: failures >= 3,
	};
}

export function resetDeathSaves(): Pick<
	CharacterState,
	"deathSaveSuccesses" | "deathSaveFailures"
> {
	return { deathSaveSuccesses: 0, deathSaveFailures: 0 };
}

export function computeAC(
	scores: AbilityScores,
	resolved: ResolvedEffects,
	isWearingArmor: boolean,
): number {
	if (resolved.ac.baseFormula && (!resolved.ac.requiresUnarmored || !isWearingArmor)) {
		return resolved.ac.baseAmount + resolved.ac.bonuses;
	}
	const baseAc = 10 + abilityModifier(scores.DEX);
	return baseAc + resolved.ac.bonuses;
}
