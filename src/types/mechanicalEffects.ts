/**
 * The 9-type mechanical effects system.
 * Developer decided to pull this forward from deferred — all types designed upfront.
 * Effects are stored as JSON arrays on content rows (contentFeatures.mechanicalEffects,
 * nested in contentRaces.traits, etc.) and resolved at runtime by the engine.
 *
 * Design authority: Consolidated Design Reference §3
 */

export type AbilityKey = "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA";

export interface BaseEffect {
	type: string;
	id: string;
}

export interface AbilityScoreBonusEffect extends BaseEffect {
	type: "AbilityScoreBonus";
	ability: AbilityKey | "CHOICE";
	amount: number;
	/** The score it can't go past ("increase by 4, to a maximum of 25"). It counts after every bonus without one. */
	max?: number;
	choiceCount?: number;
}

export interface ProficiencyGrantEffect extends BaseEffect {
	type: "ProficiencyGrant";
	category:
		| "skill"
		| "tool"
		| "weapon"
		| "armor"
		| "savingThrow"
		| "language";
	options: string[];
	count?: number;
	proficiencyLevel?: "half" | "full" | "expertise";
}

export interface SpeedModifierEffect extends BaseEffect {
	type: "SpeedModifier";
	mode: "walk" | "fly" | "swim" | "climb" | "burrow";
	amount: number;
	operation: "set" | "add";
	/** What the character can't wear for it to count. A Monk's speed needs no armor and no shield. */
	condition?: "noArmor" | "noArmorOrShield" | "noHeavyArmor";
	/** The speed is the same as the walking speed, whatever that is now ("a Climb Speed equal to your Speed"); the amount is unused. */
	equalsWalk?: boolean;
}

export interface FlatBonusEffect extends BaseEffect {
	type: "FlatBonus";
	target:
		| "maxHp"
		| "initiative"
		| "savingThrowAll"
		| "skillCheck"
		| "attackRoll"
		| "damageRoll"
		| "carryCapacity"
		| "attunementSlots";
	amount: number;
	perLevel?: boolean;
	/** Adds the proficiency bonus on top of the amount, like the Alert feat, so it grows with the level. */
	proficiency?: boolean;
	skillKey?: string;
}

export interface DamageResistanceEffect extends BaseEffect {
	type: "DamageResistance";
	damageTypes: string[];
	level: "resistance" | "immunity" | "vulnerability";
}

export interface ACEffect extends BaseEffect {
	type: "AC";
	mode: "formula" | "bonus";
	formula?: string;
	amount?: number;
	/** Abilities whose modifiers a formula adds to its amount (Unarmored Defense: 10 with DEX and CON), so it follows the scores. */
	abilities?: AbilityKey[];
	requiresUnarmored?: boolean;
	/** The formula doesn't work with a shield, like a Monk's Unarmored Defense. */
	requiresNoShield?: boolean;
	/** The bonus only counts in armor, like the Defense fighting style. */
	requiresArmor?: boolean;
}

export interface SenseGrantEffect extends BaseEffect {
	type: "SenseGrant";
	sense: "darkvision" | "blindsight" | "tremorsense" | "truesight";
	range: number;
	operation: "set" | "add" | "max";
}

export interface ResourceGrantEffect extends BaseEffect {
	type: "ResourceGrant";
	resourceKey: string;
	displayName: string;
	maxFormula: string;
	resetOn: "shortRest" | "longRest" | "dawn" | "never";
	scaling?: { level: number; max: number }[];
}

export interface CustomEffect extends BaseEffect {
	type: "Custom";
	description: string;
}

export type MechanicalEffect =
	| AbilityScoreBonusEffect
	| ProficiencyGrantEffect
	| SpeedModifierEffect
	| FlatBonusEffect
	| DamageResistanceEffect
	| ACEffect
	| SenseGrantEffect
	| ResourceGrantEffect
	| CustomEffect;
