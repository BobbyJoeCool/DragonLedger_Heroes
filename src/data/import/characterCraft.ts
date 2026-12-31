/**
 * Reads a Character Craft 5.5e character export (one JSON file per character).
 * The format isn't documented: it was worked out from the sample characters in
 * the app's public repository and an export with a character in play. Things to know about it:
 *
 * - A value that is the default is left out: no `level` on a class means 1, no `prepared` on a spell means it isn't.
 * - Content ids differ per rules package ("paladin_[2024]", "monk_monk"), so everything is matched by name.
 * - A class lists every feature it ever gives; `featuresAndTraits` holds the ones the character has.
 * - `hitDice` is every hit die, `hitDiceSpent` the ones used.
 * - `maxHP` leaves out what features add; the ability scores already have everything in them.
 */

import { SKILLS, abilityModifier, proficiencyBonus } from "../../engine/abilities";
import { MAX_LEVEL } from "../../engine/builder";
import { addFreeCasts } from "../../engine/freeCasts";
import { featureResourceKey } from "../../engine/features";
import { levelHp } from "../../engine/hp";
import { maxSpellSlots, pactMagicSlots } from "../../engine/spells";
import { EMPTY_COMBAT, normalizeVitals } from "../../engine/vitals";
import {
	ABILITY_KEYS,
	type AbilityScores,
	type CharacterClass,
	type CharacterDetails,
	type CharacterFeature,
	type CharacterHpRoll,
	type CharacterNote,
	type CharacterSettings,
	type ConditionEntry,
	type InventoryEntry,
	type KnownSpellEntry,
	type ProficiencyChoice,
	type SkillEntry,
} from "../../types/character";
import type { AbilityKey, MechanicalEffect } from "../../types/mechanicalEffects";
import type { CharacterBundle } from "../characterExport";
import { comparedName, plainName } from "./match";
import { BACKPACK_POUNDS, NOT_FEATURES, linkSite, readHpRolls, withoutEdition } from "./shared";
import { ImportError, SUBCLASS_FEATURE, idName, nameId, type FreeCastRow, type ImportedCharacter, type ReadFile } from "./types";

/** A JSON object. Nothing in it can be trusted to have the right type. */
type Json = Record<string, unknown>;

/** Said about any file that isn't one of these characters. */
const WRONG_FILE = "This file isn't a Character Craft character export.";

/** The file's ability names, in the order of {@link ABILITY_KEYS}. */
const ABILITY_NAMES = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];

/** Coins in copper pieces, by the file's price codes. */
const COPPER: Record<string, number> = { CP: 1, SP: 10, EP: 50, GP: 100, PP: 1000 };

/** Classes whose every level counts toward the spell slots that classes share. */
const FULL_CASTERS = /^(bard|cleric|druid|sorcerer|wizard)$/i;

/** Classes that count half their levels. */
const HALF_CASTERS = /^(artificer|paladin|ranger)$/i;

/** Class texts about how to take the class, which the app lists among its features. */
const HOW_TO_START = /^becoming an? .+ character$/i;

/**
 * A value as an object.
 *
 * @param value - Anything.
 * @returns The object, or an empty one.
 */
function obj(value: unknown): Json {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

/**
 * The objects in a list.
 *
 * @param value - Anything.
 * @returns Its objects; none when it isn't a list.
 */
function objs(value: unknown): Json[] {
	return Array.isArray(value) ? value.filter((x) => typeof x === "object" && x !== null && !Array.isArray(x)) : [];
}

/**
 * A value as text.
 *
 * @param value - Anything.
 * @returns The trimmed text, or "".
 */
function str(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

/**
 * A value as a number. The app writes some numbers as text.
 *
 * @param value - Anything.
 * @param fallback - Used when it isn't a number.
 * @returns The number.
 */
function num(value: unknown, fallback = 0): number {
	const n = typeof value === "number" ? value : str(value) === "" ? NaN : Number(value);
	return Number.isFinite(n) ? n : fallback;
}

/**
 * A value as a whole number of at least 0.
 *
 * @param value - Anything.
 * @param fallback - Used when it isn't a number.
 * @returns The number.
 */
function count(value: unknown, fallback = 0): number {
	return Math.max(0, Math.trunc(num(value, fallback)));
}

/**
 * A name without the rules version and class level: "Shield [2024]", "Level 1: Rage", "Origin: Alert".
 *
 * @param value - The name in the file.
 * @returns The plain name.
 */
function plain(value: unknown): string {
	return withoutEdition(str(value).replace(/\s*\[(?:2014|2024|5\.5e?)\]/gi, "")).replace(/^Origin: /i, "");
}

/**
 * The names marked true in an object ("skillProficiencies": {"Arcana": true, "Stealth": false}).
 *
 * @param value - The object.
 * @returns The names.
 */
function marked(value: unknown): string[] {
	return Object.entries(obj(value)).flatMap(([name, on]) => (on === true ? [name] : []));
}

/** What a formula can use. */
interface Numbers {
	scores: AbilityScores;
	/** The character's level. */
	level: number;
	/** Levels by class name, in lower case. */
	classLevels: Map<string, number>;
}

/**
 * The value of a formula: numbers and names joined by "+", "-" and "*" ("5*classlevel:paladin", "pb", "level+wis").
 *
 * @param formula - The formula, or a plain number.
 * @param numbers - What it can use.
 * @returns The value, or null when it's empty or holds something else, such as dice or a condition.
 */
function formulaValue(formula: unknown, { scores, level, classLevels }: Numbers): number | null {
	const text = String(typeof formula === "number" ? formula : str(formula)).toLowerCase().replace(/\s+/g, "");
	if (!text) return null;
	/**
	 * One number or name.
	 *
	 * @param word - The word.
	 * @returns Its value; not a number when it isn't known.
	 */
	const wordValue = (word: string): number => {
		if (/^\d+(\.\d+)?$/.test(word)) return Number(word);
		if (word === "pb") return proficiencyBonus(level);
		if (word === "level") return level;
		if (word.startsWith("classlevel:")) return classLevels.get(word.slice("classlevel:".length)) ?? NaN;
		// "wis" or "wisdom" is the modifier.
		const ability = ABILITY_NAMES.findIndex((name) => name.toLowerCase() === word || name.slice(0, 3).toLowerCase() === word);
		return ability < 0 ? NaN : abilityModifier(scores[ABILITY_KEYS[ability]]);
	};
	// Every "-" becomes "+-", so the text only has to be split at "+".
	const value = text
		.replace(/^\+/, "")
		.replace(/(?!^)-/g, "+-")
		.split("+")
		.reduce((sum, part) => sum + part.replace(/^-/, "").split("*").reduce((product, word) => product * wordValue(word), part.startsWith("-") ? -1 : 1), 0);
	return Number.isFinite(value) ? Math.trunc(value) : null;
}

/** One feature and where it was found. */
interface Found {
	json: Json;
	name: string;
	/** Shown before the feature's summary: the class, species or background it came with, or "Feat". */
	source: string;
	/** The place of its class in the list; undefined when it isn't from a class. */
	classIndex?: number;
	/** The species gives it. */
	ofSpecies?: true;
}

/** A counter on a feature, such as Rage or Sorcery Points. */
interface Counter {
	name: string;
	max: number;
	spent: number;
	resetOn: "shortRest" | "longRest";
}

/**
 * The counters of a feature. The file has their maximum per level ("customFields": {"Rage": {"1": "2", "9": "3"}})
 * and what was spent under the same level key.
 *
 * @param feature - The feature.
 * @param level - The level that decides the maximum: the class's, or the character's for anything else.
 * @param numbers - For maximums written as a formula.
 * @param allSpent - What was spent on every counter, which older exports keep on the character instead of on the feature.
 * @returns The counters that come back on a rest. Others are notes, or the uses of an item.
 */
function countersOf(feature: Json, level: number, numbers: Numbers, allSpent: Json): Counter[] {
	return Object.entries(obj(feature.customFields)).flatMap(([name, value]): Counter[] => {
		const field = obj(value);
		const key = Object.keys(field)
			.map(Number)
			.filter((k) => k >= 1 && k <= level)
			.sort((a, b) => b - a)[0];
		const max = key === undefined ? null : formulaValue(field[key], numbers);
		const recovery = obj(field.recovery);
		/**
		 * Whether a rest gives uses back.
		 *
		 * @param rest - What the file says about it: "all", a number, or nothing.
		 * @returns True when it does.
		 */
		const gives = (rest: unknown) => str(rest) === "all" || num(rest) > 0;
		if (max === null || (!gives(recovery.shortRest) && !gives(recovery.longRest))) return [];
		// Many give one use back on a short rest and all of them on a long one. The app has one or the other, so those wait for the long rest.
		const resetOn = str(recovery.shortRest) === "all" || !gives(recovery.longRest) ? "shortRest" : "longRest";
		// A maximum from an ability modifier is never less than 1.
		const most = Math.max(1, max);
		// The feature's own number wins, even when it's 0.
		const own = obj(obj(feature.spentCustomFields)[name]);
		const spent = key in own ? own[key] : obj(allSpent[name])[key];
		return [{ name, max: most, spent: Math.min(most, count(spent)), resetOn }];
	});
}

/**
 * What a counter is called on the sheet: "Innate Sorcery Uses" and "Innate Sorcery 2024" are just "Innate Sorcery".
 *
 * @param counter - The counter.
 * @returns The name.
 */
function counterName({ name }: Counter): string {
	return plain(name).replace(/(.) uses$/i, "$1");
}

/**
 * The parts of the sheet a feature changes by itself. The app only applies what's saved on the
 * character, so nothing here is added twice by the matched content.
 *
 * @param feature - The feature.
 * @param numbers - For bonuses written as a formula.
 * @returns The effects, or null when there are none.
 */
function effectsOf(feature: Json, numbers: Numbers): MechanicalEffect[] | null {
	const out: MechanicalEffect[] = [];
	// "level" is a bonus for every level, as from Dwarven Toughness: it keeps growing.
	const perLevel = str(feature.bonusHitPoints).toLowerCase() === "level";
	const hp = perLevel ? 1 : formulaValue(feature.bonusHitPoints, numbers);
	if (hp) out.push({ type: "FlatBonus", id: "hp", target: "maxHp", amount: hp, ...(perLevel ? { perLevel } : {}) });
	// "pb" is the proficiency bonus, as from the Alert feat: it grows with the level.
	const byProficiency = str(feature.bonusInitiative).trim().toLowerCase() === "pb";
	const initiative = byProficiency ? 0 : formulaValue(feature.bonusInitiative, numbers);
	if (byProficiency) out.push({ type: "FlatBonus", id: "initiative", target: "initiative", amount: 0, proficiency: true });
	if (initiative) out.push({ type: "FlatBonus", id: "initiative", target: "initiative", amount: initiative });
	const speed = formulaValue(feature.bonusSpeed, numbers);
	if (speed) out.push({ type: "SpeedModifier", id: "speed", mode: "walk", amount: speed, operation: "add" });
	// Unarmored Defense: 10, Dexterity (always counted) and the marked abilities, so it follows the scores. The sheet uses it
	// only without body armor. The Monk's, the one with Wisdom, doesn't allow a shield either.
	const toAc = ABILITY_KEYS.filter((_, i) => obj(feature.attributesToAc)[ABILITY_NAMES[i]] === true && ABILITY_NAMES[i] !== "Dexterity");
	if (toAc.length) {
		out.push({ type: "AC", id: "ac", mode: "formula", formula: plain(feature.name) || "Unarmored Defense", amount: 10, abilities: ["DEX", ...toAc], requiresUnarmored: true, ...(toAc.includes("WIS") ? { requiresNoShield: true } : {}) });
	}
	const damageTypes = Array.isArray(feature.resistances) ? feature.resistances.map((r) => str(r).toLowerCase()).filter(Boolean) : [];
	if (damageTypes.length) out.push({ type: "DamageResistance", id: "resistance", damageTypes, level: "resistance" });
	return out.length ? out : null;
}

/**
 * The class rows.
 *
 * @param list - The file's classes.
 * @param active - The features the character has, which can name the subclass.
 * @param name - The character's name, for the error.
 * @returns One row per class, in the file's order (the first is the one the character started in).
 * @throws ImportError when there is none, one is listed twice, or the levels total more than 20.
 */
function readClasses(list: Json[], active: Json[], name: string): CharacterClass[] {
	if (!list.length) throw new ImportError(`${name} has no class in this file, so it can't be imported.`);
	let levels = 0;
	const rows = list.map((k, order): CharacterClass => {
		const className = plain(k.name) || "Unnamed class";
		const chosen = Object.values(obj(k.subClasses))
			.flatMap(objs)
			.find((s) => str(s.subClassId) && str(s.subClassId) === str(k.selectedSubclassId));
		// Without a marked subclass, the feature "Paladin Subclass: Oath of Devotion" tells.
		const listed = active.map((f) => plain(f.name)).find((f) => f.toLowerCase().startsWith(`${className.toLowerCase()} subclass: `));
		const subclass = plain(chosen?.name) || plain(listed && SUBCLASS_FEATURE.exec(listed)?.[1]);
		const level = Math.max(1, count(k.level, 1));
		levels += level;
		return { id: "", characterId: "", classId: nameId(className), subclassId: subclass ? nameId(subclass) : null, level: Math.min(MAX_LEVEL, level), order };
	});
	if (new Set(rows.map((r) => r.classId.toLowerCase())).size !== rows.length) throw new ImportError(`${name} has the same class twice in this file.`);
	if (levels > MAX_LEVEL) throw new ImportError(`${name} is above level ${MAX_LEVEL} in this file.`);
	return rows;
}

/**
 * The hit point records: the ones in the file when they explain its maximum, otherwise the maximum shared out over the levels.
 *
 * @param total - The file's maximum, without what features add.
 * @param list - The file's classes.
 * @param classes - Their rows, in the same order.
 * @param dice - Each class's hit die, in the same order.
 * @param conMod - The Constitution modifier.
 * @returns One record per level.
 */
function readRolls(total: number, list: Json[], classes: CharacterClass[], dice: number[], conMod: number): CharacterHpRoll[] {
	// Each class has what its own levels added, Constitution included.
	const adds = classes.flatMap(({ classId, level }, i) => Array.from({ length: level }, (_, l) => ({ classId, add: num(obj(list[i].hpGainedPerLevel)[l + 1]) })));
	const usable = adds.every(({ add }) => add >= levelHp(1, conMod)) && adds.reduce((sum, a) => sum + a.add, 0) === total;
	if (!usable) return readHpRolls(total, classes, dice, conMod);
	return adds.map(({ classId, add }, i) => ({ id: "", characterId: "", classId, characterLevel: i + 1, method: i === 0 ? "max" : "rolled", rollValue: add - conMod, conModifierSnapshot: conMod }));
}

/**
 * The hit dice spent.
 *
 * @param spent - The file's text for them ("1d6", or "2d10, 1d8"). Its `hitDice` is every die the character has, spent or not.
 * @param classes - The class rows.
 * @param dice - Each class's hit die, in the same order.
 * @returns The dice spent by class id (applyFixes in match.ts turns them into dice).
 */
function readHitDice(spent: string, classes: CharacterClass[], dice: number[]): Record<string, number> {
	const bySize = new Map([...spent.matchAll(/(\d+)d(\d+)/gi)].map((m) => [Number(m[2]), Number(m[1])]));
	const out: Record<string, number> = {};
	classes.forEach(({ classId, level }, i) => {
		// Two classes can have the same die: the first takes what it can, the next one the rest.
		const left = bySize.get(dice[i]) ?? 0;
		const mine = Math.min(level, left);
		bySize.set(dice[i], left - mine);
		if (mine > 0) out[classId] = mine;
	});
	return out;
}

/**
 * Text from the app's text editor, which keeps it as a list of pieces: [{"insert": "Hello\\n"}].
 *
 * @param value - The list as JSON text, or plain text.
 * @returns The text without its formatting.
 */
function editorText(value: unknown): string {
	const raw = str(value);
	try {
		const pieces: unknown = JSON.parse(raw);
		// A piece that isn't text is a picture or a line.
		if (Array.isArray(pieces)) return objs(pieces).map((p) => (typeof p.insert === "string" ? p.insert : "")).join("").trim();
	} catch {
		// Not JSON, so it's plain text.
	}
	return raw;
}

/**
 * A date the app wrote.
 *
 * @param value - "2026-12-24T06:06:58.578099", in the device's own time.
 * @returns Milliseconds, or null when it isn't a date.
 */
function dateOf(value: unknown): number | null {
	// It writes millionths of a second; dates here only go to thousandths, and the phone's engine may refuse more.
	const ms = Date.parse(str(value).replace(/(\.\d{3})\d+/, "$1"));
	return Number.isFinite(ms) ? ms : null;
}

/**
 * The notes, and the Treasure text as a note of its own, because the sheet has no place for it.
 *
 * @param c - The character.
 * @returns The notes. Their pictures are left out: the file only has where they are on the other device.
 */
function readNotes(c: Json): CharacterNote[] {
	const rows = objs(c.notes).map((n) => ({
		title: str(n.title),
		body: editorText(n.content),
		tags: Array.isArray(n.tags) ? n.tags.map(str).filter(Boolean) : [],
		pinned: n.isImportant === true,
		noteDate: dateOf(n.createdAt),
		updatedAt: dateOf(n.updatedAt) ?? 0,
	}));
	const treasure = editorText(c.treasure);
	if (treasure) rows.push({ title: "Treasure", body: treasure, tags: [], pinned: false, noteDate: null, updatedAt: 0 });
	return rows.filter((n) => n.title || n.body).map((n, i) => ({ ...n, id: `cc-note-${i}`, characterId: "", sortOrder: i, sessionNumber: null }));
}

/** The file's Exhaustion: a condition of its own for each level ("Exhaustion 3"). */
const EXHAUSTION = /^exhaustion(?:\s+(\d+))?$/i;

/**
 * The conditions, and the Exhaustion level, which the sheet keeps apart from them.
 *
 * @param c - The character.
 * @returns The conditions, each once, and the level from 0 to 6.
 */
function readConditions(c: Json): Pick<CharacterBundle["state"], "conditions" | "exhaustionLevel"> {
	const conditions = new Map<string, ConditionEntry>();
	let exhaustionLevel = 0;
	for (const row of objs(c.conditions)) {
		const name = plain(row.name);
		if (!name) continue;
		const exhaustion = EXHAUSTION.exec(name);
		if (exhaustion) {
			// Several levels can be on at once. They aren't added up: "Exhaustion 3" already is all three.
			exhaustionLevel = Math.min(6, Math.max(exhaustionLevel, count(exhaustion[1], 1)));
			continue;
		}
		// At 0 hit points the sheet adds Unconscious itself, and takes it away again after healing.
		if (/^unconscious$/i.test(name) && count(c.currentHP, 1) === 0) continue;
		if (conditions.has(name.toLowerCase())) continue;
		conditions.set(name.toLowerCase(), { conditionContentId: nameId(name) });
	}
	return { conditions: [...conditions.values()], exhaustionLevel };
}

/**
 * The skills the character is proficient in. Written on each skill, so they stay right whatever
 * the class and background are matched to. The file's list also has saving throws, which the class gives.
 *
 * @param c - The character.
 * @param features - Its features, which can add proficiency, Expertise or half proficiency.
 * @returns One changed skill row per skill.
 */
function readSkills(c: Json, features: Json[]): SkillEntry[] {
	const levels = new Map<string, ProficiencyChoice>();
	// Lowest first, so a better one replaces it.
	for (const name of [c, ...features].flatMap((f) => marked(f.halfSkillProficiency))) levels.set(plainName(name), "half");
	for (const name of [c, ...features].flatMap((f) => marked(f.skillProficiencies))) levels.set(plainName(name), "full");
	for (const name of [c, ...features].flatMap((f) => marked(f.skillExpertise))) levels.set(plainName(name), "expertise");
	return Object.entries(SKILLS).flatMap(([key, ability]): SkillEntry[] => {
		const proficiency = levels.get(key.toLowerCase());
		return proficiency ? [{ id: key, kind: "skill", baseKey: key, name: null, ability, proficiency, description: null }] : [];
	});
}

/**
 * An ability by the file's name for it.
 *
 * @param value - "Charisma".
 * @returns Its key, or undefined.
 */
function abilityOf(value: unknown): AbilityKey | undefined {
	return ABILITY_KEYS[ABILITY_NAMES.indexOf(str(value))];
}

/**
 * Whether a spell on a feature is really a Metamagic option: the app keeps those as spells.
 *
 * @param spell - The spell.
 * @returns True for an option.
 */
function isMetamagic(spell: Json): boolean {
	return str(spell.school) === "Metamagic";
}

/** The spellbook, and the counters that became free casts. */
interface Spells {
	knownSpells: KnownSpellEntry[];
	/** By feature: the content id of the spell each counter pays for, by the counter's name. */
	usedCounters: Map<Json, Map<string, string>>;
}

/** A feature that brings a spell, and the counter that pays for casting it without a slot, if any. */
interface Giver {
	feature: Found;
	counter?: Counter;
}

/**
 * A spell's free casts with one more feature's added.
 *
 * @param had - The free casts the spell has already.
 * @param giver - The feature, if any.
 * @returns All of them, each under its feature's name, or undefined when there are none.
 */
function addCasts(had: KnownSpellEntry["freeCasts"], giver: Giver | undefined): KnownSpellEntry["freeCasts"] {
	return giver?.counter ? addFreeCasts(had, [{ name: giver.feature.name, used: giver.counter.spent, max: giver.counter.max }]) : had;
}

/**
 * The spellbook: the character's own list, and the spells its features bring.
 *
 * @param c - The character.
 * @param list - The file's classes.
 * @param classes - Their rows, in the same order.
 * @param found - The features.
 * @param countersIn - The counters of one of them.
 * @returns The spells, each listed once per class, species and feat.
 */
function readSpells(c: Json, list: Json[], classes: CharacterClass[], found: Found[], countersIn: (f: Found) => Counter[]): Spells {
	const out = new Map<string, KnownSpellEntry>();
	const usedCounters: Spells["usedCounters"] = new Map();
	/**
	 * Adds a spell of a class, unless the class has it already.
	 *
	 * @param spell - The spell.
	 * @param classId - The class.
	 * @param always - It's always prepared.
	 * @param giver - The feature that brings it, if any.
	 */
	const addToClass = (spell: Json, classId: string, always: boolean, giver?: Giver) => {
		const contentId = nameId(plain(spell.title));
		const cantrip = count(spell.level) === 0;
		const key = `${classId}|${contentId}`.toLowerCase();
		const had = out.get(key);
		const alwaysPrepared = always || !!had?.alwaysPrepared;
		const freeCasts = addCasts(had?.freeCasts, giver);
		out.set(key, { contentId, isPrepared: cantrip || alwaysPrepared || spell.prepared === true || !!had?.isPrepared, source: "class", sourceClassId: classId, usesSlot: !cantrip, ...(alwaysPrepared && !cantrip ? { alwaysPrepared } : {}), ...(freeCasts ? { freeCasts } : {}) });
	};
	/**
	 * Adds a spell of the species or a feat.
	 *
	 * @param spell - The spell.
	 * @param feat - The feat's name; omit for the species' own spells.
	 * @param giver - The feature that brings it, if any.
	 */
	const addToOther = (spell: Json, feat?: string, giver?: Giver) => {
		const contentId = nameId(plain(spell.title));
		// The species' ability is only for its own spells: a feat has one of its own.
		const castingAbility = abilityOf(spell.spellcastingAttribute) ?? (feat ? undefined : abilityOf(obj(c.species).spellAbility));
		const key = `${feat ? `feat:${feat}` : "species"}|${contentId}`.toLowerCase();
		const had = out.get(key);
		const freeCasts = addCasts(had?.freeCasts, giver);
		out.set(key, {
			...had,
			contentId,
			isPrepared: true,
			source: "racial",
			...(feat ? { sourceName: feat } : {}),
			usesSlot: count(spell.level) > 0,
			...(freeCasts ? { freeCasts } : {}),
			...(castingAbility ? { castingAbility } : {}),
		});
	};
	// The first class that casts, for spells that don't say which class they belong to.
	const casts = list.findIndex((k) => str(k.spellAbility));
	const caster = classes[casts]?.classId;
	const casterAbility = abilityOf(list[casts]?.spellAbility);
	/**
	 * The feat a feature that isn't from a class is.
	 *
	 * @param f - The feature.
	 * @returns Its name, or undefined for a species feature.
	 */
	const featOf = (f: Found): string | undefined => (f.ofSpecies ? undefined : f.name);
	/**
	 * What gives an always prepared spell: "Always Prepared (Elf, High)" names a class, subclass, species or feature.
	 *
	 * @param by - The text.
	 * @returns The class's id, or the feat's name (none for the species), or undefined when it doesn't say.
	 */
	const giverOf = (by: string): { classId?: string; feat?: string } | undefined => {
		const name = plainName(plain(/\((.+)\)/.exec(by)?.[1]));
		if (!name) return undefined;
		const own = classes.find((k) => [k.classId, k.subclassId].some((id) => id && plainName(idName(id)) === name));
		if (own) return { classId: own.classId };
		if (plainName(plain(obj(c.species).name)) === name) return {};
		const feature = found.find((f) => plainName(f.name) === name);
		return feature && (feature.classIndex === undefined ? { feat: featOf(feature) } : { classId: classes[feature.classIndex].classId });
	};
	// Spells the list doesn't say the source of. They wait until everything that says it is in.
	const unplaced: { spell: Json; always: boolean; named: boolean }[] = [];
	for (const spell of objs(c.spells).filter((s) => plain(s.title))) {
		const by = plain(spell.preparingClass);
		const classId = classes.find((k) => k.classId.toLowerCase() === nameId(by).toLowerCase())?.classId;
		const always = /^always prepared/i.test(by);
		const giver = always ? giverOf(by) : undefined;
		if (classId) addToClass(spell, classId, false);
		else if (giver?.classId) addToClass(spell, giver.classId, true);
		else if (giver) addToOther(spell, giver.feat);
		else unplaced.push({ spell, always, named: !always && !!by });
	}
	for (const f of found) {
		const spells = objs(f.json.attachedSpells).filter((s) => plain(s.title) && !isMetamagic(s));
		/**
		 * The name of the counter that casting a spell takes from.
		 *
		 * @param spell - The spell.
		 * @returns The name, or "".
		 */
		const paidBy = (spell: Json) => (num(obj(spell.chargeCost).cost) > 0 ? str(obj(spell.chargeCost).resourceName) : "");
		for (const spell of spells) {
			// Free casts come back on a long rest, belong to one spell and cost 1 each. Any other counter stays on the feature.
			const counter = countersIn(f).find((x) => x.name === paidBy(spell) && x.resetOn === "longRest" && num(obj(spell.chargeCost).cost) === 1 && count(spell.level) > 0 && spells.filter((s) => paidBy(s) === x.name).length === 1);
			if (counter) usedCounters.set(f.json, (usedCounters.get(f.json) ?? new Map<string, string>()).set(counter.name, nameId(plain(spell.title))));
			const giver = { feature: f, counter };
			if (f.classIndex === undefined) addToOther(spell, featOf(f), giver);
			else addToClass(spell, classes[f.classIndex].classId, true, giver);
		}
	}
	for (const { spell, always, named } of unplaced) {
		// The lists can spell a name differently ("Hunter’s Mark").
		const name = plainName(plain(spell.title));
		const same = [...out].filter(([, s]) => plainName(idName(s.contentId)) === name);
		const own = abilityOf(spell.spellcastingAttribute);
		// Without an ability, or with the class's, it can be the class's own copy. Listing it twice is better than losing it.
		const canBeClass = caster && !named && (!own || own === casterAbility);
		if (!canBeClass && same.length === 1 && same[0][1].source === "racial") {
			// One feat or the species gives it, so this is that spell. This row can be the only place with the ability that was chosen.
			const [key, entry] = same[0];
			const castingAbility = entry.castingAbility ?? own;
			if (castingAbility) out.set(key, { ...entry, castingAbility });
		} else if (caster && !named) addToClass(spell, caster, always);
		// With several givers there's no telling which one it is, and each already has the spell.
		else if (same.length === 0) addToOther(spell);
	}
	return { knownSpells: [...out.values()], usedCounters };
}

/**
 * The spell slots. The file only has how many were spent, so the most comes from the class levels.
 *
 * @param c - The character.
 * @param list - The file's classes.
 * @param classes - Their rows, in the same order.
 * @param found - The features, which have the slot table of a class or subclass that casts.
 * @returns The slots by level, and `pact`.
 */
function readSlots(c: Json, list: Json[], classes: CharacterClass[], found: Found[]): CharacterBundle["state"]["spellSlots"] {
	const casters = classes.flatMap(({ level }, i) => {
		const name = plain(list[i].name);
		const table = found.find((f) => f.classIndex === i && f.json.hasPactMagic !== true && Object.keys(obj(f.json.spellSlotsPerLevel)).length)?.json.spellSlotsPerLevel;
		if (/^warlock$/i.test(name)) return [];
		if (FULL_CASTERS.test(name)) return [{ level, share: 1, table, up: false }];
		// In 2014, Paladins and Rangers learn to cast at level 2.
		if (c.uses2014RuleSet === true && level < 2 && /^(paladin|ranger)$/i.test(name)) return [];
		// 2024 rounds a Paladin's or Ranger's half up; 2014 rounds it down. An Artificer's is always rounded up.
		if (HALF_CASTERS.test(name)) return [{ level, share: 1 / 2, table, up: c.uses2014RuleSet !== true || /^artificer$/i.test(name) }];
		// Any other class with a slot table has it from a subclass such as Eldritch Knight, which counts a third.
		return table ? [{ level, share: num(list[i].spellcastingMultiplier) === 1 ? 1 : 1 / 3, table, up: false }] : [];
	});
	const [only] = casters;
	const own = casters.length === 1 ? obj(only.table)[only.level] : undefined;
	const slots: CharacterBundle["state"]["spellSlots"] = Array.isArray(own)
		? Object.fromEntries(own.slice(0, 9).flatMap((max, i) => (count(max) > 0 ? [[String(i + 1), { max: count(max), current: count(max) }]] : [])))
		: // Alone, a class's part is always rounded up; that's how its own table goes.
			maxSpellSlots(casters.reduce((sum, k) => sum + (k.up || casters.length === 1 ? Math.ceil(k.level * k.share) : Math.floor(k.level * k.share)), 0));
	const spent = Array.isArray(c.spellSlotsUsed) ? c.spellSlotsUsed : [];
	for (const [level, slot] of Object.entries(slots)) slots[level] = { max: slot.max, current: Math.max(0, slot.max - count(spent[Number(level) - 1])) };
	// A list by slot level, like the other slots; older exports have one number.
	const pactSpent = Array.isArray(c.pactMagicSlotsUsed) ? c.pactMagicSlotsUsed.reduce<number>((sum, n) => sum + count(n), 0) : count(c.pactMagicSlotsUsed);
	const pact = pactMagicSlots(classes.find((_, i) => /^warlock$/i.test(plain(list[i].name)))?.level ?? 0);
	return { ...slots, ...(pact ? { pact: { max: pact.count, current: Math.max(0, pact.count - pactSpent) } } : {}) };
}

/**
 * Everything carried.
 *
 * @param c - The character.
 * @returns The inventory. Each entry carries its own details, used if nothing in the compendium matches.
 */
function readInventory(c: Json): InventoryEntry[] {
	const inventory: InventoryEntry[] = [];
	/**
	 * Adds items, and the ones inside them.
	 *
	 * @param items - The file's items.
	 * @param containerId - The entry they're inside, if any.
	 */
	const add = (items: Json[], containerId?: string) => {
		for (const item of items) {
			// Starting equipment can keep the start of its sentence: "Choose A or B: (A) Calligrapher's Supplies".
			const name = plain(item.title).replace(/^choose .*?\(a\)\s*/i, "");
			if (!name) continue;
			const damage = objs(item.damagesList).map((d) => [str(item.originalDamageFormula) || str(d.formula), str(d.type).toLowerCase()].filter(Boolean).join(" "));
			const lines = [str(item.properties), damage.length ? `Damage: ${damage.join(", ")}` : "", num(item.ac) ? `Armor Class: ${num(item.ac)}` : "", str(item.description)];
			const type = str(item.type);
			// 0 is written on items that never had any.
			const charges = count(item.charges);
			const entry: InventoryEntry = {
				// The file's own ids can be used twice.
				id: `cc-${inventory.length}`,
				itemContentId: nameId(name),
				quantity: count(item.quantity, 1),
				equipped: item.equipped === true && !containerId,
				attuned: item.attuned === true && !containerId,
				customName: name,
				...(charges ? { charges: { max: charges, current: Math.max(0, charges - count(item.consumedCharges)) } } : {}),
				...(containerId ? { containerId } : {}),
				custom: {
					type: !type || /^others?$/i.test(type) ? "Gear" : type,
					weight: Math.max(0, num(item.weight)),
					costCp: Math.round(Object.entries(obj(item.price)).reduce((sum, [coin, amount]) => sum + Math.max(0, num(amount)) * (COPPER[coin] ?? 0), 0)),
					description: lines.filter(Boolean).join("\n\n") || null,
				},
			};
			inventory.push(entry);
			const inside = objs(item.containedItems);
			if (!inside.length) continue;
			add(inside, entry.id);
			const load = inventory.filter((e) => e.containerId === entry.id).reduce((sum, e) => sum + e.quantity * (e.custom?.weight ?? 0), 0);
			// Only something with a capacity can hold things. The file has none, so it's a backpack's, or more when more is in it.
			Object.assign(entry.custom!, { type: "Container", capacity: Math.max(BACKPACK_POUNDS, Math.ceil(load)) });
		}
	};
	add(objs(c.equipment));
	return inventory;
}

/**
 * The features, and the uses tracked on them.
 *
 * @param found - The features, best source first.
 * @param countersIn - The counters of one of them.
 * @param usedCounters - The counters that are on a spell too. applyFixes in match.ts takes them off the feature once that spell has a match.
 * @param numbers - For bonuses written as a formula.
 * @returns The custom feature rows, the settings that track their uses, and the uses left.
 */
function readFeatures(
	found: Found[],
	countersIn: (f: Found) => Counter[],
	usedCounters: Spells["usedCounters"],
	numbers: Numbers,
): { features: CharacterFeature[]; featureOverrides: NonNullable<CharacterSettings["featureOverrides"]>; classResources: CharacterBundle["state"]["classResources"] } {
	const features: CharacterFeature[] = [];
	const featureOverrides: NonNullable<CharacterSettings["featureOverrides"]> = {};
	const classResources: CharacterBundle["state"]["classResources"] = {};
	/**
	 * Adds one row.
	 *
	 * @param name - Its name.
	 * @param source - Where it came from.
	 * @param description - Its text.
	 * @param effects - What it changes on the sheet.
	 * @param counter - Its uses, if any.
	 * @param options - What else to keep on the row.
	 */
	const add = (name: string, source: string, description: string, effects: MechanicalEffect[] | null, counter?: Counter, options: FreeCastRow = {}) => {
		const id = `cc-feature-${features.length}`;
		features.push({
			id,
			characterId: "",
			// "manual" rows are the sheet's custom features: listed, editable and deletable.
			grantSource: "manual",
			sourceContentId: null,
			grantedById: null,
			grantedAtLevel: null,
			isAutomatic: false,
			chosenOptions: { customSource: source, ...options },
			mechanicalEffectsOverride: effects,
			snapshot: null,
			name,
			description: description || null,
		});
		if (!counter) return;
		const key = `custom:${id}`;
		featureOverrides[key] = { uses: { name: counterName(counter), max: counter.max, resetOn: counter.resetOn } };
		classResources[featureResourceKey(key)] = { max: counter.max, current: counter.max - counter.spent };
	};
	for (const f of found) {
		/**
		 * The spell a counter pays for.
		 *
		 * @param counter - The counter.
		 * @returns What to keep on its row.
		 */
		const pays = (counter?: Counter): FreeCastRow => {
			const freeCastOf = counter && usedCounters.get(f.json)?.get(counter.name);
			return freeCastOf ? { freeCastOf } : {};
		};
		// The ones that pay for a spell go last: the feature itself keeps a counter that stays.
		const [first, ...more] = countersIn(f).sort((a, b) => Number(!!pays(a).freeCastOf) - Number(!!pays(b).freeCastOf));
		add(f.name, f.source, str(f.json.description), effectsOf(f.json, numbers), first, pays(first));
		// A feature on the sheet tracks one thing, so each other counter gets a row of its own.
		for (const counter of more) add(counterName(counter), f.name, "", null, counter, pays(counter).freeCastOf ? { ...pays(counter), onlyCounts: true } : {});
		// The chosen Metamagic options, each on a row: the class gives Metamagic itself, but not what was picked.
		for (const option of objs(f.json.attachedSpells).filter((s) => plain(s.title) && isMetamagic(s))) add(plain(option.title), f.name, str(option.description), null);
	}
	return { features, featureOverrides, classResources };
}

/**
 * Whether a field says nothing: missing, or an empty text, list or object.
 *
 * @param v - The field.
 * @returns True when there's nothing in it.
 */
function isBlank(v: unknown): boolean {
	return v === undefined || v === null || v === "" || (typeof v === "object" && Object.keys(v).length === 0);
}

/**
 * Every feature the character has, each once.
 *
 * @param c - The character.
 * @param list - The file's classes.
 * @param classes - Their rows, in the same order.
 * @returns The features: feats first, then from the classes, species and background; and the names of the ones left out because another subclass gives them.
 */
function findFeatures(c: Json, list: Json[], classes: CharacterClass[]): { found: Found[]; leftOut: string[] } {
	const [species, background] = [obj(c.species), obj(c.background)];
	const speciesName = plain(species.name) || "Species";
	const classNames = list.map((k) => plain(k.name));
	// Which class each feature belongs to: a class lists all of its own and its subclasses'.
	const owners = new Map(
		list.flatMap((k, i) =>
			[...Object.values(obj(k.classFeatures)), ...Object.values(obj(k.subClasses)).flatMap(objs).flatMap((s) => Object.values(obj(s.features)))].flatMap(objs).map((f): [string, number] => [str(f.id), i]),
		),
	);
	/**
	 * The class a feature belongs to.
	 *
	 * @param f - The feature.
	 * @returns Its place in the list, or undefined when it isn't from a class.
	 */
	const classOf = (f: Json): number | undefined => {
		const owner = owners.get(str(f.id));
		if (owner !== undefined) return owner;
		// Added by hand or from an older version of the class: "Paladin Class Feature".
		const named = classNames.findIndex((n) => n && plain(/^(.+) Class Feature/i.exec(str(f.type))?.[1]).toLowerCase() === n.toLowerCase());
		return named < 0 ? undefined : named;
	};
	/**
	 * A species feature's name without the species in front ("Halfling: Brave").
	 *
	 * @param name - The name.
	 * @returns The rest of it.
	 */
	const ownName = (name: string) => {
		// "Elf, High" is an Elf.
		const prefix = `${speciesName.split(",")[0]}: `;
		return name.toLowerCase().startsWith(prefix.toLowerCase()) ? name.slice(prefix.length) : name;
	};
	const traits = objs(species.traits).map((json): Found => ({ json, name: plain(json.name), source: speciesName, ofSpecies: true }));
	const speciesFeatures = objs(species.features)
		.map((json): Found => ({ json, name: ownName(plain(json.name)), source: speciesName, ofSpecies: true }))
		// "Dwarf Traits" repeats every trait's text in one. It's only kept for what it does on the sheet.
		.filter(({ json, name }) => !/^.+ traits$/i.test(name) || [json.bonusHitPoints, json.bonusInitiative, json.bonusSpeed].some((b) => str(b)) || [json.customFields, json.attachedSpells, json.resistances].some((x) => Object.keys(x ?? {}).length > 0));
	// Features before traits, so that a name in both is the feature's.
	const ofSpecies = new Map([...traits, ...speciesFeatures].map((f) => [plainName(f.name), f.json]));
	const all = [
		...objs(c.feats).map((json): Found => ({ json, name: plain(json.name), source: "Feat" })),
		...objs(c.featuresAndTraits).map((json): Found => {
			const classIndex = classOf(json);
			// The species' own features can be listed here too. This copy has the spent uses, but can lack the spells and counters.
			const name = ownName(plain(json.name));
			const same = classIndex === undefined ? ofSpecies.get(plainName(name)) : undefined;
			if (same) return { json: { ...same, ...Object.fromEntries(Object.entries(json).filter(([, v]) => !isBlank(v))) }, name, source: speciesName, ofSpecies: true };
			return { json, name: plain(json.name), source: classIndex === undefined ? "Feature" : classNames[classIndex], ...(classIndex === undefined ? {} : { classIndex }) };
		}),
		...speciesFeatures,
		...traits,
		...objs(background.features).map((json): Found => ({ json, name: plain(json.name), source: plain(background.name) || "Background" })),
	];
	const subclasses = list.map((k) => Object.values(obj(k.subClasses)).flatMap(objs));
	/**
	 * Whether a feature belongs to a subclass the character didn't take. Classes made from other apps' content can hand
	 * out features of every subclass: a Fiend Warlock with "Hexblade's Curse (Hexblade)".
	 *
	 * @param f - The feature.
	 * @returns False when it's the class's own, the chosen subclass's, or when no subclass was chosen.
	 */
	const isOthers = ({ json, name, classIndex }: Found): boolean => {
		const taken = classIndex === undefined ? null : classes[classIndex].subclassId;
		if (classIndex === undefined || !taken) return false;
		const mine = comparedName("subclass", idName(taken));
		// The subclasses that list it, and the one its name ends with: both ways are used.
		const lists = subclasses[classIndex].filter((s) => Object.values(obj(s.features)).flatMap(objs).some((f) => str(f.id) && str(f.id) === str(json.id)));
		const note = comparedName("subclass", /\(([^()]+)\)$/.exec(name)?.[1] ?? "");
		// Only the name of a subclass counts: "Fighting Style (Dueling)" is a choice.
		const named = note ? subclasses[classIndex].filter((s) => comparedName("subclass", plain(s.name)) === note) : [];
		const givers = [...lists, ...named].map((s) => comparedName("subclass", plain(s.name)));
		return givers.length > 0 && !givers.includes(mine);
	};
	const leftOut = [...new Set(all.filter(isOthers).map((f) => f.name))];
	const seen = new Set<string>();
	const found = all.filter((f) => {
		const { name, classIndex } = f;
		if (isOthers(f)) return false;
		// Two classes can each have Spellcasting or Extra Attack; the rest is the same thing listed twice.
		const key = `${classIndex ?? ""}|${plainName(name)}`;
		if (!name || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	return { found, leftOut };
}

/**
 * One character.
 *
 * @param c - The character in the file.
 * @returns The character in the app's own shape, with names for content ids, and the names of the features left out.
 * @throws ImportError when it has no name, usable class or ability scores.
 */
function readCharacter(c: Json): { bundle: CharacterBundle; leftOut: string[] } {
	const name = str(c.name);
	if (!name) throw new ImportError("A character in this file has no name.");
	const list = objs(c.class);
	const classes = readClasses(list, objs(c.featuresAndTraits), name);
	const level = classes.reduce((sum, k) => sum + k.level, 0);
	const attributes = obj(c.attributes);
	if (ABILITY_NAMES.some((a) => num(attributes[a]) < 1)) throw new ImportError(`${name} is missing ability scores in this file.`);
	const scores = Object.fromEntries(ABILITY_KEYS.map((k, i) => [k, Math.min(30, Math.trunc(num(attributes[ABILITY_NAMES[i]])))])) as AbilityScores;
	const numbers: Numbers = { scores, level, classLevels: new Map(classes.map((k, i) => [plain(list[i].name).toLowerCase(), k.level])) };
	const { found, leftOut } = findFeatures(c, list, classes);
	/**
	 * The counters of a feature at the character's level.
	 *
	 * @param f - The feature.
	 * @returns The counters.
	 */
	const countersIn = (f: Found) => countersOf(f.json, f.classIndex === undefined ? level : classes[f.classIndex].level, numbers, obj(c.spentCustomFields));
	const { knownSpells, usedCounters } = readSpells(c, list, classes, found, countersIn);
	const { features, featureOverrides, classResources } = readFeatures(
		// The bare "Monk Subclass" only says that a subclass is chosen here.
		found.filter((f) => !NOT_FEATURES.test(f.name) && !HOW_TO_START.test(f.name) && !(SUBCLASS_FEATURE.test(f.name) && !f.name.includes(":"))),
		countersIn,
		usedCounters,
		numbers,
	);
	const dice = list.map((k) => Number(/d(4|6|8|10|12)\b/i.exec(str(k.hitPointDie))?.[1] ?? 8));
	const conMod = abilityModifier(scores.CON);
	const hpMax = Math.trunc(num(c.maxHP, 1));
	// The file's maximum leaves out what features add; a fixed maximum has to include it.
	const hpBonus = features.flatMap((f) => f.mechanicalEffectsOverride ?? []).reduce((sum, e) => sum + (e.type === "FlatBonus" && e.target === "maxHp" ? e.amount * (e.perLevel ? level : 1) : 0), 0);
	const details: CharacterDetails = {};
	if (str(c.alignment)) details.alignment = str(c.alignment);
	if (str(c.bio)) details.backstory = str(c.bio);
	const [species, background] = [plain(obj(c.species).name), plain(obj(c.background).name)];
	const bundle: CharacterBundle = {
		character: {
			id: "",
			name,
			raceId: species ? nameId(species) : null,
			subraceId: null,
			backgroundId: background ? nameId(background) : null,
			baseAbilityScores: scores,
			portraitUri: null,
			isDraft: false,
			details,
			sortOrder: 0,
			classes,
			createdAt: 0,
			updatedAt: 0,
		},
		// At 0 hit points this adds Unconscious, as the sheet would.
		state: normalizeVitals({
			currentHp: count(c.currentHP, hpMax),
			tempHp: count(c.temporaryHP),
			...readConditions(c),
			inventory: readInventory(c),
			spellSlots: readSlots(c, list, classes, found),
			knownSpells,
			classResources,
			loadouts: [],
			deathSaveSuccesses: Math.min(3, count(c.deathSuccessSaves)),
			deathSaveFailures: Math.min(3, count(c.deathFailSaves)),
			inCombat: false,
			activeTransformId: null,
			transformTempHp: null,
			skillEntries: readSkills(c, found.map((f) => f.json)),
			quickAccessPins: [],
			hitDiceUsed: readHitDice(str(c.hitDiceSpent), classes, dice),
			// The file counts them; the sheet only has it or not.
			inspiration: count(c.inspirationCount) > 0,
			// Only when the levels would add up to more than the file says, whatever was rolled.
			maxHpOverride: hpMax < level * levelHp(1, conMod) ? Math.max(1, hpMax + hpBonus) : null,
			numberOverrides: {},
			activeSpells: [],
			money: { pp: count(c.platinumPieces), gp: count(c.goldPieces), ep: count(c.electrumPieces), sp: count(c.silverPieces), cp: count(c.copperPieces) },
			combat: { ...EMPTY_COMBAT },
		}),
		features,
		hpRolls: readRolls(hpMax, list, classes, dice, conMod),
		companions: [],
		transforms: [],
		notes: readNotes(c),
		settings: Object.keys(featureOverrides).length ? { featureOverrides } : {},
	};
	return { bundle, leftOut };
}

/**
 * Reads a Character Craft character export.
 *
 * @param fileText - The file's text.
 * @returns Its characters, with content ids still names (see `matchNames` in match.ts), and what's wrong with any that can't be used.
 * @throws ImportError when it isn't a Character Craft character, or no character in it can be used.
 */
export function readCharacterCraft(fileText: string): ReadFile {
	let file: unknown;
	try {
		file = JSON.parse(fileText.replace(/^\uFEFF/, ""));
	} catch {
		throw new ImportError(/^\s*[{[]/.test(fileText.replace(/^\uFEFF/, "")) ? "This file couldn't be read. It may have been cut short: export the character again." : WRONG_FILE);
	}
	// The app writes one character per file; a list of them is read too.
	const all = Array.isArray(file) ? objs(file) : [obj(file)];
	const list = all.filter((c) => "attributes" in c && "class" in c);
	if (!list.length) {
		if (all.some((c) => Array.isArray(c.spells) && Array.isArray(c.classes))) throw new ImportError("This is Character Craft's rules content, not a character. In Character Craft, open the character and export it.");
		throw new ImportError(WRONG_FILE);
	}
	const characters: ImportedCharacter[] = [];
	const problems: string[] = [];
	for (const c of list) {
		try {
			const portraitLink = str(c.image);
			const { bundle, leftOut } = readCharacter(c);
			characters.push({ bundle, ...(leftOut.length ? { leftOut } : {}), original: list.length === 1 ? fileText : JSON.stringify(c), ...(linkSite(portraitLink) ? { portraitLink } : {}) });
		} catch (e) {
			// One broken character mustn't stop the others.
			if (!(e instanceof ImportError)) throw e;
			problems.push(e.message);
		}
	}
	if (!characters.length) throw new ImportError(problems.join(" "));
	return { characters, problems };
}
