import type {
	AbilityKey,
	MechanicalEffect,
	AbilityScoreBonusEffect,
	ProficiencyGrantEffect,
	SpeedModifierEffect,
	FlatBonusEffect,
	DamageResistanceEffect,
	ACEffect,
	SenseGrantEffect,
	ResourceGrantEffect,
} from "../types/mechanicalEffects";
import { proficiencyBonus } from "./abilities";

// ─── Resolved output types ──────────────────────────────────────────────────

export interface ResolvedAbilityBonuses {
	STR: number;
	DEX: number;
	CON: number;
	INT: number;
	WIS: number;
	CHA: number;
}

/** An increase of a score that stops at a maximum (Primal Champion: 4, up to 25). */
export interface ScoreIncrease {
	ability: AbilityKey;
	amount: number;
	max: number;
}

export type ProficiencyLevel = "half" | "full" | "expertise";

export interface ResolvedProficiency {
	key: string;
	category: ProficiencyGrantEffect["category"];
	level: ProficiencyLevel;
}

export interface ResolvedSpeeds {
	walk: number;
	fly: number;
	swim: number;
	climb: number;
	burrow: number;
}

/**
 * A movement mode's speed effects kept apart: the highest speed a feature
 * sets (null when none does) and the total added. ResolvedSpeeds combines
 * them from a base of 0; the sheet combines them with the species' speed.
 */
export interface ResolvedSpeedModifier {
	set: number | null;
	add: number;
	/** The mode is at least as fast as walking (a Ranger's climb and swim speeds). */
	equalsWalk?: boolean;
}

export interface ResolvedFlatBonuses {
	maxHp: number;
	initiative: number;
	savingThrowAll: number;
	skillCheck: number;
	attackRoll: number;
	damageRoll: number;
	carryCapacity: number;
	attunementSlots: number;
	perSkill: Record<string, number>;
}

export type ResistanceLevel = "resistance" | "immunity" | "vulnerability";

/** One way a feature sets the armor class. */
export interface AcFormula {
	formula: string;
	amount: number;
	/** Abilities whose modifiers are added to the amount. */
	abilities: AbilityKey[];
	requiresUnarmored: boolean;
	requiresNoShield: boolean;
}

/** Armor class from features. Which formula is best depends on the scores and what's worn, so the sheet picks it. */
export interface ResolvedAC {
	formulas: AcFormula[];
	bonuses: number;
	/** Bonuses that only count while wearing armor. */
	armorBonuses: number;
}

/** A walking speed bonus that depends on what's worn. */
export interface ConditionalSpeed {
	amount: number;
	condition: NonNullable<SpeedModifierEffect["condition"]>;
}

export interface ResolvedSenses {
	darkvision: number;
	blindsight: number;
	tremorsense: number;
	truesight: number;
}

export interface ResolvedResource {
	resourceKey: string;
	displayName: string;
	maxFormula: string;
	resetOn: "shortRest" | "longRest" | "dawn" | "never";
	scaling: { level: number; max: number }[] | undefined;
}

export interface ResolvedEffects {
	abilityBonuses: ResolvedAbilityBonuses;
	/** Increases with a maximum, which depend on the score they're added to; not in the bonuses above. */
	scoreIncreases: ScoreIncrease[];
	proficiencies: ResolvedProficiency[];
	speeds: ResolvedSpeeds;
	/** Set and added speed per movement mode, before combining with the species' speed. */
	speedModifiers: Record<keyof ResolvedSpeeds, ResolvedSpeedModifier>;
	/** Walking speed bonuses that some armor or a shield switches off; not in the two above. */
	conditionalSpeeds: ConditionalSpeed[];
	flatBonuses: ResolvedFlatBonuses;
	damageResistances: Record<string, ResistanceLevel>;
	ac: ResolvedAC;
	senses: ResolvedSenses;
	resources: ResolvedResource[];
	customDescriptions: string[];
}

/** The conditions the sheet can check. Older imports could save any text here, which never stopped the bonus. */
const SPEED_CONDITIONS = new Set<string | undefined>(["noArmor", "noArmorOrShield", "noHeavyArmor"]);

// ─── Resolution ─────────────────────────────────────────────────────────────

export function resolveMechanicalEffects(
	effects: MechanicalEffect[],
	characterLevel: number,
): ResolvedEffects {
	const result: ResolvedEffects = {
		abilityBonuses: { STR: 0, DEX: 0, CON: 0, INT: 0, WIS: 0, CHA: 0 },
		scoreIncreases: [],
		proficiencies: [],
		speeds: { walk: 0, fly: 0, swim: 0, climb: 0, burrow: 0 },
		speedModifiers: {
			walk: { set: null, add: 0 },
			fly: { set: null, add: 0 },
			swim: { set: null, add: 0 },
			climb: { set: null, add: 0 },
			burrow: { set: null, add: 0 },
		},
		conditionalSpeeds: [],
		flatBonuses: {
			maxHp: 0,
			initiative: 0,
			savingThrowAll: 0,
			skillCheck: 0,
			attackRoll: 0,
			damageRoll: 0,
			carryCapacity: 0,
			attunementSlots: 0,
			perSkill: {},
		},
		damageResistances: {},
		ac: { formulas: [], bonuses: 0, armorBonuses: 0 },
		senses: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0 },
		resources: [],
		customDescriptions: [],
	};

	const speedSets: Record<string, number[]> = {};
	const speedAdds: Record<string, number[]> = {};
	const senseSets: Record<string, number[]> = {};
	const senseAdds: Record<string, number[]> = {};
	const profMap = new Map<string, ProficiencyLevel>();

	for (const effect of effects) {
		switch (effect.type) {
			case "AbilityScoreBonus":
				if (effect.max !== undefined && effect.ability !== "CHOICE") result.scoreIncreases.push({ ability: effect.ability, amount: effect.amount, max: effect.max });
				else resolveAbilityBonus(result.abilityBonuses, effect);
				break;
			case "ProficiencyGrant":
				resolveProficiency(profMap, effect);
				break;
			case "SpeedModifier":
				if (effect.equalsWalk) result.speedModifiers[effect.mode].equalsWalk = true;
				else if (SPEED_CONDITIONS.has(effect.condition) && effect.mode === "walk" && effect.operation === "add") {
					result.conditionalSpeeds.push({ amount: effect.amount, condition: effect.condition! });
				} else resolveSpeed(speedSets, speedAdds, effect);
				break;
			case "FlatBonus":
				resolveFlatBonus(result.flatBonuses, effect, characterLevel);
				break;
			case "DamageResistance":
				resolveDamageResistance(result.damageResistances, effect);
				break;
			case "AC":
				resolveAC(result.ac, effect);
				break;
			case "SenseGrant":
				resolveSense(senseSets, senseAdds, effect);
				break;
			case "ResourceGrant":
				resolveResource(result.resources, effect);
				break;
			case "Custom":
				result.customDescriptions.push(effect.description);
				break;
		}
	}

	result.proficiencies = Array.from(profMap.entries()).map(([key, level]) => {
		const parts = key.split("::");
		return {
			key: parts[1],
			category: parts[0] as ProficiencyGrantEffect["category"],
			level,
		};
	});

	for (const mode of ["walk", "fly", "swim", "climb", "burrow"] as const) {
		const sets = speedSets[mode] ?? [];
		const adds = speedAdds[mode] ?? [];
		const base = sets.length > 0 ? Math.max(...sets) : 0;
		const add = adds.reduce((a, b) => a + b, 0);
		result.speeds[mode] = base + add;
		result.speedModifiers[mode] = { ...result.speedModifiers[mode], set: sets.length > 0 ? base : null, add };
	}

	for (const sense of ["darkvision", "blindsight", "tremorsense", "truesight"] as const) {
		const sets = senseSets[sense] ?? [];
		const adds = senseAdds[sense] ?? [];
		const base = sets.length > 0 ? Math.max(...sets) : 0;
		result.senses[sense] = base + adds.reduce((a, b) => a + b, 0);
	}

	return result;
}

// ─── Per-type resolvers ─────────────────────────────────────────────────────

function resolveAbilityBonus(
	bonuses: ResolvedAbilityBonuses,
	effect: AbilityScoreBonusEffect,
): void {
	if (effect.ability !== "CHOICE") {
		bonuses[effect.ability] += effect.amount;
	}
}

const PROF_RANK: Record<ProficiencyLevel, number> = {
	half: 0,
	full: 1,
	expertise: 2,
};

function resolveProficiency(
	profMap: Map<string, ProficiencyLevel>,
	effect: ProficiencyGrantEffect,
): void {
	const level = effect.proficiencyLevel ?? "full";
	for (const opt of effect.options) {
		const key = `${effect.category}::${opt}`;
		const existing = profMap.get(key);
		if (!existing || PROF_RANK[level] > PROF_RANK[existing]) {
			profMap.set(key, level);
		}
	}
}

function resolveSpeed(
	sets: Record<string, number[]>,
	adds: Record<string, number[]>,
	effect: SpeedModifierEffect,
): void {
	if (effect.operation === "set") {
		(sets[effect.mode] ??= []).push(effect.amount);
	} else {
		(adds[effect.mode] ??= []).push(effect.amount);
	}
}

/**
 * Adds one flat bonus, worked out for the character's level.
 *
 * @param bonuses - The bonuses so far; changed in place.
 * @param effect - The effect.
 * @param characterLevel - The character's total level.
 */
function resolveFlatBonus(
	bonuses: ResolvedFlatBonuses,
	effect: FlatBonusEffect,
	characterLevel: number,
): void {
	const amount = (effect.perLevel ? effect.amount * characterLevel : effect.amount) + (effect.proficiency ? proficiencyBonus(characterLevel) : 0);
	if (effect.skillKey) {
		bonuses.perSkill[effect.skillKey] =
			(bonuses.perSkill[effect.skillKey] ?? 0) + amount;
	} else {
		bonuses[effect.target] += amount;
	}
}

function resolveDamageResistance(
	resistances: Record<string, ResistanceLevel>,
	effect: DamageResistanceEffect,
): void {
	for (const dt of effect.damageTypes) {
		const existing = resistances[dt];
		if (!existing || effect.level === "immunity") {
			resistances[dt] = effect.level;
		}
	}
}

/**
 * Adds one armor class effect: a formula to choose from, or a bonus.
 *
 * @param ac - The armor class so far; changed in place.
 * @param effect - The effect.
 */
function resolveAC(
	ac: ResolvedAC,
	effect: ACEffect,
): void {
	if (effect.mode === "formula" && effect.formula) {
		ac.formulas.push({
			formula: effect.formula,
			amount: effect.amount ?? 0,
			abilities: effect.abilities ?? [],
			requiresUnarmored: effect.requiresUnarmored ?? false,
			requiresNoShield: effect.requiresNoShield ?? false,
		});
	} else if (effect.mode === "bonus" && effect.amount) {
		if (effect.requiresArmor) ac.armorBonuses += effect.amount;
		else ac.bonuses += effect.amount;
	}
}

function resolveSense(
	sets: Record<string, number[]>,
	adds: Record<string, number[]>,
	effect: SenseGrantEffect,
): void {
	if (effect.operation === "set" || effect.operation === "max") {
		(sets[effect.sense] ??= []).push(effect.range);
	} else {
		(adds[effect.sense] ??= []).push(effect.range);
	}
}

function resolveResource(
	resources: ResolvedResource[],
	effect: ResourceGrantEffect,
): void {
	const existing = resources.find((r) => r.resourceKey === effect.resourceKey);
	if (existing) {
		if (
			effect.scaling &&
			(!existing.scaling || effect.scaling.length > existing.scaling.length)
		) {
			existing.scaling = effect.scaling;
			existing.maxFormula = effect.maxFormula;
		}
	} else {
		resources.push({
			resourceKey: effect.resourceKey,
			displayName: effect.displayName,
			maxFormula: effect.maxFormula,
			resetOn: effect.resetOn,
			scaling: effect.scaling,
		});
	}
}
