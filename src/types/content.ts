/**
 * TypeScript interfaces for all content entities (classes, races, spells, items, etc.).
 * These mirror the content tables in schemaSql.ts.
 *
 * Developer decided to adopt DatabaseApp's content schema wholesale with
 * Heroes-specific additions (casterType, spellcastingAbility on classes).
 *
 * Design authority: Consolidated Design Reference §2.2
 */

import type { MechanicalEffect } from "./mechanicalEffects";

export interface ContentSource {
	id: string;
	name: string;
	importedAt: number;
	isDeletable: boolean;
}

export interface ContentFeature {
	id: string;
	sourceId: string;
	name: string;
	featureType: string;
	prerequisite: string | null;
	mechanicalEffects: MechanicalEffect[] | null;
	description: string | null;
	extraData: string | null;
}

export interface ContentAction {
	id: string;
	sourceId: string;
	name: string;
	actionEconomy: string;
	attackBonus: number | null;
	saveDc: number | null;
	saveAbility: string | null;
	damageDice: string | null;
	damageType: string | null;
	range: string | null;
	areaOfEffect: string | null;
	description: string | null;
	extraData: string | null;
}

export type CasterType = "FULL" | "HALF" | "THIRD" | "NONE";

export interface ContentClass {
	id: string;
	sourceId: string;
	name: string;
	hitDie: number;
	primaryAbility: string;
	savingThrowProficiencies: string;
	casterType: CasterType | null;
	spellcastingAbility: string | null;
	progression: string;
	description: string | null;
	extraData: string | null;
}

export interface ContentSubclass {
	id: string;
	sourceId: string;
	classId: string;
	name: string;
	progression: string;
	description: string | null;
	extraData: string | null;
}

export interface ContentRace {
	id: string;
	sourceId: string;
	name: string;
	size: string;
	speed: number;
	featureIds: string;
	traits: string | null;
	progression: string;
	description: string | null;
	extraData: string | null;
}

export interface ContentBackground {
	id: string;
	sourceId: string;
	name: string;
	skillProficiencies: string;
	toolProficiencies: string;
	languages: number;
	equipment: string;
	featureIds: string;
	description: string | null;
	extraData: string | null;
}

export interface ContentSpell {
	id: string;
	sourceId: string;
	name: string;
	level: number;
	school: string;
	castingTime: string;
	range: string;
	duration: string;
	concentration: boolean;
	ritual: boolean;
	components: string;
	classes: string;
	description: string | null;
	extraData: string | null;
}

/**
 * Single unified item type. Developer decided to fold the legacy separate
 * MagicItemDefinition into this — requiresAttunement, charges, rechargeOn,
 * and rarity fields distinguish magic items from mundane ones.
 */
export interface ContentItem {
	id: string;
	sourceId: string;
	name: string;
	type: string;
	weight: number;
	cost: string;
	featureIds: string | null;
	actionIds: string | null;
	damageDice: string | null;
	damageType: string | null;
	weaponProperties: string | null;
	weaponRange: string | null;
	baseAc: number | null;
	armorType: string | null;
	stealthDisadvantage: boolean | null;
	maxDexBonus: number | null;
	requiresAttunement: boolean | null;
	charges: number | null;
	rechargeOn: string | null;
	rarity: string | null;
	description: string | null;
	extraData: string | null;
}

export interface ContentMonster {
	id: string;
	sourceId: string;
	name: string;
	cr: number;
	size: string;
	type: string;
	ac: number;
	acType: string | null;
	hitDice: string;
	proficiencyBonus: number;
	speeds: string;
	abilityScores: string;
	savingThrows: string | null;
	skillProficiencies: string | null;
	resistances: string | null;
	immunities: string | null;
	vulnerabilities: string | null;
	conditionImmunities: string | null;
	senses: string;
	languages: string;
	legendaryResistances: number;
	featureIds: string | null;
	actionIds: string | null;
	bonusActionIds: string | null;
	reactionIds: string | null;
	legendaryActionIds: string | null;
	description: string | null;
	extraData: string | null;
}

/** A standard skill's rules row (what it is used for), from Open5e /v2/skills/. */
export interface ContentSkill {
	/** Open5e key, kebab case ("animal-handling"). */
	id: string;
	sourceId: string;
	name: string;
	/** Usual ability, upper case ("WIS"). */
	ability: string;
	description: string | null;
	extraData: string | null;
}

export interface ContentCondition {
	/** When the player deleted it from the Compendium; null or missing when they didn't. Only from getAll's withDeleted. */
	deletedAt?: number | null;
	id: string;
	sourceId: string;
	name: string;
	featureIds: string;
	description: string | null;
	extraData: string | null;
}
