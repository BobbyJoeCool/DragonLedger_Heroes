/**
 * The mechanical effects system.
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
	/** The amount is the score itself, unless the score is already as high ("Your Strength is 19 while you wear these gauntlets"). */
	atLeast?: boolean;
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
	/** "multiply" is for the walking speed, after everything that adds to it (Haste: 2, Slow: 0.5). By 0 stops every speed ("Your Speed is 0 and can't increase"). */
	operation: "set" | "add" | "multiply";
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
		| "attunementSlots"
		/** Every ability check: plain ones, skills, tools and Initiative. */
		| "abilityCheck"
		| "spellAttack"
		| "spellSaveDc";
	amount: number;
	perLevel?: boolean;
	/** Adds the proficiency bonus on top of the amount, like the Alert feat, so it grows with the level. */
	proficiency?: boolean;
	skillKey?: string;
	/** A bonus to all saving throws that is only for one ability's (Slow: −2 to Dexterity saves). */
	ability?: AbilityKey;
	/** An attack or damage bonus of one weapon only, by inventory entry id (a Longsword +1). */
	weaponId?: string;
	/** An attack or damage bonus for some kinds of weapon only, by name ("longbow", for Bracers of Archery). */
	weapons?: string[];
}

export interface DamageResistanceEffect extends BaseEffect {
	type: "DamageResistance";
	damageTypes: string[];
	level: "resistance" | "immunity" | "vulnerability";
}

export interface ACEffect extends BaseEffect {
	type: "AC";
	/** "minimum" raises a lower total to the amount, whatever it's made of (Barkskin: 17). */
	mode: "formula" | "bonus" | "minimum";
	formula?: string;
	amount?: number;
	/** Abilities whose modifiers a formula adds to its amount (Unarmored Defense: 10 with DEX and CON), so it follows the scores. */
	abilities?: AbilityKey[];
	requiresUnarmored?: boolean;
	/** It doesn't work with a shield, like a Monk's Unarmored Defense or Bracers of Defense. */
	requiresNoShield?: boolean;
	/** The bonus only counts in armor, like the Defense fighting style. */
	requiresArmor?: boolean;
}

export interface SenseGrantEffect extends BaseEffect {
	type: "SenseGrant";
	sense: "darkvision" | "blindsight" | "tremorsense" | "truesight";
	range: number;
	operation: "set" | "add" | "max";
	/** Added to the range the character already has instead, when they have the sense from something else (Goggles of Night). */
	orAdd?: number;
}

export interface ResourceGrantEffect extends BaseEffect {
	type: "ResourceGrant";
	resourceKey: string;
	displayName: string;
	maxFormula: string;
	resetOn: "shortRest" | "longRest" | "dawn" | "never";
	scaling?: { level: number; max: number }[];
}

/** Dice rolled along with other rolls (Bless: 1d4 with attack rolls and saving throws). */
export interface DiceBonusEffect extends BaseEffect {
	type: "DiceBonus";
	/** The rolls it's for. "weaponDamage" is extra damage of its own type. */
	target: "attack" | "save" | "check" | "weaponDamage";
	/** "1d4" */
	dice: string;
	/** The dice are taken off the roll (Bane). */
	subtract?: boolean;
	/** Only checks with this skill (Guidance). */
	skillKey?: string;
	damageType?: string;
}

/** A kind of roll advantage can be for. "d20" is every D20 Test. */
export type AdvantageRoll = "attack" | "check" | "initiative" | "save" | "deathSave" | "d20";

/** Advantage or Disadvantage on the character's own rolls (Cloak of Elvenkind, Poisoned). */
export interface AdvantageEffect extends BaseEffect {
	type: "Advantage";
	state: "advantage" | "disadvantage";
	roll: AdvantageRoll;
	/** Only checks or saves with this ability. */
	ability?: AbilityKey;
	/** Only checks with this skill. */
	skillKey?: string;
	/** What has to be going on for it, in the rules' words ("against spells"). The sheet can't know, so the player says so after rolling. */
	when?: string;
	/** It stops while the character is Incapacitated (Danger Sense). */
	unlessIncapacitated?: boolean;
}

/** Advantage or Disadvantage that others have on attack rolls against the character (Blur, Blinded). */
export interface AttacksAgainstEffect extends BaseEffect {
	type: "AttacksAgainst";
	state: "advantage" | "disadvantage";
	/** Which attacks, in words that follow "Advantage" ("if the attacker is within 5 feet of you"); every attack when missing. */
	when?: string;
}

/** Saving throws that fail whatever is rolled (Paralyzed: Strength and Dexterity). */
export interface SaveFailureEffect extends BaseEffect {
	type: "SaveFailure";
	abilities: AbilityKey[];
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
	| DiceBonusEffect
	| AdvantageEffect
	| AttacksAgainstEffect
	| SaveFailureEffect
	| CustomEffect;
