/**
 * Short descriptions of what an effect does ("+10 ft Speed without
 * armor"), for the switches that turn them off. Pure functions.
 */

import type { DiceBonusEffect, FlatBonusEffect, MechanicalEffect, SpeedModifierEffect } from "../types/mechanicalEffects";
import { rollWords } from "./advantageText";
import { DAMAGE_TYPES } from "./hp";
import { flatAmount } from "./mechanicalEffects";
import { signed } from "./rolls";
import { ABILITY_NAMES } from "./sheetStats";
import { situationText } from "./situationText";
import { SKILL_NAMES } from "./skills";

const FLAT_NAMES: Record<FlatBonusEffect["target"], string> = {
	maxHp: "maximum HP",
	initiative: "Initiative",
	savingThrowAll: "to all saving throws",
	skillCheck: "to all skills",
	attackRoll: "to attack rolls",
	damageRoll: "to damage rolls",
	carryCapacity: "lb carrying capacity",
	attunementSlots: "attunement slots",
	abilityCheck: "to ability checks",
	spellAttack: "to spell attack rolls",
	spellSaveDc: "to spell save DCs",
};

const SPEED_NAMES: Record<SpeedModifierEffect["mode"], string> = {
	walk: "Speed",
	fly: "Fly speed",
	swim: "Swim speed",
	climb: "Climb speed",
	burrow: "Burrow speed",
};

const SPEED_LIMITS: Record<NonNullable<SpeedModifierEffect["condition"]>, string> = {
	noArmor: " without armor",
	noArmorOrShield: " without armor or a shield",
	noHeavyArmor: " without heavy armor",
};

/** What the dice of a spell like Bless are rolled with. */
const DICE_NAMES: Record<DiceBonusEffect["target"], string> = {
	attack: "to attack rolls",
	save: "to saving throws",
	check: "to ability checks",
	weaponDamage: "damage with weapons",
};

/** Advantage and Disadvantage as the rules write them. */
export const STATE_NAMES = { advantage: "Advantage", disadvantage: "Disadvantage" };

const PROFICIENCY_NAMES = { half: "Half proficiency", full: "Proficiency", expertise: "Expertise" };

/**
 * Says what an effect does.
 *
 * @param effect - The effect.
 * @param level - The character's total level, for amounts that grow with it.
 * @returns The description, without a period.
 */
export function describeEffect(effect: MechanicalEffect, level: number): string {
	switch (effect.type) {
		case "AbilityScoreBonus": {
			const ability = effect.ability === "CHOICE" ? "an ability score" : ABILITY_NAMES[effect.ability];
			if (effect.atLeast) return `${ability} ${effect.amount}, when it's lower`;
			return `${signed(effect.amount)} ${ability}${effect.max === undefined ? "" : `, up to ${effect.max}`}`;
		}
		case "ProficiencyGrant": {
			const names = effect.options.map((o) => (effect.category === "skill" ? SKILL_NAMES[o] : effect.category === "savingThrow" ? ABILITY_NAMES[o] : null) ?? o);
			return `${PROFICIENCY_NAMES[effect.proficiencyLevel ?? "full"]}: ${names.join(", ")}${effect.category === "savingThrow" ? " saves" : ""}`;
		}
		case "SpeedModifier": {
			const name = SPEED_NAMES[effect.mode];
			if (effect.operation === "multiply" && effect.amount === 0) return "Speed 0";
			if (effect.operation === "multiply") return effect.amount === 2 ? `${name} doubled` : effect.amount === 0.5 ? `${name} halved` : `${name} × ${effect.amount}`;
			if (effect.equalsWalk) return `${name} equal to your Speed`;
			const limit = effect.condition ? (SPEED_LIMITS[effect.condition] ?? "") : "";
			return effect.operation === "set" ? `${name} ${effect.amount} ft${limit}` : `${signed(effect.amount)} ft ${name}${limit}`;
		}
		case "FlatBonus": {
			const amount = signed(flatAmount(effect, level));
			if (effect.target === "savingThrowAll" && effect.ability) return `${amount} to ${ABILITY_NAMES[effect.ability]} saving throws`;
			const only = effect.weaponId !== undefined ? " with this weapon" : effect.weapons ? ` with ${effect.weapons.join(" or ")}` : "";
			return effect.skillKey ? `${amount} ${SKILL_NAMES[effect.skillKey] ?? effect.skillKey}` : `${amount} ${FLAT_NAMES[effect.target]}${only}`;
		}
		case "DamageResistance":
			return `${effect.level[0].toUpperCase()}${effect.level.slice(1)}: ${DAMAGE_TYPES.every((d) => effect.damageTypes.includes(d)) ? "all damage" : effect.damageTypes.join(", ")}`;
		case "AC": {
			const limit = effect.requiresNoShield ? " without armor or a shield" : effect.requiresUnarmored ? " without armor" : "";
			if (effect.mode === "minimum") return `Armor Class ${effect.amount ?? 0}, when it's lower`;
			if (effect.mode === "bonus") return `${signed(effect.amount ?? 0)} Armor Class${effect.requiresArmor ? " in armor" : limit}`;
			return `Armor Class ${[effect.amount ?? 0, ...(effect.abilities ?? []).map((a) => ABILITY_NAMES[a])].join(" + ")}${limit}`;
		}
		case "SenseGrant":
			return `${effect.sense[0].toUpperCase()}${effect.sense.slice(1)} ${effect.operation === "add" ? signed(effect.range) : effect.range} ft${effect.orAdd === undefined ? "" : `, or ${effect.orAdd} ft more`}`;
		case "ResourceGrant":
			return `Uses: ${effect.displayName}`;
		case "DiceBonus": {
			const what = effect.skillKey ? `to ${SKILL_NAMES[effect.skillKey] ?? effect.skillKey} checks` : DICE_NAMES[effect.target];
			return `${effect.subtract ? "−" : "+"}${effect.dice} ${effect.damageType ? `${effect.damageType} ` : ""}${what}`;
		}
		case "Advantage": {
			const when = effect.unlessIncapacitated ? ", unless you're Incapacitated" : effect.when ? ` ${situationText(effect.when)}` : "";
			return `${STATE_NAMES[effect.state]} on ${rollWords(effect, ABILITY_NAMES)}${when}`;
		}
		case "AttacksAgainst":
			return `Attacks against you: ${STATE_NAMES[effect.state]}${effect.when ? ` ${effect.when}` : ""}`;
		case "SaveFailure":
			return `${effect.abilities.map((a) => ABILITY_NAMES[a]).join(" and ")} saving throws fail`;
		case "Custom":
			return effect.description;
	}
}
