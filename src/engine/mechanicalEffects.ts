/**
 * Adds up every effect a character has (from features, feats, worn items, active spells and conditions)
 * into what the sheet's calculations use, keeping what gives each part. Pure
 * functions, no side effects.
 */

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
	DiceBonusEffect,
	AdvantageEffect,
	AttacksAgainstEffect,
	SaveFailureEffect,
} from "../types/mechanicalEffects";
import type { NumberOverrides } from "../types/character";
import { characterProficiency, proficiencyBonus } from "./abilities";
import { parseDamageFormula } from "./rolls";

// ─── Sources ────────────────────────────────────────────────────────────────

/** What a change to a number comes from, so the sheet can name it and open it. */
export interface EffectSource {
	kind: "feature" | "item" | "spell" | "condition";
	/**
	 * A feature's key in the Notes pane (its content id, "saved:<row>" or "custom:<row>"). For an item, "item:<entry id>"
	 * when one of its effects gives the number, or its content id for the armor or shield itself.
	 * For a spell, "spell:<active spell's entry id>"; for a condition, "condition:<its content id>".
	 */
	key: string;
	name: string;
	/** Tells apart picks of the same feature ("level 4" for an Ability Score Improvement). */
	detail?: string;
}

/** One effect with what gives it; the source is null when it isn't known. */
export interface EffectWithSource {
	effect: MechanicalEffect;
	source: EffectSource | null;
}

/** What one source adds to one number. */
export interface EffectPart {
	/** The number: "ability:STR", "flat:initiative", "skill:stealth", "save:DEX", "ac", "acInArmor", "speed" or "speedSet". */
	target: string;
	amount: number;
	source: EffectSource;
}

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
	source?: EffectSource;
}

/** A score something sets, for a character whose score is lower (Gauntlets of Ogre Power: Strength 19). */
export interface ScoreMinimum {
	ability: AbilityKey;
	score: number;
	source?: EffectSource;
}

/** An attack or damage bonus that only counts with some weapons. */
export interface WeaponBonus {
	target: "attackRoll" | "damageRoll";
	amount: number;
	/** The one weapon it's for, by inventory entry id. */
	weaponId?: string;
	/** The kinds of weapon it's for, by name in lower case. */
	weapons?: string[];
	source?: EffectSource;
}

/** A minimum for the Armor Class (Barkskin: 17). */
export interface AcMinimum {
	amount: number;
	source?: EffectSource;
}

/** Something the walking speed is multiplied by. */
export interface SpeedFactor {
	factor: number;
	source?: EffectSource;
}

/** Dice rolled along with some rolls. */
export interface DiceBonus extends Pick<DiceBonusEffect, "target" | "dice" | "subtract" | "skillKey" | "damageType"> {
	source?: EffectSource;
}

/** Advantage or Disadvantage on some of the character's rolls. */
export interface RollAdvantage extends Pick<AdvantageEffect, "state" | "roll" | "ability" | "skillKey" | "when" | "unlessIncapacitated"> {
	source?: EffectSource;
}

/** Advantage or Disadvantage on attack rolls against the character. */
export interface AttacksAgainst extends Pick<AttacksAgainstEffect, "state" | "when"> {
	source?: EffectSource;
}

/** Saving throws that fail by themselves. */
export interface SaveFailure extends Pick<SaveFailureEffect, "abilities"> {
	source?: EffectSource;
}

/** A resistance, immunity, vulnerability or sense, with what gives it, for the lines on the sheet. */
export interface ResolvedTrait {
	kind: ResistanceLevel | "sense";
	/** The damage type ("fire") or the sense ("darkvision"). */
	name: string;
	/** A sense's range in feet, as this source gives it. */
	range?: number;
	source: EffectSource;
}

export type ProficiencyLevel = "half" | "full" | "expertise";

export interface ResolvedProficiency {
	key: string;
	category: ProficiencyGrantEffect["category"];
	level: ProficiencyLevel;
	/** The feature that gives it. */
	source?: EffectSource;
	/** The class or background that gives it directly ("Fighter"). */
	from?: string;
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
	/** Every ability check: plain ones, skills, tools and Initiative. */
	abilityCheck: number;
	spellAttack: number;
	spellSaveDc: number;
	perSkill: Record<string, number>;
	/** Bonuses to one ability's saving throws; not in savingThrowAll. */
	perSave: Partial<Record<AbilityKey, number>>;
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
	source?: EffectSource;
}

/** Armor class from features. Which formula is best depends on the scores and what's worn, so the sheet picks it. */
export interface ResolvedAC {
	formulas: AcFormula[];
	bonuses: number;
	/** Bonuses that only count while wearing armor. */
	armorBonuses: number;
	/** Bonuses that only count without armor (Bracers of Defense), and for some without a shield too. */
	unarmoredBonuses: { amount: number; requiresNoShield: boolean; source?: EffectSource }[];
	/** What a lower total is raised to. */
	minimums: AcMinimum[];
}

/** A walking speed bonus that depends on what's worn. */
export interface ConditionalSpeed {
	amount: number;
	condition: NonNullable<SpeedModifierEffect["condition"]>;
	source?: EffectSource;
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
	/** Scores something sets, which only matter when the score is lower without them. */
	scoreMinimums: ScoreMinimum[];
	/** Attack and damage bonuses of single weapons or kinds of weapon; not in the flat bonuses. */
	weaponBonuses: WeaponBonus[];
	proficiencies: ResolvedProficiency[];
	speeds: ResolvedSpeeds;
	/** Set and added speed per movement mode, before combining with the species' speed. */
	speedModifiers: Record<keyof ResolvedSpeeds, ResolvedSpeedModifier>;
	/** Walking speed bonuses that some armor or a shield switches off; not in the two above. */
	conditionalSpeeds: ConditionalSpeed[];
	/** What the walking speed is multiplied by, after everything added to it. */
	speedFactors: SpeedFactor[];
	/** Dice rolled along with attack rolls, saves, checks or weapon damage. */
	diceBonuses: DiceBonus[];
	/** Advantage and Disadvantage on the character's own rolls, the ones for some situations included. */
	advantages: RollAdvantage[];
	/** Advantage and Disadvantage on attack rolls against the character. */
	attacksAgainst: AttacksAgainst[];
	/** Saving throws that fail whatever is rolled. */
	saveFailures: SaveFailure[];
	flatBonuses: ResolvedFlatBonuses;
	damageResistances: Record<string, ResistanceLevel>;
	ac: ResolvedAC;
	senses: ResolvedSenses;
	resources: ResolvedResource[];
	customDescriptions: string[];
	/** What each known source gives of the resistances and senses above. */
	traits: ResolvedTrait[];
	/** What each known source adds to the totals above, for breakdowns. */
	parts: EffectPart[];
	/** Numbers the player set by hand. They travel with the effects so every calculation can end with them. */
	byHand: NumberOverrides;
}

/** The conditions the sheet can check. Older imports could save any text here, which never stopped the bonus. */
const SPEED_CONDITIONS = new Set<string | undefined>(["noArmor", "noArmorOrShield", "noHeavyArmor"]);

// ─── Resolution ─────────────────────────────────────────────────────────────

/**
 * Adds up effects whose sources aren't known or don't matter (previews, imports).
 *
 * @param effects - The effects.
 * @param characterLevel - The character's total level.
 * @param byHand - The numbers the player set by hand.
 * @returns The totals, with no named parts.
 */
export function resolveMechanicalEffects(
	effects: MechanicalEffect[],
	characterLevel: number,
	byHand: NumberOverrides = {},
): ResolvedEffects {
	return resolveSourcedEffects(effects.map((effect) => ({ effect, source: null })), characterLevel, byHand);
}

/**
 * Adds up a character's effects, keeping what each source adds so the sheet can name it.
 *
 * @param effects - The effects that count, with their sources.
 * @param characterLevel - The character's total level.
 * @param byHand - The numbers the player set by hand.
 * @returns The totals and their parts.
 */
export function resolveSourcedEffects(effects: readonly EffectWithSource[], characterLevel: number, byHand: NumberOverrides = {}): ResolvedEffects {
	const proficiency = characterProficiency(characterLevel, byHand);
	const result: ResolvedEffects = {
		abilityBonuses: { STR: 0, DEX: 0, CON: 0, INT: 0, WIS: 0, CHA: 0 },
		scoreIncreases: [],
		scoreMinimums: [],
		weaponBonuses: [],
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
		speedFactors: [],
		diceBonuses: [],
		advantages: [],
		attacksAgainst: [],
		saveFailures: [],
		flatBonuses: {
			maxHp: 0,
			initiative: 0,
			savingThrowAll: 0,
			skillCheck: 0,
			attackRoll: 0,
			damageRoll: 0,
			carryCapacity: 0,
			attunementSlots: 0,
			abilityCheck: 0,
			spellAttack: 0,
			spellSaveDc: 0,
			perSkill: {},
			perSave: {},
		},
		damageResistances: {},
		ac: { formulas: [], bonuses: 0, armorBonuses: 0, unarmoredBonuses: [], minimums: [] },
		senses: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0 },
		resources: [],
		customDescriptions: [],
		traits: [],
		parts: [],
		byHand,
	};
	/**
	 * Notes what a source adds to a number.
	 *
	 * @param source - The source, or null when unknown (then nothing is noted).
	 * @param target - The number, as in {@link EffectPart}.
	 * @param amount - What it adds.
	 */
	const note = (source: EffectSource | null, target: string, amount: number) => {
		if (source && amount) result.parts.push({ target, amount, source });
	};

	const speedSets: Record<string, number[]> = {};
	const speedAdds: Record<string, number[]> = {};
	const senseSets: Record<string, number[]> = {};
	const senseAdds: Record<string, number[]> = {};
	/** Senses that lengthen one the character already has, or give it to a character without. */
	const senseExtends: { sense: SenseGrantEffect["sense"]; range: number; orAdd: number }[] = [];
	const profMap = new Map<string, { level: ProficiencyLevel; source: EffectSource | null }>();

	for (const { effect, source } of effects) {
		const named = source ? { source } : {};
		switch (effect.type) {
			case "AbilityScoreBonus":
				if (effect.atLeast) {
					if (effect.ability !== "CHOICE") result.scoreMinimums.push({ ability: effect.ability, score: effect.amount, ...named });
				} else if (effect.max !== undefined && effect.ability !== "CHOICE") result.scoreIncreases.push({ ability: effect.ability, amount: effect.amount, max: effect.max, ...named });
				else {
					resolveAbilityBonus(result.abilityBonuses, effect);
					if (effect.ability !== "CHOICE") note(source, `ability:${effect.ability}`, effect.amount);
				}
				break;
			case "ProficiencyGrant":
				resolveProficiency(profMap, effect, source);
				break;
			case "SpeedModifier":
				// No amount (so not through note, which skips those): only which source gives a speed besides walking, for the Speed popup.
				if (source && effect.mode !== "walk" && effect.operation !== "multiply") result.parts.push({ target: `mode:${effect.mode}`, amount: 0, source });
				if (effect.operation === "multiply") result.speedFactors.push({ factor: effect.amount, ...named });
				else if (effect.equalsWalk) result.speedModifiers[effect.mode].equalsWalk = true;
				else if (SPEED_CONDITIONS.has(effect.condition) && effect.mode === "walk" && effect.operation === "add") {
					result.conditionalSpeeds.push({ amount: effect.amount, condition: effect.condition!, ...named });
				} else {
					resolveSpeed(speedSets, speedAdds, effect);
					if (effect.mode === "walk") note(source, effect.operation === "set" ? "speedSet" : "speed", effect.amount);
				}
				break;
			case "FlatBonus":
				if ((effect.weaponId !== undefined || effect.weapons) && (effect.target === "attackRoll" || effect.target === "damageRoll")) {
					const { target, weaponId, weapons } = effect;
					result.weaponBonuses.push({ target, amount: flatAmount(effect, characterLevel, proficiency), ...(weaponId === undefined ? {} : { weaponId }), ...(weapons ? { weapons } : {}), ...named });
					break;
				}
				resolveFlatBonus(result.flatBonuses, effect, flatAmount(effect, characterLevel, proficiency));
				note(source, effect.skillKey ? `skill:${effect.skillKey}` : onlySave(effect) ? `save:${effect.ability}` : `flat:${effect.target}`, flatAmount(effect, characterLevel, proficiency));
				break;
			case "DamageResistance":
				resolveDamageResistance(result.damageResistances, effect);
				if (source) result.traits.push(...damageTypesOf(effect).map((name) => ({ kind: effect.level, name, source })));
				break;
			case "AC":
				resolveAC(result.ac, effect, source);
				if (effect.mode === "minimum") result.ac.minimums.push({ amount: effect.amount ?? 0, ...named });
				if (effect.mode === "bonus" && !effect.requiresUnarmored) note(source, effect.requiresArmor ? "acInArmor" : "ac", effect.amount ?? 0);
				break;
			case "SenseGrant":
				if (effect.orAdd !== undefined) senseExtends.push({ sense: effect.sense, range: effect.range, orAdd: effect.orAdd });
				else resolveSense(senseSets, senseAdds, effect);
				if (source) result.traits.push({ kind: "sense", name: effect.sense, range: effect.range, source });
				break;
			case "ResourceGrant":
				resolveResource(result.resources, effect);
				break;
			case "DiceBonus": {
				const { type: _type, id: _id, ...bonus } = effect;
				// An imported file can hold any text here; what isn't dice adds nothing.
				if (!parseDamageFormula(effect.dice)?.dice.length) break;
				result.diceBonuses.push({ ...bonus, ...named });
				break;
			}
			case "Advantage": {
				const { type: _type, id: _id, ...advantage } = effect;
				result.advantages.push({ ...advantage, ...named });
				break;
			}
			case "AttacksAgainst": {
				const { type: _type, id: _id, ...against } = effect;
				result.attacksAgainst.push({ ...against, ...named });
				break;
			}
			case "SaveFailure":
				result.saveFailures.push({ abilities: effect.abilities, ...named });
				break;
			case "Custom":
				result.customDescriptions.push(effect.description);
				break;
		}
	}

	result.proficiencies = Array.from(profMap.entries()).map(([key, { level, source }]) => {
		const parts = key.split("::");
		return {
			key: parts[1],
			category: parts[0] as ProficiencyGrantEffect["category"],
			level,
			...(source ? { source } : {}),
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
		let base = sets.length > 0 ? Math.max(...sets) : 0;
		// Last, since these depend on whether anything else gives the sense.
		for (const e of senseExtends) if (e.sense === sense) base = base > 0 ? base + e.orAdd : e.range;
		result.senses[sense] = base + adds.reduce((a, b) => a + b, 0);
	}

	return result;
}

// ─── Per-type resolvers ─────────────────────────────────────────────────────

/**
 * Adds an increase to its ability score. One the player still has to choose adds nothing.
 *
 * @param bonuses - The increases so far; changed in place.
 * @param effect - The effect.
 */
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

/**
 * Adds the proficiencies one effect gives, keeping the best level of each.
 *
 * @param profMap - The best level so far, and what gives it; changed in place.
 * @param effect - The effect.
 * @param source - What gives it, or null when unknown.
 */
function resolveProficiency(
	profMap: Map<string, { level: ProficiencyLevel; source: EffectSource | null }>,
	effect: ProficiencyGrantEffect,
	source: EffectSource | null,
): void {
	const level = effect.proficiencyLevel ?? "full";
	for (const opt of effect.options) {
		const key = `${effect.category}::${opt}`;
		const existing = profMap.get(key);
		if (!existing || PROF_RANK[level] > PROF_RANK[existing.level]) {
			profMap.set(key, { level, source });
		}
	}
}

/**
 * Files a speed effect under its kind of movement.
 *
 * @param sets - Speeds that are a number of their own; changed in place.
 * @param adds - Feet added to a speed; changed in place.
 * @param effect - The effect.
 */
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
 * What a flat bonus comes to at a level.
 *
 * @param effect - The effect.
 * @param characterLevel - The character's total level.
 * @param proficiency - The proficiency bonus, when the player set it by hand.
 * @returns The amount.
 */
export function flatAmount(effect: FlatBonusEffect, characterLevel: number, proficiency = proficiencyBonus(characterLevel)): number {
	return (effect.perLevel ? effect.amount * characterLevel : effect.amount) + (effect.proficiency ? proficiency : 0);
}

/**
 * Whether a flat bonus is for one ability's saving throws only.
 *
 * @param effect - The effect.
 * @returns True when it is.
 */
function onlySave(effect: FlatBonusEffect): effect is FlatBonusEffect & { ability: AbilityKey } {
	return effect.target === "savingThrowAll" && effect.ability !== undefined;
}

/**
 * Adds one flat bonus.
 *
 * @param bonuses - The bonuses so far; changed in place.
 * @param effect - The effect.
 * @param amount - What it comes to for this character.
 */
function resolveFlatBonus(
	bonuses: ResolvedFlatBonuses,
	effect: FlatBonusEffect,
	amount: number,
): void {
	if (effect.skillKey) {
		bonuses.perSkill[effect.skillKey] =
			(bonuses.perSkill[effect.skillKey] ?? 0) + amount;
	} else if (onlySave(effect)) {
		bonuses.perSave[effect.ability] = (bonuses.perSave[effect.ability] ?? 0) + amount;
	} else {
		bonuses[effect.target] += amount;
	}
}

/**
 * The damage types an effect names. An imported file can have blank ones, which are nothing to show.
 *
 * @param effect - The effect.
 * @returns The types that have a name.
 */
function damageTypesOf(effect: DamageResistanceEffect): string[] {
	return effect.damageTypes.filter((name) => name.trim());
}

/**
 * Adds the damage types of one effect. Immunity replaces anything else for the same type.
 *
 * @param resistances - The damage types so far; changed in place.
 * @param effect - The effect.
 */
function resolveDamageResistance(
	resistances: Record<string, ResistanceLevel>,
	effect: DamageResistanceEffect,
): void {
	for (const dt of damageTypesOf(effect)) {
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
 * @param source - What gives it, or null when unknown.
 */
function resolveAC(
	ac: ResolvedAC,
	effect: ACEffect,
	source: EffectSource | null,
): void {
	if (effect.mode === "formula" && effect.formula) {
		ac.formulas.push({
			formula: effect.formula,
			amount: effect.amount ?? 0,
			abilities: effect.abilities ?? [],
			requiresUnarmored: effect.requiresUnarmored ?? false,
			requiresNoShield: effect.requiresNoShield ?? false,
			...(source ? { source } : {}),
		});
	} else if (effect.mode === "bonus" && effect.amount) {
		if (effect.requiresUnarmored) ac.unarmoredBonuses.push({ amount: effect.amount, requiresNoShield: effect.requiresNoShield ?? false, ...(source ? { source } : {}) });
		else if (effect.requiresArmor) ac.armorBonuses += effect.amount;
		else ac.bonuses += effect.amount;
	}
}

/**
 * Files a sense effect under its sense.
 *
 * @param sets - Ranges that are a number of their own; changed in place.
 * @param adds - Feet added to a range; changed in place.
 * @param effect - The effect.
 */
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

/**
 * Adds a resource pool. A pool two features give is kept once, with the longer table of uses by level.
 *
 * @param resources - The pools so far; changed in place.
 * @param effect - The effect.
 */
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
