import type { AbilityKey } from "../types/mechanicalEffects";
import { ABILITY_KEYS, type AbilityScores, type CharacterState, type NumberOverrides, type SkillEntry } from "../types/character";
import { numberKeys } from "./byHand";
import type {
	ResolvedEffects,
	ResolvedProficiency,
	ScoreIncrease,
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

/**
 * The proficiency bonus a character uses: the one set by hand, or the one their level gives.
 *
 * @param characterLevel - The character's total level.
 * @param byHand - The numbers set by hand.
 * @returns The bonus.
 */
export function characterProficiency(characterLevel: number, byHand: NumberOverrides): number {
	return byHand[numberKeys.proficiencyBonus] ?? proficiencyBonus(characterLevel);
}

/**
 * Increases in the order they count: the lowest maximum first. Otherwise a
 * "+4, to a maximum of 24" counted early would leave a "+2, to a maximum of 20" nothing to add.
 *
 * @param increases - The increases, in any order.
 * @returns A new list; equal maximums keep their order.
 */
export function lowestMaximumFirst(increases: readonly ScoreIncrease[]): ScoreIncrease[] {
	return [...increases].sort((a, b) => a.max - b.max);
}

/**
 * Scores with increases that stop at a maximum. A score already past the
 * maximum (from a magic item, say) stays as it is.
 *
 * @param scores - The scores before them.
 * @param increases - The increases.
 * @returns The new scores.
 */
export function withScoreIncreases(scores: AbilityScores, increases: readonly ScoreIncrease[]): AbilityScores {
	const out = { ...scores };
	for (const { ability, amount, max } of lowestMaximumFirst(increases)) out[ability] = Math.max(out[ability], Math.min(max, out[ability] + amount));
	return out;
}

/**
 * The base scores of a character whose final scores already have some
 * increases in them (from another app), so that adding those again gives the same final scores.
 *
 * @param base - The base scores, with the increases in them.
 * @param final - The final scores they make: the base scores with every other bonus.
 * @param increases - The increases.
 * @returns The base scores without them. None is taken below 1, the lowest score there is.
 */
export function withoutScoreIncreases(base: AbilityScores, final: AbilityScores, increases: readonly ScoreIncrease[]): AbilityScores {
	const out = { ...base };
	const left = { ...final };
	// Last one first, since each maximum was for the score as it was at that point.
	for (const { ability, amount, max } of lowestMaximumFirst(increases).reverse()) {
		// Past the maximum an increase adds nothing, so there is nothing to take off.
		if (left[ability] > max) continue;
		left[ability] -= amount;
		out[ability] = Math.max(1, out[ability] - amount);
	}
	return out;
}

/**
 * A character's scores with everything their features add, or as set by hand.
 *
 * @param base - The scores without features.
 * @param resolved - Resolved feature effects, with the numbers set by hand.
 * @returns The scores the sheet uses.
 */
export function effectiveAbilityScores(
	base: AbilityScores,
	resolved: ResolvedEffects,
): AbilityScores {
	// Increases with a maximum come last: the maximum is for the score with everything else in it.
	const worked = withScoreIncreases({
		STR: base.STR + resolved.abilityBonuses.STR,
		DEX: base.DEX + resolved.abilityBonuses.DEX,
		CON: base.CON + resolved.abilityBonuses.CON,
		INT: base.INT + resolved.abilityBonuses.INT,
		WIS: base.WIS + resolved.abilityBonuses.WIS,
		CHA: base.CHA + resolved.abilityBonuses.CHA,
	}, resolved.scoreIncreases);
	// A score set by hand replaces all of it, so everything that follows from the score follows the player's number.
	for (const ability of ABILITY_KEYS) worked[ability] = resolved.byHand[numberKeys.score(ability)] ?? worked[ability];
	return worked;
}

/**
 * The ability a standard skill uses: the one set on its changed-in-place entry, else its usual one.
 *
 * @param skill - Skill key ("intimidation").
 * @param entries - The character's skill entries.
 * @returns The ability key.
 */
export function skillAbility(skill: string, entries: readonly SkillEntry[]): AbilityKey {
	return skillEntryFor(skill, entries)?.ability ?? SKILLS[skill] ?? "STR";
}

/**
 * A standard skill's changed-in-place entry (not a copy), if any.
 *
 * @param skill - Skill key.
 * @param entries - The character's skill entries.
 * @returns The entry, or undefined.
 */
export function skillEntryFor(skill: string, entries: readonly SkillEntry[]): SkillEntry | undefined {
	return entries.find((e) => e.kind === "skill" && e.id === skill);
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
	state: Pick<CharacterState, "skillEntries">,
): number {
	const entry = skillEntryFor(skill, state.skillEntries);
	const ability = skillAbility(skill, state.skillEntries);
	const mod = abilityModifier(scores[ability]);
	const prof = proficiencyBonus(characterLevel);
	const set = entry?.proficiency;
	const profLevel = set ? (set === "none" ? null : set) : profLevelForKey(resolved.proficiencies, "skill", skill);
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
