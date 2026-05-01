/**
 * TypeScript interfaces for all user-facing content entities (classes, races,
 * spells, items, etc.). These define the schema that both the official SRD seed
 * JSONs and user-uploaded homebrew JSONs must conform to.
 *
 * The `source` field on every entity distinguishes official from homebrew content.
 * The engine never checks `source` — it treats all content identically.
 */

/** Every content entity extends this base. */
export interface ContentBase {
	id: string;
	name: string;
	source: string;
	/** Optional user-facing description or flavor text. */
	description?: string;
}

/** A character class (Fighter, Wizard, etc.) or user-created custom class. */
export interface ClassDefinition extends ContentBase {
	hitDie: number;
	primaryAbility: string[];
	savingThrowProficiencies: string[];
	/** Subclass definitions nested within the parent class. */
	subclasses: SubclassDefinition[];
}

/** A subclass (e.g. Champion for Fighter). Always child of a ClassDefinition. */
export interface SubclassDefinition extends ContentBase {
	parentClassId: string;
}

/** A playable race or species. */
export interface RaceDefinition extends ContentBase {
	traits: string[];
	abilityBonuses: { ability: string; bonus: number }[];
	speed: number;
	size: "tiny" | "small" | "medium" | "large";
}

/** A character background. */
export interface BackgroundDefinition extends ContentBase {
	skillProficiencies: string[];
	toolProficiencies: string[];
	languages: number;
	equipment: string[];
}

/** A feat available during character creation or level-up. */
export interface FeatDefinition extends ContentBase {
	prerequisite?: string;
	effects: string[];
}

/** A spell from any class list. */
export interface SpellDefinition extends ContentBase {
	level: number;
	school: string;
	castingTime: string;
	range: string;
	components: string[];
	duration: string;
	ritual: boolean;
	concentration: boolean;
	classes: string[];
}

/** A generic item. Weapon, Armor, and MagicItem extend this. */
export interface ItemDefinition extends ContentBase {
	weight: number;
	cost: { amount: number; currency: string };
	type: "weapon" | "armor" | "gear" | "consumable" | "magicItem" | "container";
}

/** A weapon with attack and damage properties. */
export interface WeaponDefinition extends ItemDefinition {
	type: "weapon";
	damageDice: string;
	damageType: string;
	properties: string[];
	range?: { normal: number; long: number };
}

/** Armor with AC calculation rules. */
export interface ArmorDefinition extends ItemDefinition {
	type: "armor";
	baseAc: number;
	armorType: "light" | "medium" | "heavy" | "shield";
	stealthDisadvantage: boolean;
	maxDexBonus?: number;
}

/** A magic item with optional attunement requirement. */
export interface MagicItemDefinition extends ItemDefinition {
	type: "magicItem";
	requiresAttunement: boolean;
	charges?: number;
	rechargeOn?: string;
	rarity:
		| "common"
		| "uncommon"
		| "rare"
		| "veryRare"
		| "legendary"
		| "artifact";
}

/** A monster stat block. Used by DM mode (Phase 15). */
export interface MonsterDefinition extends ContentBase {
	cr: number;
	size: string;
	type: string;
	hitDice: string;
	speeds: { type: string; feet: number }[];
	abilityScores: Record<string, number>;
	actions: { name: string; description: string }[];
}

/** A condition (Prone, Paralyzed, etc.) with its mechanical effects. */
export interface ConditionDefinition extends ContentBase {
	effects: string[];
}
