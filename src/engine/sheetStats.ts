/**
 * The numbers on the Character pane, each with the breakdown its long press
 * shows: Armor Class, speed, weapon attacks and hit dice (docs/UI_DESIGN.md,
 * "Character pane").
 *
 * Pure functions over the character's data and the content rows it uses.
 */

import type { AbilityScores, CharacterClass, InventoryEntry, Loadout, NumberOverrides } from "../types/character";
import type { ContentClass, ContentItem } from "../types/content";
import type { AcFormula, ConditionalSpeed, EffectSource, ResolvedEffects, ResolvedProficiency, WeaponBonus } from "./mechanicalEffects";
import { abilityModifier, characterProficiency, lowestMaximumFirst } from "./abilities";
import { BY_HAND_LABEL, numberKeys, withHandSet } from "./byHand";
import type { AbilityKey } from "../types/mechanicalEffects";
import { EXHAUSTION_EFFECTS } from "./conditions";
import { DAMAGE_TYPES } from "./hp";
import { parseDamageFormula, sumParts, type BonusPart, type DamageSpec } from "./rolls";

/** Ability names for breakdowns. */
const ABILITY_LABELS: Record<AbilityKey, string> = { STR: "Strength", DEX: "Dexterity", CON: "Constitution", INT: "Intelligence", WIS: "Wisdom", CHA: "Charisma" };

/** A number with the parts that make it up. */
export interface Breakdown {
	total: number;
	parts: BonusPart[];
	/** What was worked out, when the player set the total by hand; missing otherwise. */
	worked?: number;
}

/**
 * The breakdown lines for what features add to a number: one per source, by
 * name. What no known source explains goes in one "Features" line, so the
 * lines always add up to the total.
 *
 * @param resolved - Resolved feature effects.
 * @param targets - The numbers to list, as in EffectPart ("flat:initiative").
 * @param total - What features add altogether.
 * @returns The lines; none when features add nothing.
 */
export function featureParts(resolved: Pick<ResolvedEffects, "parts">, targets: readonly string[], total: number): BonusPart[] {
	const bySource = new Map<string, BonusPart>();
	for (const { target, amount, source } of resolved.parts) {
		if (!targets.includes(target)) continue;
		// Two picks of one feature (an Ability Score Improvement at 4 and at 8) keep a line each.
		const id = `${source.key}|${source.detail ?? ""}`;
		const line = bySource.get(id);
		if (line) line.amount += amount;
		else bySource.set(id, { label: sourceLabel(source), amount, source });
	}
	const lines = [...bySource.values()].filter((p) => p.amount !== 0);
	const rest = total - sumParts(lines);
	return rest ? [...lines, { label: "Features", amount: rest }] : lines;
}

/**
 * A source's name in a breakdown.
 *
 * @param source - The source.
 * @returns "Alert", or "Ability Score Improvement (level 4)".
 */
export function sourceLabel(source: EffectSource): string {
	return source.detail ? `${source.name} (${source.detail})` : source.name;
}

/**
 * An ability score's parts: the starting score and what each feature adds.
 *
 * @param ability - The ability.
 * @param base - The scores before features.
 * @param resolved - Resolved feature effects.
 * @returns The score and its parts.
 */
export function scoreBreakdown(ability: AbilityKey, base: AbilityScores, resolved: ResolvedEffects): Breakdown {
	const parts: BonusPart[] = [{ label: "Starting score", amount: base[ability] }, ...featureParts(resolved, [`ability:${ability}`], resolved.abilityBonuses[ability])];
	// Same order as withScoreIncreases, so each line shows what the increase really added below its maximum.
	for (const { ability: raised, amount, max, source } of lowestMaximumFirst(resolved.scoreIncreases)) {
		if (raised !== ability) continue;
		const now = sumParts(parts);
		const added = Math.max(now, Math.min(max, now + amount)) - now;
		if (added) parts.push({ label: `${source ? sourceLabel(source) : "Features"}, up to ${max}`, amount: added, ...(source ? { source } : {}) });
	}
	// Only the highest score something sets matters, and only when the score is still lower (Gauntlets of Ogre Power).
	const set = resolved.scoreMinimums.filter((m) => m.ability === ability).sort((a, b) => b.score - a.score)[0];
	const short = set ? set.score - sumParts(parts) : 0;
	if (set && short > 0) parts.push({ label: `${set.source ? sourceLabel(set.source) : "Features"}, makes it ${set.score}`, amount: short, ...(set.source ? { source: set.source } : {}) });
	return withHandSet({ total: sumParts(parts), parts }, numberKeys.score(ability), resolved.byHand);
}

/**
 * Tells whether an item is a shield. The SRD lists the Shield under heavy
 * armor with a base AC of 2, so it is recognized by name.
 *
 * @param item - The item.
 * @returns True for shields.
 */
export function isShield(item: ContentItem): boolean {
	return item.baseAc !== null && /\bshield\b/i.test(item.name);
}

/**
 * Tells whether an item is body armor (light, medium or heavy, not a shield).
 *
 * @param item - The item.
 * @returns True for body armor.
 */
export function isBodyArmor(item: ContentItem): boolean {
	return item.baseAc !== null && item.armorType !== null && !isShield(item);
}

/**
 * Works out Armor Class from equipped armor, shield and features.
 *
 * - No armor: 10 + Dexterity, or a feature's unarmored formula (e.g. Unarmored Defense) when higher.
 *   With a shield, only a formula that allows one. Formulas follow the ability scores.
 * - Light armor: base + Dexterity. Medium: base + Dexterity up to the armor's cap (2). Heavy: base.
 * - A minimum (Barkskin) raises a total that is still lower at the end.
 * - A shield adds its AC (+2). Bonuses from features and magic items add on top; some only in armor, or only without it.
 *
 * @param scores - Effective ability scores.
 * @param resolved - Resolved feature effects.
 * @param equipped - Content rows of the equipped items.
 * @returns AC and its breakdown.
 */
export function armorClass(scores: AbilityScores, resolved: ResolvedEffects, equipped: ContentItem[]): Breakdown {
	const dex = abilityModifier(scores.DEX);
	const armor = equipped.find(isBodyArmor);
	const shield = equipped.find(isShield);
	const parts: BonusPart[] = [];
	/**
	 * What a formula comes to with the current scores.
	 *
	 * @param f - The formula.
	 * @returns The armor class it gives.
	 */
	const worth = (f: AcFormula) => f.abilities.reduce((sum, a) => sum + abilityModifier(scores[a]), f.amount);
	// A Monk's Unarmored Defense stops working with a shield, so another formula may have to take over.
	const formula = resolved.ac.formulas.filter((f) => !shield || !f.requiresNoShield).sort((a, b) => worth(b) - worth(a))[0];
	if (armor) {
		parts.push({ label: armor.name, amount: armor.baseAc ?? 10, source: { kind: "item", key: armor.id, name: armor.name } });
		const type = (armor.armorType ?? "").toLowerCase();
		if (type === "light") parts.push({ label: "Dexterity modifier", amount: dex });
		else if (type === "medium") {
			const cap = armor.maxDexBonus ?? 2;
			parts.push({ label: `Dexterity modifier (max ${cap})`, amount: Math.min(dex, cap) });
		}
	} else if (formula && worth(formula) > 10 + dex) {
		parts.push({ label: formula.formula, amount: formula.amount, ...(formula.source ? { source: formula.source } : {}) });
		for (const a of formula.abilities) parts.push({ label: `${ABILITY_LABELS[a]} modifier`, amount: abilityModifier(scores[a]) });
	} else {
		parts.push({ label: "Base", amount: 10 }, { label: "Dexterity modifier", amount: dex });
	}
	if (shield) parts.push({ label: shield.name, amount: shield.baseAc ?? 2, source: { kind: "item", key: shield.id, name: shield.name } });
	const unarmored = armor ? [] : resolved.ac.unarmoredBonuses.filter((b) => !shield || !b.requiresNoShield);
	const bare = unarmored.flatMap(({ amount, source }) => (source ? [{ target: "ac", amount, source }] : []));
	const bonus = unarmored.reduce((sum, b) => sum + b.amount, resolved.ac.bonuses + (armor ? resolved.ac.armorBonuses : 0));
	parts.push(...featureParts({ parts: [...resolved.parts, ...bare] }, armor ? ["ac", "acInArmor"] : ["ac"], bonus));
	// Last, since it looks at the whole Armor Class (Barkskin: 17 when it's lower than that).
	const least = [...resolved.ac.minimums].sort((a, b) => b.amount - a.amount)[0];
	const short = least ? least.amount - sumParts(parts) : 0;
	if (least && short > 0) parts.push({ label: `${least.source ? sourceLabel(least.source) : "Features"}, makes it ${least.amount}`, amount: short, ...(least.source ? { source: least.source } : {}) });
	return withHandSet({ total: sumParts(parts), parts }, numberKeys.armorClass, resolved.byHand);
}

/** Walking speed and any other movement modes. */
export interface SpeedInfo {
	/** Walking speed in feet after Exhaustion, or as set by hand. */
	walk: number;
	/** The walking speed worked out, when it was set by hand; missing otherwise. */
	worked?: number;
	/** The other speeds the character has, e.g. { mode: "fly", feet: 30 }, with what was worked out for one set by hand. */
	others: { mode: "fly" | "climb" | "swim" | "burrow"; feet: number; worked?: number }[];
	parts: BonusPart[];
}

/**
 * Works out speed: the species' speed (or a speed a feature sets, when
 * higher), plus feature bonuses, less 5 ft per Exhaustion level (2024 rules).
 * Other movement modes come from features, as a number or as the walking
 * speed, and lose the same 5 ft per Exhaustion level, never below 0. A carrying limit caps every speed. Some
 * bonuses stop with armor or a shield (a Monk's Unarmored Movement).
 *
 * Haste and Slow multiply the walking speed after everything added to it. What
 * spells change about the walking speed also changes the other speeds by the
 * same number of feet (2024: "increases or decreases your Speed for a time").
 * A Speed of 0 that can't increase (Grappled) stops every speed, after everything else.
 *
 * A speed set by hand is final: Exhaustion and the load don't change it. A mode
 * that equals the walking speed follows a walking speed set by hand.
 *
 * @param baseSpeed - The species' speed in feet (30 when unknown).
 * @param resolved - Resolved feature effects.
 * @param exhaustionLevel - Current Exhaustion level.
 * @param limit - A cap on Speed, walking and other modes, and why (the over-capacity rule), or null.
 * @param equipped - Content rows of the equipped items.
 * @returns Speed, other movement and the breakdown.
 */
export function speed(
	baseSpeed: number,
	resolved: ResolvedEffects,
	exhaustionLevel: number,
	limit: { feet: number; label: string } | null = null,
	equipped: ContentItem[] = [],
): SpeedInfo {
	const parts: BonusPart[] = [];
	const walk = resolved.speedModifiers.walk;
	if (walk.set !== null && walk.set > baseSpeed) {
		const source = resolved.parts.find((p) => p.target === "speedSet" && p.amount === walk.set)?.source;
		parts.push({ label: source ? sourceLabel(source) : "Set by a feature", amount: walk.set, ...(source ? { source } : {}) });
	}
	else parts.push({ label: "Species", amount: baseSpeed });
	const armor = equipped.find(isBodyArmor);
	const allowed: Record<ConditionalSpeed["condition"], boolean> = {
		noArmor: !armor,
		noArmorOrShield: !armor && !equipped.some(isShield),
		noHeavyArmor: armor?.armorType?.toLowerCase() !== "heavy",
	};
	const counting = resolved.conditionalSpeeds.filter((s) => allowed[s.condition]);
	const conditional = counting.flatMap(({ amount, source }) => (source ? [{ target: "speed", amount, source }] : []));
	parts.push(...featureParts({ parts: [...resolved.parts, ...conditional] }, ["speed"], counting.reduce((sum, s) => sum + s.amount, walk.add)));
	const unhurried = sumParts(parts);
	for (const { factor, source } of resolved.speedFactors) {
		if (factor === 0) continue;
		const now = sumParts(parts);
		// Rounded down, like every half in the rules.
		parts.push({ label: `${source ? sourceLabel(source) : "Features"} (${factor === 0.5 ? "half" : `×${factor}`})`, amount: Math.floor(now * factor) - now, ...(source ? { source } : {}) });
	}
	const normal = sumParts(parts);
	const fromSpells = normal - unhurried + resolved.parts.reduce((sum, p) => sum + (p.target === "speed" && p.source.kind === "spell" ? p.amount : 0), 0);
	const stop = resolved.speedFactors.find((f) => f.factor === 0);
	if (stop) parts.push({ label: `${stop.source ? sourceLabel(stop.source) : "Features"} (Speed 0)`, amount: -normal, ...(stop.source ? { source: stop.source } : {}) });
	const slow = stop ? 0 : EXHAUSTION_EFFECTS.speedReduction(exhaustionLevel);
	if (slow > 0) parts.push({ label: `Exhaustion ${exhaustionLevel}`, amount: -slow });
	let walkFeet = Math.max(0, sumParts(parts));
	if (limit && walkFeet > limit.feet) {
		parts.push({ label: limit.label, amount: limit.feet - walkFeet });
		walkFeet = limit.feet;
	}
	const byHand = resolved.byHand;
	const walkByHand = byHand[numberKeys.speed];
	const others = (["fly", "climb", "swim", "burrow"] as const).flatMap((mode) => {
		const { add, equalsWalk } = resolved.speedModifiers[mode];
		const modeByHand = byHand[numberKeys.speedMode(mode)];
		// A number of its own can be higher than the walking speed.
		const own = resolved.speeds[mode] > 0 ? Math.max(0, resolved.speeds[mode] + fromSpells) : 0;
		const feet = equalsWalk ? Math.max(normal + add, own) : own;
		/**
		 * A speed after Exhaustion and the load.
		 *
		 * @param full - The speed before them.
		 * @returns What's left.
		 */
		const slowed = (full: number) => (stop ? 0 : Math.min(Math.max(0, full - slow), limit?.feet ?? Infinity));
		const worked = equalsWalk && walkByHand !== undefined ? Math.max(walkByHand + add, slowed(own)) : slowed(feet);
		// Still listed when it's set to 0 or no longer comes from anything, so it can be cleared.
		if (modeByHand !== undefined) return [{ mode, feet: modeByHand, worked }];
		return feet > 0 ? [{ mode, feet: worked }] : [];
	});
	const { total, parts: lines, worked } = withHandSet({ total: walkFeet, parts }, numberKeys.speed, byHand);
	return { walk: total, others, parts: lines, ...(worked === undefined ? {} : { worked }) };
}

/**
 * The features, items and spells that give a speed besides walking.
 *
 * @param resolved - Resolved effects.
 * @param mode - The speed.
 * @returns The sources, each once.
 */
export function speedSources(resolved: Pick<ResolvedEffects, "parts">, mode: SpeedInfo["others"][number]["mode"]): EffectSource[] {
	const byKey = new Map(resolved.parts.flatMap((p) => (p.target === `mode:${mode}` ? [[`${p.source.key}|${p.source.detail ?? ""}`, p.source] as const] : [])));
	return [...byKey.values()];
}

/**
 * The speeds besides walking as short lines, with equal ones together: "climb, swim 40 ft".
 * One set by hand has the ✎ mark.
 *
 * @param others - The speeds, from {@link speed}.
 * @returns A line per different number of feet, in the order given.
 */
export function speedLines(others: SpeedInfo["others"]): string[] {
	const byFeet = new Map<number, string[]>();
	for (const { mode, feet, worked } of others) byFeet.set(feet, [...(byFeet.get(feet) ?? []), worked === undefined ? mode : `${mode} ✎`]);
	return [...byFeet].map(([feet, modes]) => `${modes.join(", ")} ${feet} ft`);
}

/** A weapon property as stored on an item (Open5e v2 shape). */
interface StoredProperty {
	property?: { name?: string; type?: string | null };
	detail?: string | null;
}

/**
 * Reads an item's weapon properties.
 *
 * @param item - The item.
 * @returns Property names (with any detail, e.g. "Versatile (1d10)") and the mastery property's name.
 */
export function weaponProperties(item: ContentItem): { properties: string[]; mastery: string | null } {
	let raw: unknown = [];
	try {
		raw = item.weaponProperties ? JSON.parse(item.weaponProperties) : [];
	} catch {
		raw = [];
	}
	const properties: string[] = [];
	let mastery: string | null = null;
	for (const p of Array.isArray(raw) ? (raw as (StoredProperty | string)[]) : []) {
		const name = typeof p === "string" ? p : p.property?.name;
		if (!name) continue;
		if (typeof p !== "string" && p.property?.type === "Mastery") {
			mastery = name;
			continue;
		}
		const detail = typeof p !== "string" && p.detail ? ` (${p.detail})` : "";
		properties.push(`${name}${detail}`);
	}
	return { properties, mastery };
}

/**
 * Tells whether an item is a weapon (has damage dice).
 *
 * @param item - The item.
 * @returns True for weapons.
 */
export function isWeapon(item: ContentItem): boolean {
	return !!item.damageDice;
}

/** Weapon proficiency a class gives: simple, martial, or martial only with some properties. */
export interface WeaponTraining {
	simple: boolean;
	martial: boolean;
	/** Martial weapons with any of these properties count (Monk: Light; Rogue: Finesse or Light). */
	martialWith?: string[];
}

/** 2024 SRD weapon proficiencies by class name. */
export const CLASS_WEAPONS: Record<string, WeaponTraining> = {
	barbarian: { simple: true, martial: true },
	bard: { simple: true, martial: false },
	cleric: { simple: true, martial: false },
	druid: { simple: true, martial: false },
	fighter: { simple: true, martial: true },
	monk: { simple: true, martial: false, martialWith: ["Light"] },
	paladin: { simple: true, martial: true },
	ranger: { simple: true, martial: true },
	rogue: { simple: true, martial: false, martialWith: ["Finesse", "Light"] },
	sorcerer: { simple: true, martial: false },
	warlock: { simple: true, martial: false },
	wizard: { simple: true, martial: false },
};

/** Classes whose multiclass proficiencies include Martial weapons (2024 rules). */
export const MULTICLASS_MARTIAL = new Set(["barbarian", "fighter", "paladin", "ranger"]);

/** What gives a weapon proficiency: a class by name, or a feature. */
export type WeaponProficiency = Partial<Pick<ResolvedProficiency, "from" | "source">>;

/**
 * What makes the character proficient with a weapon: the first class
 * gives its full weapon training, later classes give Martial weapons only for
 * Barbarian, Fighter, Paladin and Ranger. Feature proficiencies (category
 * "weapon", keyed by weapon name or "simple"/"martial") also count.
 *
 * @param item - The weapon.
 * @param classes - The character's classes, with their content rows' names.
 * @param resolved - Resolved feature effects.
 * @returns The class's name (`from`) or the feature's proficiency; null when not proficient.
 */
export function weaponProficiency(
	item: ContentItem,
	classes: { name: string; order: number }[],
	resolved: Pick<ResolvedEffects, "proficiencies">,
): WeaponProficiency | null {
	const simple = isSimpleWeapon(item);
	const { properties } = weaponProperties(item);
	/**
	 * Whether the weapon has one of these properties.
	 *
	 * @param names - The starts of their names.
	 * @returns True when it has one.
	 */
	const hasProp = (names: string[]) => names.some((n) => properties.some((p) => p.startsWith(n)));
	for (const c of classes) {
		const key = c.name.toLowerCase();
		if (c.order === 0) {
			const t = CLASS_WEAPONS[key] ?? { simple: true, martial: false };
			if (simple ? t.simple : t.martial || (t.martialWith ? hasProp(t.martialWith) : false)) return { from: c.name };
		} else if (!simple && MULTICLASS_MARTIAL.has(key)) {
			return { from: c.name };
		}
	}
	return (
		resolved.proficiencies.find(
			(p) => p.category === "weapon" && ([item.id.toLowerCase(), simple ? "simple" : "martial"].includes(p.key.toLowerCase()) || isWeaponNamed(item, [p.key])),
		) ?? null
	);
}

/**
 * Tells whether the character is proficient with a weapon. See {@link weaponProficiency}.
 *
 * @param item - The weapon.
 * @param classes - The character's classes, with their content rows' names.
 * @param resolved - Resolved feature effects.
 * @returns True when proficient.
 */
export function isWeaponProficient(item: ContentItem, classes: { name: string; order: number }[], resolved: Pick<ResolvedEffects, "proficiencies">): boolean {
	return weaponProficiency(item, classes, resolved) !== null;
}

/**
 * Whether a weapon is one of some kinds, by name. A magic one counts as its
 * kind: "Longbow (+1)" and "Oathbow (Longbow)" are longbows.
 *
 * @param item - The weapon.
 * @param names - The kinds ("longbow"); capitals don't matter.
 * @returns True when it is one.
 */
export function isWeaponNamed(item: Pick<ContentItem, "name">, names: readonly string[]): boolean {
	const name = item.name.toLowerCase();
	const [, plain, inside] = /^(.*?)\s*\(([^)]*)\)$/.exec(name) ?? [];
	return names.some((n) => [name, plain, inside].includes(n.toLowerCase()));
}

/**
 * Tells whether a weapon is simple, from the import's extraData.isSimple.
 *
 * @param item - The weapon.
 * @returns True for simple weapons (martial when unknown is false).
 */
export function isSimpleWeapon(item: ContentItem): boolean {
	try {
		return !!(item.extraData && (JSON.parse(item.extraData) as { isSimple?: boolean }).isSimple);
	} catch {
		return false;
	}
}

/**
 * Whether a weapon is a Ranged weapon: it uses ammunition, or it's a dart
 * (the one Ranged weapon that doesn't; the content has no melee or ranged field).
 *
 * @param item - The weapon.
 * @returns True for Ranged weapons.
 */
export function isRangedWeapon(item: ContentItem): boolean {
	return weaponProperties(item).properties.some((p) => p.startsWith("Ammunition")) || /^dart\b/i.test(item.name);
}

/** One weapon's attack, ready for a HIT and a DAMAGE tile. */
export interface WeaponAttack {
	/** Inventory entry id. */
	entryId: string;
	name: string;
	properties: string[];
	mastery: string | null;
	hit: Breakdown;
	damage: DamageSpec;
	/** Where the damage modifier comes from, for the damage breakdown. */
	damageParts: BonusPart[];
	/** The damage modifier worked out, when it was set by hand; missing otherwise. */
	damageWorked?: number;
	/** The ability the attack uses. */
	ability: "STR" | "DEX";
}

/**
 * Works out a weapon's attack: ability (Strength; Dexterity for ranged
 * weapons; the better of the two for Finesse), proficiency, and feature
 * bonuses to attack and damage.
 *
 * @param entry - The inventory entry.
 * @param item - Its content row (must be a weapon).
 * @param scores - Effective ability scores.
 * @param level - Character level.
 * @param proficient - Whether the character is proficient with it, or what makes them so, to name it (from {@link weaponProficiency}).
 * @param resolved - Resolved feature effects.
 * @returns The attack, or null when the item has no usable damage dice.
 */
export function weaponAttack(
	entry: InventoryEntry,
	item: ContentItem,
	scores: AbilityScores,
	level: number,
	proficient: boolean | WeaponProficiency | null,
	resolved: ResolvedEffects,
): WeaponAttack | null {
	const dice = parseDamageFormula(item.damageDice ?? "");
	if (!dice) return null;
	const { properties, mastery } = weaponProperties(item);
	/**
	 * Whether the weapon has a property.
	 *
	 * @param n - The start of the property's name.
	 * @returns True when it does.
	 */
	const has = (n: string) => properties.some((p) => p.startsWith(n));
	const str = abilityModifier(scores.STR);
	const dex = abilityModifier(scores.DEX);
	const ranged = has("Ammunition");
	const ability: "STR" | "DEX" = ranged || (has("Finesse") && dex > str) ? "DEX" : "STR";
	const mod = ability === "DEX" ? dex : str;
	const abilityLabel = ability === "DEX" ? "Dexterity modifier" : "Strength modifier";

	/**
	 * What features and magic items add to this weapon's attack or damage.
	 *
	 * @param target - Which roll.
	 * @returns The lines: bonuses for every weapon, and the ones for this weapon or its kind.
	 */
	const bonusesWith = (target: WeaponBonus["target"]) => {
		const own = resolved.weaponBonuses.filter((b) => b.target === target && (b.weaponId === undefined || b.weaponId === entry.id) && (!b.weapons || isWeaponNamed(item, b.weapons)));
		const named = own.flatMap(({ amount, source }) => (source ? [{ target: `flat:${target}`, amount, source }] : []));
		return featureParts({ parts: [...resolved.parts, ...named] }, [`flat:${target}`], own.reduce((sum, b) => sum + b.amount, resolved.flatBonuses[target]));
	};
	const hitParts: BonusPart[] = [{ label: abilityLabel, amount: mod }];
	if (proficient) {
		const { source, from } = proficient === true ? {} : proficient;
		const by = source ? sourceLabel(source) : from;
		hitParts.push({ label: by ? `Proficiency: ${by}` : "Proficiency", amount: characterProficiency(level, resolved.byHand), ...(source ? { source } : {}) });
	}
	hitParts.push(...bonusesWith("attackRoll"));

	const damageParts: BonusPart[] = [{ label: abilityLabel, amount: mod }];
	damageParts.push(...bonusesWith("damageRoll"));

	const hit = withHandSet({ total: sumParts(hitParts), parts: hitParts }, numberKeys.hit(entry.id), resolved.byHand);
	const damage = withHandSet({ total: dice.modifier + sumParts(damageParts), parts: damageParts }, numberKeys.damage(entry.id), resolved.byHand);

	return {
		entryId: entry.id,
		name: entry.customName ?? item.name,
		properties,
		mastery,
		hit,
		damage: withExtraDice({ dice: dice.dice, modifier: damage.total, damageType: item.damageType }, resolved),
		damageParts: damage.parts,
		...(damage.worked === undefined ? {} : { damageWorked: damage.worked }),
		ability,
	};
}

/**
 * Adds the damage dice an effect gives every weapon (Divine Favor), as a part with its own damage type.
 *
 * @param damage - The weapon's own damage.
 * @param resolved - Resolved effects.
 * @returns The damage to roll.
 */
function withExtraDice(damage: DamageSpec, resolved: ResolvedEffects): DamageSpec {
	const extra = resolved.diceBonuses.flatMap((b): DamageSpec[] => {
		const dice = b.target === "weaponDamage" ? parseDamageFormula(b.dice)?.dice : undefined;
		return dice ? [{ dice, modifier: 0, damageType: b.damageType ?? null, ...(b.source ? { from: b.source.name } : {}) }] : [];
	});
	return extra.length ? { ...damage, dice: [damage, ...extra].flatMap((p) => p.dice), parts: [damage, ...extra] } : damage;
}

/** A named group of weapons for the Attacks box. */
export interface WeaponSet {
	/** Loadout id, or "equipped" for the fallback set. */
	id: string;
	name: string;
	/** Inventory entry ids in the set. */
	entryIds: string[];
	/** Every item in the set is equipped. */
	equipped: boolean;
}

/**
 * Lists weapon sets for the Attacks box: the saved loadouts, equipped one
 * first, or — when there are none — one "Equipped" set of the equipped items.
 * The equipped set is the one whose items match the equipped set items
 * exactly, or else the largest set whose items are all equipped.
 *
 * @param loadouts - The character's saved loadouts.
 * @param inventory - The character's inventory.
 * @returns The sets, the equipped set first.
 */
export function weaponSets(loadouts: Loadout[], inventory: InventoryEntry[]): WeaponSet[] {
	if (loadouts.length === 0) {
		const ids = inventory.filter((e) => e.equipped).map((e) => e.id);
		return [{ id: "equipped", name: "Equipped", entryIds: ids, equipped: true }];
	}
	const equippedIds = new Set(inventory.filter((e) => e.equipped).map((e) => e.id));
	// Only items that belong to some set decide which set is active; a ring worn all day doesn't.
	const managed = new Set(loadouts.flatMap((l) => l.equippedItemIds));
	const equippedManaged = [...managed].filter((id) => equippedIds.has(id));
	const sets = loadouts.map((l) => ({ id: l.id, name: l.name, entryIds: l.equippedItemIds, equipped: false }));
	const fullyEquipped = sets.filter((s) => s.entryIds.length > 0 && s.entryIds.every((id) => equippedIds.has(id)));
	// The active set is the one matching the equipped set items exactly; otherwise the largest fully equipped
	// one, so a set that contains another (sword, and sword + dagger) isn't mistaken for the smaller one.
	const exact = fullyEquipped.find((s) => s.entryIds.length === equippedManaged.length);
	const active = exact ?? [...fullyEquipped].sort((a, b) => b.entryIds.length - a.entryIds.length)[0];
	if (!active) return sets;
	return [{ ...active, equipped: true }, ...sets.filter((s) => s !== active)];
}

/**
 * Equips a weapon set: unequips the items of every other set, then equips
 * this set's items, taking them out of any container. Items in no set keep
 * their state.
 *
 * @param inventory - The character's inventory.
 * @param sets - Every weapon set.
 * @param setId - The set to equip.
 * @returns The new inventory.
 */
export function equipWeaponSet(inventory: InventoryEntry[], sets: WeaponSet[], setId: string): InventoryEntry[] {
	const target = sets.find((s) => s.id === setId);
	if (!target) return inventory;
	const keep = new Set(target.entryIds);
	const others = new Set(sets.filter((s) => s.id !== setId).flatMap((s) => s.entryIds));
	return inventory.map((e) => {
		if (keep.has(e.id)) return { ...e, equipped: true, containerId: undefined };
		if (others.has(e.id)) return { ...e, equipped: false };
		return e;
	});
}

/** One hit die size's pool. */
export interface HitDicePool {
	/** "d10". */
	die: string;
	sides: number;
	total: number;
	/** How many the classes give, when the total was set by hand; missing otherwise. */
	worked?: number;
	remaining: number;
	/** Classes that give this die, e.g. ["Paladin"]. */
	classNames: string[];
}

/**
 * Groups the character's hit dice by size: one pool per die, with the classes
 * that give it and how many are left.
 *
 * @param classes - The character's classes.
 * @param content - Content rows by class id (for hitDie and name).
 * @param used - Hit dice spent, keyed by die.
 * @param byHand - The numbers set by hand (how many dice of a size there are).
 * @returns Pools from the largest die down.
 */
export function hitDicePools(
	classes: CharacterClass[],
	content: Record<string, Pick<ContentClass, "hitDie" | "name">>,
	used: Record<string, number>,
	byHand: NumberOverrides,
): HitDicePool[] {
	const pools = new Map<number, HitDicePool>();
	for (const c of classes) {
		const row = content[c.classId];
		if (!row) continue;
		const die = `d${row.hitDie}`;
		const pool = pools.get(row.hitDie) ?? { die, sides: row.hitDie, total: 0, remaining: 0, classNames: [] };
		pool.total += c.level;
		pool.classNames.push(row.name);
		pools.set(row.hitDie, pool);
	}
	return [...pools.values()]
		.map((p) => {
			const total = byHand[numberKeys.hitDice(p.die)];
			return total === undefined ? p : { ...p, total, worked: p.total };
		})
		.map((p) => ({ ...p, remaining: Math.max(0, p.total - (used[p.die] ?? 0)) }))
		.sort((a, b) => b.sides - a.sides);
}

/** The outcome of spending hit dice. */
export interface HitDiceSpend {
	rolls: number[];
	/** HP regained: each die plus Constitution, at least 1 per die. */
	healed: number;
	conModifier: number;
	/** The new hitDiceUsed map. */
	used: Record<string, number>;
}

/**
 * Spends hit dice of one size and rolls them (2024 rules: each die plus the
 * Constitution modifier, at least 1 HP per die). The count is limited to the
 * dice remaining.
 *
 * @param pool - The pool to spend from.
 * @param count - How many to spend.
 * @param conModifier - Constitution modifier.
 * @param used - The current hitDiceUsed map.
 * @param roll - Rolls one die of the given size (injectable for tests).
 * @returns The rolls, HP regained and the new map; nothing rolled when none remain.
 */
export function spendHitDice(
	pool: HitDicePool,
	count: number,
	conModifier: number,
	used: Record<string, number>,
	roll: (sides: number) => number,
): HitDiceSpend {
	const n = Math.max(0, Math.min(count, pool.remaining));
	const rolls = Array.from({ length: n }, () => roll(pool.sides));
	const healed = rolls.reduce((s, r) => s + Math.max(1, r + conModifier), 0);
	return { rolls, healed, conModifier, used: n ? { ...used, [pool.die]: (used[pool.die] ?? 0) + n } : used };
}

/** Ability names for breakdown labels. */
export const ABILITY_NAMES: Record<string, string> = {
	STR: "Strength",
	DEX: "Dexterity",
	CON: "Constitution",
	INT: "Intelligence",
	WIS: "Wisdom",
	CHA: "Charisma",
};

/**
 * A passive score: 10 plus the skill's bonus.
 *
 * @param skill - The skill's breakdown.
 * @param key - The skill's key ("perception").
 * @param byHand - The numbers set by hand.
 * @returns The passive score and its parts.
 */
export function passiveBreakdown(skill: Breakdown, key: string, byHand: NumberOverrides): Breakdown {
	// Says which number was set, since the passive score can be set by hand too.
	const lines = skill.parts.map((p) => (p.label === BY_HAND_LABEL ? { ...p, label: "Skill bonus set by hand" } : p));
	const parts = [{ label: "Base", amount: 10 }, ...lines];
	return withHandSet({ total: sumParts(parts), parts }, numberKeys.passive(key), byHand);
}

/**
 * The parts of the Initiative bonus: Dexterity modifier and feature bonuses.
 *
 * @param scores - Effective ability scores.
 * @param resolved - Resolved feature effects.
 * @returns The bonus and its parts.
 */
export function initiativeBreakdown(scores: AbilityScores, resolved: ResolvedEffects): Breakdown {
	const parts: BonusPart[] = [
		{ label: "Dexterity modifier", amount: abilityModifier(scores.DEX) },
		// Rolling Initiative is a Dexterity check, so a Luckstone's bonus to ability checks counts.
		...featureParts(resolved, ["flat:initiative", "flat:abilityCheck"], resolved.flatBonuses.initiative + resolved.flatBonuses.abilityCheck),
	];
	return withHandSet({ total: sumParts(parts), parts }, numberKeys.initiative, resolved.byHand);
}

/** One line of what protects a character, what they can sense or how others attack them, for the bottom of Core Stats. */
export interface TraitLine {
	kind: "resistance" | "immunity" | "vulnerability" | "sense" | "attacksAgainst";
	/** "Resistances". */
	title: string;
	/** Each one with what gives it, best first ("Darkvision 60 ft", from Goggles of Night). */
	entries: { label: string; sources: EffectSource[] }[];
}

/** The titles of the trait lines, in the order they show. */
const TRAIT_TITLES: Record<TraitLine["kind"], string> = { resistance: "Resistances", immunity: "Immunities", vulnerability: "Vulnerabilities", sense: "Senses", attacksAgainst: "Attacks against you" };

/**
 * The resistances, immunities, vulnerabilities and senses a character has now,
 * and the Advantage or Disadvantage others have on attacks against them.
 * A type they're immune to isn't listed as a resistance as well, and what
 * covers every damage type is one entry, "All damage".
 *
 * @param resolved - Resolved effects.
 * @returns A line per kind that has any, each entry with its sources (none when they aren't known).
 */
export function traitLines(resolved: Pick<ResolvedEffects, "damageResistances" | "senses" | "traits" | "attacksAgainst">): TraitLine[] {
	/**
	 * A word with a capital.
	 *
	 * @param word - The word.
	 * @returns It capitalized.
	 */
	const title = (word: string) => `${word[0].toUpperCase()}${word.slice(1)}`;
	/**
	 * What gives one entry.
	 *
	 * @param kind - Its kind.
	 * @param name - The damage type or sense.
	 * @returns The sources.
	 */
	const from = (kind: TraitLine["kind"], name: string) => resolved.traits.filter((x) => x.kind === kind && x.name === name).map((x) => x.source);
	const damage = Object.entries(resolved.damageResistances).sort(([a], [b]) => a.localeCompare(b));
	/**
	 * The damage types of a kind.
	 *
	 * @param kind - Resistance, immunity or vulnerability.
	 * @returns "All damage" first, then the types something else gives as well.
	 */
	const damageEntries = (kind: TraitLine["kind"]) => {
		const everything = from(kind, DAMAGE_TYPES[0]).filter((s) => DAMAGE_TYPES.every((name) => from(kind, name).some((x) => x.key === s.key)));
		const rest = damage.flatMap(([name, level]) => {
			const sources = from(kind, name).filter((s) => !everything.some((x) => x.key === s.key));
			return level === kind && (sources.length || !everything.length) ? [{ label: title(name), sources }] : [];
		});
		return everything.length ? [{ label: "All damage", sources: everything }, ...rest] : rest;
	};
	/**
	 * How others attack the character: what always counts first.
	 *
	 * @returns An entry per state and kind of attack.
	 */
	const attackEntries = () => {
		const byLabel = new Map<string, EffectSource[]>();
		for (const { state, when, source } of [...resolved.attacksAgainst].sort((a, b) => Number(!!a.when) - Number(!!b.when))) {
			const label = `${title(state)}${when ? ` ${when}` : ""}`;
			byLabel.set(label, [...(byLabel.get(label) ?? []), ...(source ? [source] : [])]);
		}
		return [...byLabel].map(([label, sources]) => ({ label, sources }));
	};
	return (Object.keys(TRAIT_TITLES) as TraitLine["kind"][]).flatMap((kind) => {
		const entries =
			kind === "sense"
				? Object.entries(resolved.senses).flatMap(([name, range]) => (range > 0 ? [{ label: `${title(name)} ${range} ft`, sources: from(kind, name) }] : []))
				: kind === "attacksAgainst"
					? attackEntries()
					: damageEntries(kind);
		return entries.length ? [{ kind, title: TRAIT_TITLES[kind], entries }] : [];
	});
}
