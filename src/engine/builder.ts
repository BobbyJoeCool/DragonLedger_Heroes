/**
 * Rules behind the Character Builder and Level up (docs/UI_DESIGN.md,
 * "Builder, Level up and Import"): class details read from the class's core
 * traits table, multiclass requirements, the choices each class and subclass
 * level brings (subclass, Ability Score Improvement or feat, Fighting Style,
 * Weapon Mastery, cantrips, spells, a Wizard's spellbook and prepared spells,
 * skills), ability score methods, the
 * background's ability bonus, fixed and rolled hit points, starting equipment
 * and spell slots. Pure functions, no side effects.
 */

import type { AbilityKey, AbilityScores, NumberOverrides, SpellSlotLevel } from "../types/character";
import type { ContentFeature } from "../types/content";
import { numberKeys, withSlotsByHand } from "./byHand";
import { classTableValue } from "./spellbook";
import { effectiveCasterLevel, maxSpellSlots, pactMagicSlots } from "./spells";

/** The caster info effectiveCasterLevel takes. */
type ClassCasterInfo = Parameters<typeof effectiveCasterLevel>[0][number];

/** Ability keys in sheet order. */
export const ABILITIES: AbilityKey[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

/** Full ability names. */
export const ABILITY_FULL: Record<AbilityKey, string> = {
	STR: "Strength",
	DEX: "Dexterity",
	CON: "Constitution",
	INT: "Intelligence",
	WIS: "Wisdom",
	CHA: "Charisma",
};

/** The 2024 class level every class picks its subclass at. */
export const SUBCLASS_LEVEL = 3;

/** The highest character level. */
export const MAX_LEVEL = 20;

/** Ability scores can't go above this through an Ability Score Improvement. */
export const ASI_CAP = 20;

/** The standard array. */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

/** Point buy budget. */
export const POINT_BUY_BUDGET = 27;

/** Point buy cost of each score from 8 to 15. */
export const POINT_BUY_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** A class's primary abilities: all of them (Paladin: Strength and Charisma) or any one (Fighter: Strength or Dexterity). */
export interface PrimaryAbilities {
	abilities: AbilityKey[];
	any: boolean;
}

/** 2024 primary abilities by class name (lower case), the fallback when the core traits table can't be read. */
const CLASS_PRIMARY: Record<string, PrimaryAbilities> = {
	barbarian: { abilities: ["STR"], any: false },
	bard: { abilities: ["CHA"], any: false },
	cleric: { abilities: ["WIS"], any: false },
	druid: { abilities: ["WIS"], any: false },
	fighter: { abilities: ["STR", "DEX"], any: true },
	monk: { abilities: ["DEX", "WIS"], any: false },
	paladin: { abilities: ["STR", "CHA"], any: false },
	ranger: { abilities: ["DEX", "WIS"], any: false },
	rogue: { abilities: ["DEX"], any: false },
	sorcerer: { abilities: ["CHA"], any: false },
	warlock: { abilities: ["CHA"], any: false },
	wizard: { abilities: ["INT"], any: false },
};

/** Fixed Weapon Mastery counts for classes whose table has no Weapon Mastery column. */
const WEAPON_MASTERY_FIXED = 2;

/**
 * Reads a class's core traits table ("|Primary Ability|Strength and Charisma|") into label → value.
 *
 * @param description - The core traits feature's text, or null.
 * @returns The rows; empty when there's no table.
 */
export function coreTraits(description: string | null | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	for (const line of (description ?? "").split("\n")) {
		const cells = line.split("|").map((c) => c.trim());
		if (cells.length < 4) continue;
		const [, label, value] = cells;
		if (!label || !value || /^-+$/.test(label)) continue;
		out[label] = value;
	}
	return out;
}

/**
 * Finds the ability keys named in a text ("Strength and Charisma").
 *
 * @param text - The text.
 * @returns The abilities in the order named.
 */
export function abilitiesIn(text: string): AbilityKey[] {
	const found: { key: AbilityKey; at: number }[] = [];
	for (const key of ABILITIES) {
		const at = text.toLowerCase().indexOf(ABILITY_FULL[key].toLowerCase());
		if (at >= 0) found.push({ key, at });
	}
	return found.sort((a, b) => a.at - b.at).map((f) => f.key);
}

/**
 * A class's primary abilities, from its core traits ("Strength or Dexterity"), else the 2024 defaults by name.
 *
 * @param className - The class name.
 * @param traits - Its core traits rows.
 * @returns The abilities and whether any one of them is enough.
 */
export function primaryAbilities(className: string, traits: Record<string, string>): PrimaryAbilities {
	const text = traits["Primary Ability"];
	const abilities = text ? abilitiesIn(text) : [];
	if (abilities.length) return { abilities, any: /\bor\b/i.test(text) };
	return CLASS_PRIMARY[className.trim().toLowerCase()] ?? { abilities: [], any: false };
}

/**
 * Short primary ability text for a class tile ("Str & Cha", "Str or Dex").
 *
 * @param primary - The primary abilities.
 * @returns The text; "" when unknown.
 */
export function primaryShort(primary: PrimaryAbilities): string {
	const names = primary.abilities.map((a) => a[0] + a.slice(1).toLowerCase());
	return names.join(primary.any ? " or " : " & ");
}

/**
 * Whether scores meet a class's multiclass requirement: 13 or more in its primary abilities (any one for "or").
 *
 * @param primary - The class's primary abilities.
 * @param scores - The character's ability scores.
 * @returns True when met (or when the class has none listed).
 */
export function meetsMulticlass(primary: PrimaryAbilities, scores: AbilityScores): boolean {
	if (!primary.abilities.length) return true;
	const ok = primary.abilities.map((a) => scores[a] >= 13);
	return primary.any ? ok.some(Boolean) : ok.every(Boolean);
}

/**
 * Why a multiclass isn't allowed: 2024 rules need 13+ in the primary abilities of both the new class and every class already taken.
 *
 * @param classes - The classes involved (current ones and the new one), with their names and primary abilities.
 * @param scores - The character's ability scores.
 * @returns A sentence naming what's short, or null when allowed.
 */
export function multiclassBlock(classes: { name: string; primary: PrimaryAbilities }[], scores: AbilityScores): string | null {
	const short = classes.filter((c) => !meetsMulticlass(c.primary, scores));
	if (!short.length) return null;
	return short
		.map((c) => `${c.name} needs ${c.primary.abilities.map((a) => `${ABILITY_FULL[a]} 13`).join(c.primary.any ? " or " : " and ")}`)
		.join("; ")
		.concat(".");
}

/**
 * The kinds of choice a class level can bring. "spells" are learned and
 * prepared at once; a Wizard has "spellbook" (spells written in the book) and
 * "prepared" (which of those are prepared) instead. "bonusSpells" are always
 * prepared and come from lists the feature names.
 */
export type ChoiceKind = "subclass" | "asi" | "epicBoon" | "fightingStyle" | "weaponMastery" | "cantrips" | "spells" | "spellbook" | "prepared" | "bonusSpells" | "skills" | "tools";

/** One choice to make, for one class at one class level. */
export interface ChoiceSlot {
	/** Stable key: "<classId>:<kind>:<level>", with ":<featureId>" after it for a subclass feature's choice. */
	key: string;
	kind: ChoiceKind;
	classId: string;
	/** The class level it comes at. */
	level: number;
	/** How many to pick (weapons, cantrips, spells, skills, tools); 1 otherwise. */
	count: number;
	/** The content feature it comes from (the ASI feature, Fighting Style, …), or null. */
	featureId: string | null;
	/** Its own heading (the subclass feature's name); without one, the kind's heading. */
	title?: string;
	/** The skills to pick from; without it, any skill. */
	skillOptions?: string[];
	/** The ids of the tools to pick from. */
	toolOptions?: string[];
	/** The only school the spells can be from, in lower case. */
	school?: string;
	/** The highest spell level allowed, when lower than what the class can cast. */
	spellLevelCap?: number;
	/** The names of the classes whose spell lists it picks from. */
	spellListNames?: string[];
}

/** What `levelChoices` needs to know about a class. */
export interface ChoiceClass {
	classId: string;
	/** Progression JSON ([{level, featureId}]). */
	progression: string;
	/** Whether the class casts spells (casterType other than NONE). */
	caster: boolean;
	/** The class's caster type (FULL, HALF, PACT, …), for the levels that open new spell levels. */
	casterType?: string | null;
	/** The chosen subclass's progression JSON, or null. */
	subclassProgression?: string | null;
}

/** Numbers as the rules write them out. */
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/**
 * Reads a small number written as a word or digits ("six", "2").
 *
 * @param text - The number.
 * @returns The number, or 0 when it isn't one.
 */
export function wordNumber(text: string): number {
	const i = NUMBER_WORDS.indexOf(text.toLowerCase());
	return i >= 0 ? i : parseInt(text, 10) || 0;
}

/**
 * Reads a feature that teaches spells of the player's choice from other classes' lists ("You learn two spells of
 * your choice. These spells can come from the Cleric, Druid, or Wizard spell list", Magical Discoveries).
 *
 * @param text - The feature's text.
 * @returns How many spells, and the names of the classes whose lists they come from; null when it's another kind of feature.
 */
export function learnedSpells(text: string | null | undefined): { count: number; listNames: string[] } | null {
	const m = (text ?? "").match(/you learn (\w+) spells? of your choice\. (?:these|the) spells? can come from the ([^.]+?) spell lists?\b/i);
	// The names are written as a list: "Cleric, Druid, or Wizard".
	return m ? { count: wordNumber(m[1]), listNames: m[2].split(/\s*,\s*(?:(?:or|and)\s+)?|\s+(?:or|and)\s+/i).filter(Boolean) } : null;
}

/**
 * The class features gained at exactly one class level.
 *
 * @param progression - Progression JSON.
 * @param level - The class level.
 * @returns The feature ids gained at that level.
 */
function featuresAt(progression: string, level: number): string[] {
	try {
		const rows = JSON.parse(progression) as { level?: unknown; featureId?: unknown }[];
		if (!Array.isArray(rows)) return [];
		return rows.filter((r) => r.level === level && typeof r.featureId === "string").map((r) => r.featureId as string);
	} catch {
		return [];
	}
}

/**
 * The first class-table feature of a class whose name matches.
 *
 * @param classId - The class.
 * @param features - Content features by id.
 * @param suffix - The table feature's id after the class id ("_cantrips").
 * @returns The feature, or undefined.
 */
function tableFeature(classId: string, features: Record<string, ContentFeature>, suffix: string): ContentFeature | undefined {
	return features[`${classId}${suffix}`];
}

/**
 * How many weapons a class masters at a class level: its Weapon Mastery column, else 2 when it has the feature.
 *
 * @param cls - The class.
 * @param features - Content features by id.
 * @param level - The class level.
 * @returns The count; 0 when the class has no Weapon Mastery.
 */
export function weaponMasteryCount(cls: ChoiceClass, features: Record<string, ContentFeature>, level: number): number {
	if (level < 1) return 0;
	const column = classTableValue(tableFeature(cls.classId, features, "_weapon-mastery-count"), level);
	if (column !== null) return column;
	const has = featuresAt(cls.progression, 1).some((id) => /^weapon mastery$/i.test(features[id]?.name ?? ""));
	return has ? WEAPON_MASTERY_FIXED : 0;
}

/**
 * How many cantrips a class knows at a class level (its Cantrips column).
 *
 * @param cls - The class.
 * @param features - Content features by id.
 * @param level - The class level.
 * @returns The count; 0 when the class has none.
 */
export function cantripCount(cls: ChoiceClass, features: Record<string, ContentFeature>, level: number): number {
	if (level < 1) return 0;
	return classTableValue(tableFeature(cls.classId, features, "_cantrips"), level) ?? 0;
}

/**
 * How many spells a class prepares at a class level (its Prepared Spells column).
 *
 * @param cls - The class.
 * @param features - Content features by id.
 * @param level - The class level.
 * @returns The count; 0 when the class has none.
 */
export function preparedCount(cls: ChoiceClass, features: Record<string, ContentFeature>, level: number): number {
	if (level < 1 || !cls.caster) return 0;
	return classTableValue(tableFeature(cls.classId, features, "_prepared-spells"), level) ?? 0;
}

/**
 * How a class fills a spellbook, read from its features' text ("It starts with
 * six level 1 Wizard spells", "add two Wizard spells of your choice to your
 * spellbook"; the 2014 wording works too).
 *
 * @param cls - The class.
 * @param features - Content features by id.
 * @returns Spells at level 1 and at each level after, or null for a class without a spellbook.
 */
export function spellbookGains(cls: ChoiceClass, features: Record<string, ContentFeature>): { first: number; later: number } | null {
	for (const id of featuresAt(cls.progression, 1)) {
		const text = features[id]?.description ?? "";
		const first = text.match(/(?:starts with|spellbook containing) (\w+) (?:level 1|1st-level) /i);
		// Up to four words between the number and "spells": the class's name, which a custom class can make longer.
		const later = text.match(/add (\w+) (?:\S+ ){0,4}?spells of your choice to your spellbook/i);
		if (first && later) return { first: wordNumber(first[1]), later: wordNumber(later[1]) };
	}
	return null;
}

/**
 * The choices a subclass's features bring at one class level: another Fighting
 * Style, skills, spells from other classes' lists, and free spells of one
 * school for a spellbook. Features that offer something else stay text.
 *
 * @param cls - The class with its subclass's progression.
 * @param features - Content features by id.
 * @param level - The class level.
 * @param hasBook - Whether the class keeps a spellbook.
 * @returns The choices.
 */
function subclassChoices(cls: ChoiceClass, features: Record<string, ContentFeature>, level: number, hasBook: boolean): ChoiceSlot[] {
	const progression = cls.subclassProgression;
	if (!progression) return [];
	const out: ChoiceSlot[] = [];
	/**
	 * Adds one choice named after its feature.
	 *
	 * @param feature - The feature it comes from.
	 * @param kind - Its kind.
	 * @param count - How many to pick.
	 * @param extra - What limits the options.
	 */
	const add = (feature: ContentFeature, kind: ChoiceKind, count: number, extra: Partial<ChoiceSlot> = {}) => {
		if (count > 0) out.push({ key: `${cls.classId}:${kind}:${level}:${feature.id}`, kind, classId: cls.classId, level, count, featureId: feature.id, title: feature.name, ...extra });
	};
	for (const id of featuresAt(progression, level)) {
		const feature = features[id];
		if (!feature) continue;
		const text = feature.description ?? "";
		if (/\bfighting style\b/i.test(feature.name) || /\bfighting style feat of your choice/i.test(text)) add(feature, "fightingStyle", 1);
		// "…of your choice from the following list" names skills the app would have to read, so it stays text.
		const skills = text.match(/proficiency (?:with|in) (\w+) skills? of your choice(?! from)/i);
		if (skills) add(feature, "skills", wordNumber(skills[1]));
		const learned = learnedSpells(text);
		if (learned) add(feature, "bonusSpells", learned.count, { spellListNames: learned.listNames });
		const free = text.match(/choose (\w+) (?:\S+ ){0,4}?spells from the (\w+) school[^.]*?no higher than level (\d+)[^.]*?spellbook/i);
		if (free && hasBook) add(feature, "spellbook", wordNumber(free[1]), { school: free[2].toLowerCase(), spellLevelCap: parseInt(free[3], 10) });
	}
	// "Whenever you gain access to a new level of spell slots …": later levels, from a feature gained before them.
	const casterType = cls.casterType ?? null;
	if (hasBook && maxSpellLevel(casterType, level) > maxSpellLevel(casterType, level - 1)) {
		for (let earlier = 1; earlier < level; earlier++) {
			for (const id of featuresAt(progression, earlier)) {
				const more = features[id]?.description?.match(/whenever you gain access to a new level of spell slots[^.]*? add (\w+) (?:\S+ ){0,4}?spells? from the (\w+) school to your spellbook/i);
				if (more) add(features[id], "spellbook", wordNumber(more[1]), { school: more[2].toLowerCase() });
			}
		}
	}
	return out;
}

/** Skills a class grants when it isn't the character's first (2024 rules; the content doesn't have them), by class name in lower case. */
const MULTICLASS_SKILLS: Record<string, { count: number; anySkill: boolean }> = {
	bard: { count: 1, anySkill: true },
	ranger: { count: 1, anySkill: false },
	rogue: { count: 1, anySkill: false },
};

/**
 * The skill a class added after the first one lets the player pick: any skill
 * for a Bard, one from the class's own list for a Ranger or Rogue.
 *
 * @param cls - The added class.
 * @param traits - Its core traits rows.
 * @param allSkills - Every skill name.
 * @returns The choice, or null when the class grants none.
 */
export function multiclassSkillSlot(cls: { id: string; name: string }, traits: Record<string, string>, allSkills: readonly string[]): ChoiceSlot | null {
	const grant = MULTICLASS_SKILLS[cls.name.trim().toLowerCase()];
	if (!grant) return null;
	const own = grant.anySkill ? [] : classSkillChoices(traits, allSkills).options;
	return {
		key: `${cls.id}:multiclassSkill:1`,
		kind: "skills",
		classId: cls.id,
		level: 1,
		count: grant.count,
		featureId: null,
		title: "Multiclass skill",
		// A class list that can't be read shouldn't leave nothing to pick.
		skillOptions: own.length ? own : [...allSkills],
	};
}

/**
 * The choices a class brings going from one class level to another: subclass
 * at 3, each Ability Score Improvement (Epic Boon at 19), Fighting Style,
 * new Weapon Mastery picks, new cantrips and new prepared spells, and what the
 * chosen subclass's features add. A class with a spellbook picks spells for
 * the book at each level, then once, last, which of them are newly prepared.
 *
 * @param cls - The class.
 * @param features - Content features by id.
 * @param from - The class level before (0 for a new class).
 * @param to - The class level after.
 * @returns The choices, in level order.
 */
export function levelChoices(cls: ChoiceClass, features: Record<string, ContentFeature>, from: number, to: number): ChoiceSlot[] {
	const out: ChoiceSlot[] = [];
	/**
	 * Adds one choice.
	 *
	 * @param kind - Its kind.
	 * @param level - Its class level.
	 * @param count - How many to pick.
	 * @param featureId - The feature it comes from, or null.
	 */
	const add = (kind: ChoiceKind, level: number, count = 1, featureId: string | null = null) =>
		out.push({ key: `${cls.classId}:${kind}:${level}`, kind, classId: cls.classId, level, count, featureId });
	// The class's Weapon Mastery feature, whatever level it comes at.
	let masteryFeature: string | undefined;
	for (let level = 1; level <= to && !masteryFeature; level++) {
		masteryFeature = featuresAt(cls.progression, level).find((id) => /^weapon mastery$/i.test(features[id]?.name ?? ""));
	}
	const book = spellbookGains(cls, features);
	for (let level = from + 1; level <= to; level++) {
		const ids = featuresAt(cls.progression, level);
		/**
		 * The feature gained at this level whose name matches.
		 *
		 * @param re - The name pattern.
		 * @returns Its id, or undefined.
		 */
		const named = (re: RegExp) => ids.find((id) => re.test(features[id]?.name ?? ""));
		if (level === SUBCLASS_LEVEL) add("subclass", level, 1, named(/subclass/i) ?? null);
		const fighting = named(/^fighting style$/i);
		if (fighting) add("fightingStyle", level, 1, fighting);
		const asi = named(/^ability score improvement$/i);
		if (asi) add("asi", level, 1, asi);
		const boon = named(/^epic boon$/i);
		if (boon) add("epicBoon", level, 1, boon);
		const mastery = weaponMasteryCount(cls, features, level) - weaponMasteryCount(cls, features, level - 1);
		// Later masteries come from the class table, not a new feature: they belong to the Weapon Mastery feature gained earlier.
		if (mastery > 0) add("weaponMastery", level, mastery, masteryFeature ?? null);
		const cantrips = cantripCount(cls, features, level) - cantripCount(cls, features, level - 1);
		if (cantrips > 0) add("cantrips", level, cantrips);
		if (book) {
			add("spellbook", level, level === 1 ? book.first : book.later);
		} else {
			const spells = preparedCount(cls, features, level) - preparedCount(cls, features, level - 1);
			if (spells > 0) add("spells", level, spells);
		}
		out.push(...subclassChoices(cls, features, level, !!book));
	}
	const prepared = book ? preparedCount(cls, features, to) - preparedCount(cls, features, from) : 0;
	// The key keeps the first level, not the last, so changing the starting level in the builder keeps the picks.
	if (prepared > 0) out.push({ key: `${cls.classId}:prepared:${from + 1}`, kind: "prepared", classId: cls.classId, level: to, count: prepared, featureId: null });
	return out;
}

/**
 * The highest spell level a class can prepare at a class level (from its spell slot or pact slot columns).
 *
 * @param casterType - The class's caster type.
 * @param level - The class level.
 * @returns 0 for none, else 1–9.
 */
export function maxSpellLevel(casterType: string | null, level: number): number {
	if (level < 1) return 0;
	if (casterType === "PACT") return pactMagicSlots(level)?.level ?? 0;
	if (casterType !== "FULL" && casterType !== "HALF" && casterType !== "THIRD") return 0;
	const slots = maxSpellSlots(effectiveCasterLevel([{ casterType, classLevel: level } as ClassCasterInfo]));
	return Object.keys(slots).length;
}

/** One class's level and caster type, for spell slots. */
export interface SlotClass {
	casterType: string | null;
	level: number;
}

/**
 * Spell slots for a set of classes: the shared table from the casters'
 * combined level, plus a pact pool for Warlock levels. Slots used before
 * stay used (current goes up only by what the maximum gained).
 *
 * @param classes - Each class's caster type and level.
 * @param before - The slots now (empty for a new character).
 * @param byHand - The numbers set by hand; a pool set by hand keeps its number.
 * @returns The new slots.
 */
export function spellSlotsFor(classes: SlotClass[], before: Record<string, SpellSlotLevel>, byHand: NumberOverrides = {}): Record<string, SpellSlotLevel> {
	const casters = classes
		.filter((c) => c.casterType === "FULL" || c.casterType === "HALF" || c.casterType === "THIRD")
		.map((c) => ({ casterType: c.casterType, classLevel: c.level }) as ClassCasterInfo);
	const fresh: Record<string, SpellSlotLevel> = maxSpellSlots(effectiveCasterLevel(casters));
	const pactLevel = classes.filter((c) => c.casterType === "PACT").reduce((sum, c) => sum + c.level, 0);
	const pact = pactMagicSlots(pactLevel);
	if (pact) fresh.pact = { current: pact.count, max: pact.count };
	const out: Record<string, SpellSlotLevel> = {};
	for (const [key, slot] of Object.entries(fresh)) {
		const old = before[key];
		out[key] = old ? { max: slot.max, current: Math.max(0, Math.min(slot.max, old.current + (slot.max - old.max))) } : slot;
	}
	for (const [key, slot] of Object.entries(withSlotsByHand(before, byHand))) if (numberKeys.slots(key) in byHand) out[key] = slot;
	return out;
}

/**
 * Total point buy cost of a set of scores.
 *
 * @param scores - The scores (8–15 each).
 * @returns The points spent, or null when a score is outside 8–15.
 */
export function pointBuyCost(scores: AbilityScores): number | null {
	let total = 0;
	for (const a of ABILITIES) {
		const cost = POINT_BUY_COST[scores[a]];
		if (cost === undefined) return null;
		total += cost;
	}
	return total;
}

/**
 * Rolls one ability score: 4d6, dropping the lowest.
 *
 * @param die - Rolls one d6 (1–6).
 * @returns The four dice and the total of the highest three.
 */
export function roll4d6(die: () => number): { dice: number[]; total: number } {
	const dice = [die(), die(), die(), die()];
	const kept = [...dice].sort((a, b) => b - a).slice(0, 3);
	return { dice, total: kept.reduce((s, d) => s + d, 0) };
}

/** How a background's bonus is split: +2 and +1, or +1 to three. */
export type BonusSplit = "twoOne" | "oneOneOne";

/**
 * The abilities a background lets the player raise, from its Ability Scores feature ("Strength, Dexterity, Constitution").
 *
 * @param features - The background's feature rows.
 * @returns The abilities; empty when it lists none.
 */
export function backgroundAbilities(features: { name: string; description: string | null; featureType?: string }[]): AbilityKey[] {
	const row = features.find((f) => f.featureType === "BACKGROUND_ASI" || /^ability scores?$/i.test(f.name));
	return row ? abilitiesIn(row.description ?? "") : [];
}

/**
 * Whether a background bonus is complete and allowed: +2/+1 to two different listed abilities, or +1 to three.
 *
 * @param bonus - The bonus by ability.
 * @param split - The split chosen.
 * @param allowed - The background's abilities (any ability when empty).
 * @returns True when valid.
 */
export function bonusValid(bonus: Partial<Record<AbilityKey, number>>, split: BonusSplit, allowed: AbilityKey[]): boolean {
	const entries = Object.entries(bonus).filter(([, v]) => (v ?? 0) > 0) as [AbilityKey, number][];
	if (allowed.length && entries.some(([a]) => !allowed.includes(a))) return false;
	const values = entries.map(([, v]) => v).sort((a, b) => b - a);
	return split === "twoOne" ? values.length === 2 && values[0] === 2 && values[1] === 1 : values.length === 3 && values.every((v) => v === 1);
}

/**
 * A default background bonus: +2 to the first listed ability and +1 to the second, or +1 to the first three.
 *
 * @param split - The split.
 * @param allowed - The background's abilities.
 * @returns The bonus; empty when the background lists too few.
 */
export function defaultBonus(split: BonusSplit, allowed: AbilityKey[]): Partial<Record<AbilityKey, number>> {
	if (split === "twoOne") return allowed.length >= 2 ? { [allowed[0]]: 2, [allowed[1]]: 1 } : {};
	return allowed.length >= 3 ? { [allowed[0]]: 1, [allowed[1]]: 1, [allowed[2]]: 1 } : {};
}

/**
 * Adds bonuses to scores.
 *
 * @param scores - The scores.
 * @param bonuses - Bonuses by ability (each list adds up).
 * @returns The new scores.
 */
export function withBonuses(scores: AbilityScores, ...bonuses: Partial<Record<AbilityKey, number>>[]): AbilityScores {
	const out = { ...scores };
	for (const b of bonuses) for (const a of ABILITIES) out[a] += b[a] ?? 0;
	return out;
}

/**
 * Whether an Ability Score Improvement is complete and allowed: +2 to one or
 * +1 to two, with no score going past 20.
 *
 * @param asi - The increases by ability.
 * @param scores - The scores before it.
 * @returns True when valid.
 */
export function asiValid(asi: Partial<Record<AbilityKey, number>>, scores: AbilityScores): boolean {
	const entries = (Object.entries(asi) as [AbilityKey, number][]).filter(([, v]) => v > 0);
	const total = entries.reduce((s, [, v]) => s + v, 0);
	if (total !== 2 || entries.some(([, v]) => v > 2)) return false;
	return entries.every(([a, v]) => scores[a] + v <= ASI_CAP);
}

/**
 * The fixed hit point gain for one level: half the die plus one.
 *
 * @param hitDie - The die size.
 * @returns The gain before Constitution.
 */
export function fixedHp(hitDie: number): number {
	return Math.floor(hitDie / 2) + 1;
}

/** One level's hit points, for the HP rolls table. */
export interface HpLevel {
	classId: string;
	/** The level in that class (1 and up). */
	classLevel: number;
	characterLevel: number;
	method: "max" | "average" | "rolled";
	/** The die result (or fixed value) before Constitution. */
	rollValue: number;
}

/** Rolled hit dice by class level ({@link hpRollKey}), so a roll stays with the class whose die it came from. */
export type HpRolls = Record<string, number>;

/**
 * The key a class level's hit die roll is kept under.
 *
 * @param classId - The class.
 * @param classLevel - The level in that class.
 * @returns "<classId>:<classLevel>".
 */
export function hpRollKey(classId: string, classLevel: number): string {
	return `${classId}:${classLevel}`;
}

/**
 * Hit points for every level a new character starts with: the die's maximum
 * at level 1, then the fixed value or a roll for each later level, the first
 * class's levels first. A level with no roll of its own takes the fixed value.
 *
 * @param classes - Each class's id, hit die and level, first class first.
 * @param rolls - Die results by class level, or null for the fixed value.
 * @returns One entry per character level.
 */
export function startingHp(classes: { classId: string; hitDie: number; level: number }[], rolls: HpRolls | null): HpLevel[] {
	const out: HpLevel[] = [];
	for (const c of classes) {
		for (let i = 0; i < c.level; i++) {
			const characterLevel = out.length + 1;
			const classLevel = i + 1;
			if (characterLevel === 1) out.push({ classId: c.classId, classLevel, characterLevel, method: "max", rollValue: c.hitDie });
			else {
				const roll = rolls?.[hpRollKey(c.classId, classLevel)];
				out.push(
					roll !== undefined && roll !== null
						? { classId: c.classId, classLevel, characterLevel, method: "rolled", rollValue: Math.max(1, Math.min(c.hitDie, roll)) }
						: { classId: c.classId, classLevel, characterLevel, method: "average", rollValue: fixedHp(c.hitDie) },
				);
			}
		}
	}
	return out;
}

/**
 * Maximum HP from HP levels and a Constitution modifier (each level gains at least 1).
 *
 * @param levels - The HP levels.
 * @param conMod - The Constitution modifier.
 * @returns The total.
 */
export function hpTotal(levels: Pick<HpLevel, "rollValue">[], conMod: number): number {
	return levels.reduce((s, l) => s + Math.max(1, l.rollValue + conMod), 0);
}

/**
 * A name made comparable: lower case, no punctuation, no plural "s".
 *
 * @param name - The name.
 * @returns The key.
 */
export function itemKey(name: string): string {
	return name
		.toLowerCase()
		.replace(/[’']/g, "")
		.replace(/[^a-z0-9 ]+/g, " ")
		.split(/\s+/)
		.filter(Boolean)
		// "torches" → "torch", but "handaxes" → "handaxe": an axe keeps its e.
		.map((w) => (w.length > 3 && w.endsWith("es") && /(ch|sh|x|s)es$/.test(w) && !w.endsWith("axes") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
		.join(" ");
}

/** Item rows' keys: matching a name compares it with every item, many times over. A row that's no longer used drops out by itself. */
const rowKeys = new WeakMap<object, string>();

/**
 * An item row's name as a key (see {@link itemKey}), worked out once per row.
 *
 * @param item - The row.
 * @returns The key.
 */
export function rowKey(item: { name: string }): string {
	let key = rowKeys.get(item);
	if (key === undefined) {
		key = itemKey(item.name);
		rowKeys.set(item, key);
	}
	return key;
}

/**
 * Finds the item an equipment line names ("Javelins", "Arcane Focus (Quarterstaff)", "Arrows" for "Arrows (20)").
 *
 * @param name - The name in the line.
 * @param items - The items to look in.
 * @returns The item, or null when none matches.
 */
export function matchItem<T extends { name: string }>(name: string, items: readonly T[]): T | null {
	const byKey = new Map<string, T>();
	for (const item of items) if (!byKey.has(rowKey(item))) byKey.set(rowKey(item), item);
	const inner = name.match(/\(([^)]+)\)/)?.[1];
	const outer = name.replace(/\([^)]*\)/g, "").trim();
	for (const candidate of [name, outer, inner]) {
		if (!candidate) continue;
		const hit = byKey.get(itemKey(candidate));
		if (hit) return hit;
	}
	// A stack the compendium names with its size: "Arrows" finds "Arrows (20)".
	for (const item of items) {
		if (itemStackSize(item.name) > 1 && itemKey(item.name.replace(/\([^)]*\)/g, "").trim()) === itemKey(outer || name)) return item;
	}
	return null;
}

/**
 * How many pieces one of an item is, when its name gives a stack size ("Arrows (20)" → 20).
 *
 * @param name - The item's name.
 * @returns The stack size, or 1.
 */
export function itemStackSize(name: string): number {
	const n = Number(name.match(/\((\d+)\)\s*$/)?.[1]);
	return Number.isFinite(n) && n > 1 ? n : 1;
}

/**
 * The number of class skills a class picks and the skills it picks from
 * ("Choose 2: Athletics, Insight, … or Religion"; "Choose any 3 skills").
 *
 * @param traits - The class's core traits rows.
 * @param allSkills - Every skill name, for "any".
 * @returns The count and options (skill names as written); count 0 when unreadable.
 */
export function classSkillChoices(traits: Record<string, string>, allSkills: readonly string[]): { count: number; options: string[] } {
	const text = traits["Skill Proficiencies"] ?? "";
	const m = text.match(/choose\s+(?:any\s+)?(\d+)/i);
	if (!m) return { count: 0, options: [] };
	const count = parseInt(m[1], 10);
	const list = text.split(":")[1];
	if (!list || /\bany\b/i.test(text)) return { count, options: [...allSkills] };
	const options = list
		.replace(/\.$/, "")
		.split(/,\s*|\s+or\s+/)
		.map((s) => s.replace(/^or\s+/i, "").replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.map((s) => allSkills.find((k) => k.replace(/\s+/g, "").toLowerCase() === s.replace(/\s+/g, "").toLowerCase()) ?? s);
	return { count, options };
}
