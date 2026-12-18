import type { AbilityKey } from "../types/mechanicalEffects";
import type { AbilityScores, CharacterState } from "../types/character";
import type {
	ResolvedEffects,
	ResolvedProficiency,
	ProficiencyLevel,
} from "./mechanicalEffects";
import { rollD20, type AdvantageState, type D20RollResult } from "./dice";

export const SKILLS: Record<string, AbilityKey> = {
	acrobatics: "DEX",
	animalHandling: "WIS",
	arcana: "INT",
	athletics: "STR",
	deception: "CHA",
	history: "INT",
	insight: "WIS",
	intimidation: "CHA",
	investigation: "INT",
	medicine: "WIS",
	nature: "INT",
	perception: "WIS",
	performance: "CHA",
	persuasion: "CHA",
	religion: "INT",
	sleightOfHand: "DEX",
	stealth: "DEX",
	survival: "WIS",
};

export function abilityModifier(score: number): number {
	return Math.floor((score - 10) / 2);
}

export function proficiencyBonus(characterLevel: number): number {
	return Math.floor((characterLevel - 1) / 4) + 2;
}

export function effectiveAbilityScores(
	base: AbilityScores,
	resolved: ResolvedEffects,
): AbilityScores {
	return {
		STR: base.STR + resolved.abilityBonuses.STR,
		DEX: base.DEX + resolved.abilityBonuses.DEX,
		CON: base.CON + resolved.abilityBonuses.CON,
		INT: base.INT + resolved.abilityBonuses.INT,
		WIS: base.WIS + resolved.abilityBonuses.WIS,
		CHA: base.CHA + resolved.abilityBonuses.CHA,
	};
}

export function skillAbility(
	skill: string,
	overrides: Record<string, AbilityKey>,
): AbilityKey {
	return overrides[skill] ?? SKILLS[skill] ?? "STR";
}

function profLevelForKey(
	proficiencies: ResolvedProficiency[],
	category: string,
	key: string,
): ProficiencyLevel | null {
	const match = proficiencies.find(
		(p) => p.category === category && p.key === key,
	);
	return match?.level ?? null;
}

function profMultiplier(level: ProficiencyLevel | null): number {
	switch (level) {
		case "expertise":
			return 2;
		case "full":
			return 1;
		case "half":
			return 0.5;
		default:
			return 0;
	}
}

export function skillBonus(
	skill: string,
	scores: AbilityScores,
	characterLevel: number,
	resolved: ResolvedEffects,
	state: Pick<CharacterState, "skillAbilityOverrides">,
): number {
	const ability = skillAbility(skill, state.skillAbilityOverrides);
	const mod = abilityModifier(scores[ability]);
	const prof = proficiencyBonus(characterLevel);
	const profLevel = profLevelForKey(resolved.proficiencies, "skill", skill);
	const profAmount = Math.floor(prof * profMultiplier(profLevel));
	const flatBonus =
		resolved.flatBonuses.skillCheck +
		(resolved.flatBonuses.perSkill[skill] ?? 0);
	return mod + profAmount + flatBonus;
}

export function savingThrowBonus(
	ability: AbilityKey,
	scores: AbilityScores,
	characterLevel: number,
	resolved: ResolvedEffects,
): number {
	const mod = abilityModifier(scores[ability]);
	const prof = proficiencyBonus(characterLevel);
	const profLevel = profLevelForKey(
		resolved.proficiencies,
		"savingThrow",
		ability,
	);
	const profAmount = Math.floor(prof * profMultiplier(profLevel));
	return mod + profAmount + resolved.flatBonuses.savingThrowAll;
}

export function passiveScore(activeBonus: number): number {
	return 10 + activeBonus;
}

export function initiativeBonus(
	scores: AbilityScores,
	resolved: ResolvedEffects,
): number {
	return abilityModifier(scores.DEX) + resolved.flatBonuses.initiative;
}

export interface AbilityCheckResult {
	d20: D20RollResult;
	bonus: number;
	total: number;
}

export function rollAbilityCheck(
	ability: AbilityKey,
	scores: AbilityScores,
	characterLevel: number,
	resolved: ResolvedEffects,
	exhaustionLevel: number,
	advantageState?: AdvantageState,
): AbilityCheckResult {
	const mod = abilityModifier(scores[ability]);
	const d20 = rollD20(advantageState);
	const bonus = mod;
	return { d20, bonus, total: d20.chosen + bonus - exhaustionLevel };
}

export function rollSkillCheck(
	skill: string,
	scores: AbilityScores,
	characterLevel: number,
	resolved: ResolvedEffects,
	state: Pick<CharacterState, "skillAbilityOverrides">,
	exhaustionLevel: number,
	advantageState?: AdvantageState,
): AbilityCheckResult {
	const bonus = skillBonus(skill, scores, characterLevel, resolved, state);
	const d20 = rollD20(advantageState);
	return { d20, bonus, total: d20.chosen + bonus - exhaustionLevel };
}

export function rollSavingThrow(
	ability: AbilityKey,
	scores: AbilityScores,
	characterLevel: number,
	resolved: ResolvedEffects,
	exhaustionLevel: number,
	advantageState?: AdvantageState,
): AbilityCheckResult {
	const bonus = savingThrowBonus(ability, scores, characterLevel, resolved);
	const d20 = rollD20(advantageState);
	return { d20, bonus, total: d20.chosen + bonus - exhaustionLevel };
}

export function rollInitiative(
	scores: AbilityScores,
	resolved: ResolvedEffects,
	exhaustionLevel: number,
	advantageState?: AdvantageState,
): AbilityCheckResult {
	const bonus = initiativeBonus(scores, resolved);
	const d20 = rollD20(advantageState);
	return { d20, bonus, total: d20.chosen + bonus - exhaustionLevel };
}
