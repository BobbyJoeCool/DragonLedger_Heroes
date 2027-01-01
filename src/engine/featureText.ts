/**
 * Reads what a feature does to the sheet's numbers from its rules text. The
 * downloaded rules only have text, so sentences like "your base Armor Class
 * equals 10 plus your Dexterity and Constitution modifiers" are matched here
 * and turned into effects the engine can add up.
 *
 * This is the one place that knows the wording. A custom class, species or
 * feature gets the same numbers by using one of these sentences ("N" and "M"
 * are numbers; capitals don't matter):
 *
 * - Armor Class: "While you aren't wearing any armor, your base Armor Class
 *   equals N plus your Dexterity and Constitution modifiers." With "armor or
 *   wielding a Shield" it stops working with a shield too.
 * - Armor bonus: "While you're wearing armor, you gain a +N bonus to Armor Class."
 * - Hit points: "Your Hit Point maximum increases by N, and it increases by M
 *   again whenever you gain a level." ("a Sorcerer level" counts that class
 *   only), or "Your Hit Point maximum increases by an amount equal to twice
 *   your character level."
 * - Initiative: "When you roll Initiative, you can add your Proficiency Bonus
 *   to the roll." or "You gain a +N bonus to Initiative."
 * - Speed: "Your speed increases by N feet", alone as the first sentence or
 *   followed by "while you aren't wearing armor", "armor or wielding a Shield"
 *   or "Heavy armor".
 * - Other speeds: "You have a Climb Speed and a Swim Speed equal to your Speed."
 *   Any of climb, swim, fly and burrow work, alone or together.
 * - Ability scores: "Your Strength and Constitution scores increase by N, to a
 *   maximum of M." The maximum has to be there.
 * - Senses: "You have Darkvision with a range of N feet." Blindsight,
 *   Tremorsense and Truesight work too.
 * - Resistances: "You have Resistance to Cold damage.", or Immunity, with one
 *   damage type or a list.
 * - Advantage, Disadvantage, attack rolls against the character and saves that
 *   fail by themselves: see engine/advantageText.
 *
 * A whole sentence has to match. Anything else, such as a bonus that lasts for
 * a minute or comes after "While transformed, you gain the following benefits",
 * is left as text. Pure functions, no side effects.
 */

import type { CharacterClass, CharacterFeature, FeatureOverride } from "../types/character";
import type { ContentFeature } from "../types/content";
import type { AbilityKey, MechanicalEffect, SenseGrantEffect, SpeedModifierEffect } from "../types/mechanicalEffects";
import { ABILITY_WORDS } from "./abilities";
import { readAdvantage } from "./advantageText";
import { jsonList } from "./compendium";
import { featuresUpTo } from "./features";
import { DAMAGE_TYPES } from "./hp";
import type { EffectSource } from "./mechanicalEffects";
import { classTableValue } from "./spellbook";

/**
 * A feat's full text: its description, then each benefit.
 *
 * @param feat - The feat row.
 * @returns The text, or null when there is none.
 */
export function featText(feat: Pick<ContentFeature, "description"> & { mechanicalEffects: unknown }): string | null {
	const benefits = typeof feat.mechanicalEffects === "string" ? jsonList(feat.mechanicalEffects) : [];
	const text = [feat.description?.trim(), ...benefits.map((b) => b.trim())].filter(Boolean).join("\n\n");
	return text || null;
}

/**
 * The character's rows with the player's own edits: a custom feature's text
 * can be changed in Notes, which keeps the new text in the settings. Edits to
 * rules features are the player's notes, so those keep counting by the rules.
 *
 * @param features - The character's feature rows.
 * @param overrides - The character's feature overrides.
 * @returns The rows, with the text the player sees on custom ones.
 */
export function withEditedText(features: CharacterFeature[], overrides: Record<string, FeatureOverride> | undefined): CharacterFeature[] {
	return features.map((f) => {
		const text = f.grantSource === "manual" ? overrides?.[`custom:${f.id}`]?.text : undefined;
		return typeof text === "string" ? { ...f, description: text } : f;
	});
}

/** What decides the numbers in a feature's text. */
export interface TextContext {
	/** The character's total level. */
	level: number;
	/** The level in the feature's own class, or null when it isn't from a known class. */
	classLevel: number | null;
	/** The level it was gained at (class level for a class feature), or null when unknown. */
	gainedAt: number | null;
	/** The player wrote it in, maybe long after the character got it. */
	addedByHand?: boolean;
	/** The class table's number for this feature at the class level (a Monk's speed bonus), or null. */
	tableValue: number | null;
	/** Class levels by class name in lower case, for "whenever you gain a Sorcerer level". */
	classLevels: ReadonlyMap<string, number>;
}

/** A feature the character has through their class, subclass, species or background. */
export interface RuleFeature {
	id: string;
	/** The key of its row in Notes, when that isn't the id: a background's feat is listed under the background's own feature. */
	rowKey?: string;
	name: string;
	text: string;
	classLevel: number | null;
	gainedAt: number | null;
	tableValue: number | null;
}

/** An effect read from text, and whether it grows with the character. */
export interface TextEffect {
	effect: MechanicalEffect;
	/** It follows ability scores or levels, so it's better than a number saved once. */
	follows: boolean;
}

/** 2014 class features start with the level they come at: "Beginning at 1st level, while you are wearing no armor…". */
const FROM_LEVEL = /^(?:(?:beginning|starting) )?at (\d+)(?:st|nd|rd|th) level,? /;
const UNARMORED_AC =
	/^(?:while|when|if) you (?:aren't wearing (?:any )?armor|are wearing no armor)( (?:or|and not) (?:wielding|using) a shield)?, your (?:base )?(?:armor class|ac) (?:equals|is) (\d+) (?:\+|plus) (.+)$/;
const ARMORED_BONUS = /^while you're wearing (?:any |light, medium, or heavy )?armor, you gain a \+(\d+) bonus to (?:armor class|ac)$/;
const HP_PER_LEVEL =
	/^your hit point maximum increases by (\d+),? and (?:it )?increases by (\d+)(?: again)? (?:whenever|every time|each time) you gain (?:a|an|another) (?:([\w ]+) )?level( in this class)?$/;
const HP_TWICE_LEVEL = /^your hit point maximum increases by an amount equal to twice your (?:character )?level(?: when you gain this feat)?$/;
const INITIATIVE_PROFICIENCY = /^(?:when you roll initiative, you can add your proficiency bonus to (?:the roll|it)|you can add your proficiency bonus to (?:your )?initiative(?: rolls?)?)$/;
const INITIATIVE_BONUS = /^you (?:gain|have) a \+(\d+) bonus to initiative(?: rolls?)?$/;
const SPEED = /^your (?:walking )?speed increases by (\d+) feet( while you aren't wearing (heavy )?armor( or (?:wielding|using) a shield)?)?$/;
/** Both the 2024 names ("Climb Speed") and the 2014 ones ("climbing speed"). */
const EQUAL_SPEEDS = /^you (?:also )?(?:have|gain) (.+ speed) equal to your (?:walking )?speed$/;
const EQUAL_SPEED_MODE = /^a (climb|swim|fly|burrow)(?:m?ing)? speed$/;
/** Without a maximum it can be a 2014 species' increase, which the character's scores already have. */
const SCORES = /^your (.+?) scores? (?:each )?increases? by (\d+),? to a maximum of (\d+)$/;
/** "Your connection to the forces of nature grants you Blindsight…" is a Ranger's Feral Senses. */
const SENSE =
	/^(?:you (?:also )?(?:have|gain)|your [a-z ]+ grants you) (darkvision|blindsight|tremorsense|truesight)(?: and (darkvision|blindsight|tremorsense|truesight))?,? (?:both )?(?:with a range of|out to) (\d+) feet$/;
/** How the 2014 rules say Darkvision. */
const DARKVISION_2014 = /^you can see in dim light within (\d+) feet of you as if it were bright light(?:,? and in darkness as if it were dim light)?$/;
/** "Immunity to the Poisoned condition and Poison damage" also names a condition, which the sheet doesn't keep. */
const DAMAGE_TRAIT = /^you (?:also )?have (resistance|immunity) to (?:the \w+ condition and )?(.+) damage$/;
/** After one of these, the rest of a text describes something that ends or has to be turned on. */
export const TEMPORARY = /\b(?:(?:bonus|magic) action|as an action|reaction|until|duration|(?:for|lasts?) (?:up to )?(?:\d+|one|an?) (?:rounds?|turns?|minutes?|hours?|days?))\b/;
/**
 * "While transformed, you gain the following benefits": what comes after only counts some of the time.
 * "When you gain this feat" and "when you reach 10th level" stay true, so those don't stop anything.
 */
const CONDITIONAL_LIST =
	/^(?!when you (?:reach|gain|take|choose|select)\b)(?=.*\b(?:while|when|whenever|if|as long as)\b).*\b(?:the following|these) (?:benefits?|effects?|traits?|bonus(?:es)?)\b/;
/** The 2014 rules give an increase's maximum in a sentence of its own. */
const SCORE_MAXIMUM = /^your maximum for (?:those scores|that score) is now (\d+)$/;
/** Text that lists options describes ones the player didn't take as well, so none of it can be counted. */
export const OFFERS_OPTIONS = /^#{1,6} |\b(?:choose|pick|select|gain) (?:one|two|three|four) (?:of the following|options?\b)/im;

/**
 * Puts a sentence that was wrapped over two lines back on one, so its second
 * half ("while you are transformed") isn't lost.
 *
 * @param text - The rules text.
 * @returns The text with one line per paragraph, list item or table row.
 */
function joinWrapped(text: string): string {
	const out: string[] = [];
	for (const line of text.split(/\r?\n/)) {
		const before = out.at(-1)?.trimEnd() ?? "";
		const next = line.trim();
		const unfinished = before !== "" && !/[.!?:|]$/.test(before) && !/^#/.test(before.trim());
		// A capital can start a new line of its own after a short title, but not after most of a sentence.
		const goesOn = next !== "" && !/^(?:[-*•#|]|\d+\.)/.test(next) && (!/^[A-Z]/.test(next) || before.length >= 40);
		if (unfinished && goesOn) out[out.length - 1] = `${before} ${next}`;
		else out.push(line);
	}
	return out.join("\n");
}

/**
 * Splits rules text into plain sentences, without Markdown, tables or the final period.
 *
 * @param text - The rules text.
 * @returns The sentences in lower case, in order.
 */
export function sentencesOf(text: string): string[] {
	const sentences = joinWrapped(text)
		.split("\n")
		.filter((line) => !/^\s*\|/.test(line))
		.flatMap((line) =>
			line
				// "**Initiative Proficiency.** When you roll…": the bold title isn't part of the sentence.
				.replace(/^\s*(?:[-*•]\s+)?\*{2,3}[^*]+\*{2,3}\s*/, "")
				.replace(/[*_]/g, "")
				.replace(/[\u2018\u2019]/g, "'")
				// The rules print penalties with a true minus sign.
				.replace(/\u2212/g, "-")
				// The period of "10 ft." only ends the sentence before a capital or at the end.
				.replace(/\bft\.(?=\s+[A-Z]|\s*$)/g, "feet.")
				.replace(/\bft\b\.?/g, "feet")
				.toLowerCase()
				// One spelling each, so the patterns stay readable.
				.replace(/\b(are|do|is) not\b(?! wielding| using)/g, "$1n't")
				.replace(/\byou are wearing (?!no\b)/g, "you're wearing ")
				.split(/\.(?:\s+|$)/),
		)
		.map((s) => s.replace(/\s+/g, " ").trim())
		.filter(Boolean);
	const out: string[] = [];
	for (const s of sentences) {
		// Joined after splitting, since the maximum can also be on a line of its own.
		const max = SCORE_MAXIMUM.exec(s)?.[1];
		if (max && out.length) out[out.length - 1] += `, to a maximum of ${max}`;
		else out.push(s);
	}
	return out;
}

/**
 * The abilities in "your Dexterity and Constitution modifiers" or "your
 * Dexterity modifier + your Wisdom modifier".
 *
 * @param words - The end of the sentence, in lower case.
 * @returns The abilities, or null when it says anything else as well.
 */
function abilitiesIn(words: string): AbilityKey[] | null {
	const names = words.split(/[\s,+]+/).filter((w) => w && !/^(?:your|modifiers?|and|plus)$/.test(w));
	const keys = names.map((n) => ABILITY_WORDS[n]);
	return keys.length && keys.every(Boolean) && new Set(keys).size === keys.length ? keys : null;
}

/**
 * The damage types in "bludgeoning, piercing, and slashing" or "all".
 *
 * @param words - The words before "damage", in lower case.
 * @returns The types, or null when it says anything else ("that", "all damage except force").
 */
function damageTypesIn(words: string): string[] | null {
	if (words === "all") return [...DAMAGE_TYPES];
	const names = words.split(/[\s,]+/).filter((w) => w && w !== "and");
	return names.length && names.every((n) => (DAMAGE_TYPES as readonly string[]).includes(n)) ? names : null;
}

/**
 * Reads one sentence.
 *
 * @param sentence - The sentence, from {@link sentencesOf}.
 * @param first - Whether it's the text's first sentence.
 * @param name - The feature's name, shown in the Armor Class breakdown.
 * @param ctx - The levels that decide its numbers.
 * @returns The effect, or a list when it changes several numbers, or null when the sentence isn't one the sheet can count.
 */
export function readSentence(sentence: string, first: boolean, name: string, ctx: TextContext): TextEffect | TextEffect[] | null {
	const from = FROM_LEVEL.exec(sentence);
	if (from && (ctx.classLevel ?? ctx.level) < Number(from[1])) return null;
	const s = from ? sentence.slice(from[0].length) : sentence;

	let m = UNARMORED_AC.exec(s);
	if (m) {
		const abilities = abilitiesIn(m[3]);
		if (!abilities) return null;
		return {
			effect: { type: "AC", id: "text-ac", mode: "formula", formula: name, amount: Number(m[2]), abilities, requiresUnarmored: true, ...(m[1] ? { requiresNoShield: true } : {}) },
			follows: true,
		};
	}
	m = ARMORED_BONUS.exec(s);
	if (m) return { effect: { type: "AC", id: "text-ac-bonus", mode: "bonus", amount: Number(m[1]), requiresArmor: true }, follows: false };

	m = HP_PER_LEVEL.exec(s);
	if (m) {
		const [start, more] = [Number(m[1]), Number(m[2])];
		const word = m[3];
		const level = m[4] ? ctx.classLevel : !word || word === "character" ? ctx.level : (ctx.classLevels.get(word) ?? null);
		// The level counted is in a class this character's levels aren't known for.
		if (level === null) return null;
		// Without a level gained, the rules' own pattern gives it: "3, and 1 for each level after" comes at level 3.
		// "1, and 1 again whenever you gain a level" is 1 for every level, even when it was written in at a later one.
		const known = ctx.addedByHand && start === more ? null : ctx.gainedAt;
		const gainedAt = known ?? Math.max(1, Math.round(start / Math.max(1, more)));
		return { effect: { type: "FlatBonus", id: "text-hp", target: "maxHp", amount: start + more * Math.max(0, level - gainedAt) }, follows: true };
	}
	if (HP_TWICE_LEVEL.test(s)) return { effect: { type: "FlatBonus", id: "text-hp", target: "maxHp", amount: 2, perLevel: true }, follows: true };

	if (INITIATIVE_PROFICIENCY.test(s)) return { effect: { type: "FlatBonus", id: "text-initiative", target: "initiative", amount: 0, proficiency: true }, follows: true };
	m = INITIATIVE_BONUS.exec(s);
	if (m) return { effect: { type: "FlatBonus", id: "text-initiative", target: "initiative", amount: Number(m[1]) }, follows: false };

	m = SPEED.exec(s);
	// Later in a text, a bare "Your Speed increases by 10 feet" is usually part of something temporary.
	if (m && (m[2] || first)) {
		const condition: SpeedModifierEffect["condition"] = !m[2] ? undefined : m[3] ? "noHeavyArmor" : m[4] ? "noArmorOrShield" : "noArmor";
		return {
			effect: { type: "SpeedModifier", id: "text-speed", mode: "walk", amount: ctx.tableValue ?? Number(m[1]), operation: "add", ...(condition ? { condition } : {}) },
			follows: ctx.tableValue !== null,
		};
	}

	m = EQUAL_SPEEDS.exec(s);
	if (m) {
		const modes = m[1].split(/,? and |, /).map((part) => EQUAL_SPEED_MODE.exec(part)?.[1] as SpeedModifierEffect["mode"] | undefined);
		// One part it can't read means the sentence says something else as well.
		if (modes.some((mode) => !mode)) return null;
		return modes.map((mode) => ({ effect: { type: "SpeedModifier", id: `text-speed-${mode}`, mode: mode!, amount: 0, operation: "set", equalsWalk: true }, follows: true }));
	}

	m = SENSE.exec(s);
	if (m) {
		const range = Number(m[3]);
		return [m[1], m[2]].filter(Boolean).map((sense) => ({ effect: { type: "SenseGrant", id: `text-sense-${sense}`, sense: sense as SenseGrantEffect["sense"], range, operation: "max" }, follows: false }));
	}
	m = DARKVISION_2014.exec(s);
	if (m) return { effect: { type: "SenseGrant", id: "text-sense-darkvision", sense: "darkvision", range: Number(m[1]), operation: "max" }, follows: false };

	m = DAMAGE_TRAIT.exec(s);
	if (m) {
		const types = damageTypesIn(m[2]);
		return types && { effect: { type: "DamageResistance", id: "text-damage", damageTypes: types, level: m[1] as "resistance" | "immunity" }, follows: false };
	}

	m = SCORES.exec(s);
	if (m) {
		const [amount, max] = [Number(m[2]), Number(m[3])];
		return (abilitiesIn(m[1]) ?? []).map((ability) => ({ effect: { type: "AbilityScoreBonus", id: `text-score-${ability}`, ability, amount, max }, follows: false }));
	}
	return readAdvantage(s)?.map((effect) => ({ effect, follows: false })) ?? null;
}

/**
 * Reads everything a feature's text does to the sheet's numbers.
 *
 * @param name - The feature's name.
 * @param text - Its rules text, or null.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, in the order of the text.
 */
export function readFeatureText(name: string, text: string | null, ctx: TextContext): TextEffect[] {
	if (!text || OFFERS_OPTIONS.test(text)) return [];
	const sentences = sentencesOf(text);
	// "At 20th level, you embody the power of the wilds. Your Strength…": a level the text opens with is for all of it.
	const opening = FROM_LEVEL.exec(sentences[0] ?? "");
	if (opening && (ctx.classLevel ?? ctx.level) < Number(opening[1])) return [];
	const temporary = sentences.findIndex((s) => TEMPORARY.test(s) || CONDITIONAL_LIST.test(s));
	const found = (temporary < 0 ? sentences : sentences.slice(0, temporary)).flatMap((s, i) => readSentence(s, i === 0, name, ctx) ?? []);
	// Open5e can give the same sentence as the description and as a benefit.
	const seen = new Set<string>();
	return found.filter(({ effect }) => {
		const key = JSON.stringify(effect);
		return !seen.has(key) && !!seen.add(key);
	});
}

/**
 * A name to compare features by: "Dwarven Toughness (Dwarf) 2024" and "dwarven-toughness" are the same.
 *
 * @param name - A feature's name, or the end of its content id.
 * @returns The name with only letters and digits, in lower case.
 */
function nameKey(name: string): string {
	return name
		.replace(/\s*[([].*?[)\]]/g, "")
		.replace(/\b20(?:14|24)\b/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "");
}

/**
 * What an effect changes, so that two versions of the same feature's effect can be told apart from two different ones.
 *
 * @param effect - The effect.
 * @returns A key, or null for effects that text never gives.
 */
function changes(effect: MechanicalEffect): string | null {
	if (effect.type === "AC") return `ac:${effect.mode}`;
	if (effect.type === "FlatBonus") return `flat:${effect.target}:${effect.skillKey ?? effect.ability ?? ""}`;
	if (effect.type === "AbilityScoreBonus") return `${effect.atLeast ? "scoreAtLeast" : "score"}:${effect.ability}`;
	if (effect.type === "DamageResistance") return `damage:${effect.level}:${[...effect.damageTypes].sort().join("+")}`;
	if (effect.type === "SenseGrant") return `sense:${effect.sense}`;
	if (effect.type === "Advantage") return `${effect.state}:${effect.roll}:${effect.skillKey ?? effect.ability ?? ""}:${effect.when ?? ""}`;
	if (effect.type === "AttacksAgainst") return `against:${effect.state}:${effect.when ?? ""}`;
	if (effect.type === "SaveFailure") return `saveFailure:${[...effect.abilities].sort().join("+")}`;
	if (effect.type === "SpeedModifier") return `speed:${effect.mode}:${effect.operation}`;
	return null;
}

/**
 * Whether two effects read from the same feature name are the same one. A
 * Monk's and a Barbarian's Unarmored Defense share a name but not a formula.
 *
 * @param effect - The effect.
 * @returns A key that's equal for the same effect.
 */
function readKey(effect: MechanicalEffect): string {
	return effect.type === "AC" && effect.mode === "formula" ? `ac:formula:${[...(effect.abilities ?? [])].sort().join("+")}:${!!effect.requiresNoShield}` : `${changes(effect)}`;
}

/**
 * Whether a saved armor class formula is the one the text gives: it adds the
 * same abilities, or was saved as a total without them.
 *
 * @param saved - The saved effect.
 * @param read - The effect from the text.
 * @returns True when it is, and for every other kind of effect.
 */
function sameFormula(saved: MechanicalEffect, read: MechanicalEffect): boolean {
	if (saved.type !== "AC" || read.type !== "AC" || !saved.abilities) return true;
	return [...saved.abilities].sort().join() === [...(read.abilities ?? [])].sort().join();
}

/**
 * The names a row on the character goes by. Character Craft can put all of a
 * species' bonuses on one row, "Dwarf Traits", which stands for each trait of the matched species.
 *
 * @param name - The row's name.
 * @param rules - The features the character's content gives.
 * @returns The names to compare, from {@link nameKey}.
 */
function ownKeys(name: string, rules: RuleFeature[]): string[] {
	const species = /^(.+) traits$/i.exec(name.trim())?.[1];
	if (!species) return [nameKey(name)];
	const key = nameKey(species);
	// "srd-2024_dwarf_dwarven-toughness": the part between the source and the trait is the species.
	const traits = rules.filter((r) => r.classLevel === null && r.id.split("_").slice(1, -1).some((part) => nameKey(part) !== "" && key.includes(nameKey(part))));
	return [nameKey(name), ...traits.flatMap(ruleKeys)];
}

/**
 * The names a feature from the content goes by. Open5e misspells a name or two
 * ("Unarmoed Movement"); the id has it right.
 *
 * @param rule - The feature.
 * @returns The names to compare, from {@link nameKey}.
 */
function ruleKeys(rule: RuleFeature): string[] {
	return [nameKey(rule.name), nameKey(rule.id.replace(/^.*_/, ""))];
}

/** Ends the kind of an effect that grows with the character, so it and a fixed one of the same kind don't share a switch. */
const SCALES = "~scales";

/**
 * Whether an effect's switch is off.
 *
 * @param off - The switches that are off (FeatureOverride.effectsOff).
 * @param effectKey - The effect's key.
 * @param keys - The keys of every effect of the same source.
 * @returns True when it's off.
 */
export function isSwitchedOff(off: readonly string[] | undefined, effectKey: string, keys: readonly string[]): boolean {
	if (!off?.length) return false;
	return off.includes(effectKey) || off.includes(olderKey(effectKey, keys) ?? effectKey);
}

/**
 * The switches with one effect's turned off or on.
 *
 * @param off - The switches that are off.
 * @param effectKey - The effect's key.
 * @param on - Whether it counts from now on.
 * @param keys - The keys of every effect of the same source.
 * @returns The switches that are off, or undefined for none.
 */
export function withSwitch(off: readonly string[] | undefined, effectKey: string, on: boolean, keys: readonly string[]): string[] | undefined {
	const older = olderKey(effectKey, keys);
	const rest = (off ?? []).filter((k) => k !== effectKey && k !== older);
	const next = on ? rest : [...rest, effectKey];
	return next.length ? next : undefined;
}

/**
 * The key a growing effect's switch was saved under before those had their own ending.
 *
 * @param effectKey - The effect's key.
 * @param keys - The keys of every effect of the same source.
 * @returns The older key, or null when it has none or another effect uses it now.
 */
function olderKey(effectKey: string, keys: readonly string[]): string | null {
	const older = effectKey.replace(SCALES, "");
	return older === effectKey || keys.includes(older) ? null : older;
}

/** One effect of a character's features, with what gives it. */
export interface SourcedEffect {
	effect: MechanicalEffect;
	source: EffectSource;
	/** What it changes, unique within its source. It has no amounts, so a switch stays off when a level changes the number. An effect that grows with the character is told apart, so it stays on its own bonus when the text changes. */
	effectKey: string;
	/** The player switched it off, by itself or with the whole feature. */
	off: boolean;
}

/**
 * What an effect changes, for every kind of effect.
 *
 * @param effect - The effect.
 * @returns A key without amounts.
 */
export function effectKind(effect: MechanicalEffect): string {
	const known = changes(effect);
	if (known) return known;
	switch (effect.type) {
		case "ProficiencyGrant":
			return `proficiency:${effect.category}:${[...effect.options].sort().join("+")}`;
		case "ResourceGrant":
			return `resource:${effect.resourceKey}`;
		case "DiceBonus":
			return `dice:${effect.target}:${effect.skillKey ?? ""}`;
		default:
			return `other:${effect.id}`;
	}
}

/**
 * The choice a row was saved for.
 *
 * @param row - The feature row, or null.
 * @returns The choice's key, or null when the row isn't a choice.
 */
function slotKeyOf(row: CharacterFeature | null): string | null {
	const key = (row?.chosenOptions as { slotKey?: unknown } | null | undefined)?.slotKey;
	return typeof key === "string" ? key : null;
}

/**
 * Where a row on the character shows up in Notes, so its effects are switched
 * off on the feature the player sees.
 *
 * @param row - The feature row.
 * @param rules - The features the character's content gives.
 * @returns The source.
 */
function sourceOf(row: CharacterFeature, rules: RuleFeature[]): EffectSource {
	const contentId = row.grantedById ?? row.sourceContentId;
	const rule = rules.find((r) => contentId !== null && (r.id === contentId || r.rowKey === contentId));
	// A choice made for a listed feature points at it with grantedById, also when that feature has no text of its own.
	// One whose feature isn't on the character (an import matched to another class) has a row of its own there. Without
	// any rules they couldn't be read, so what was saved stands.
	const listed = rule ? (rule.rowKey ?? rule.id) : rules.length ? null : row.grantedById;
	const key = row.grantSource === "manual" ? `custom:${row.id}` : (listed ?? `saved:${row.id}`);
	const picked = row.grantSource === "class" && slotKeyOf(row) !== null && row.grantedAtLevel !== null;
	return { kind: "feature", key, name: row.snapshot?.name ?? row.name, ...(picked ? { detail: `level ${row.grantedAtLevel}` } : {}) };
}

/**
 * Every effect of a character's features that counts. See {@link characterEffectList}.
 *
 * @param own - The character's feature rows.
 * @param rules - The features their content gives, from {@link ruleFeaturesOf}.
 * @param classes - Their classes.
 * @param overrides - The player's changes to features, for the effects switched off.
 * @returns The effects, without the ones switched off.
 */
export function characterEffects(
	own: CharacterFeature[],
	rules: RuleFeature[],
	classes: Pick<CharacterClass, "classId" | "level">[],
	overrides?: Record<string, FeatureOverride>,
): MechanicalEffect[] {
	return characterEffectList(own, rules, classes, overrides).flatMap((e) => (e.off ? [] : e.effect));
}

/**
 * Every effect of a character's features, switched off or not: the ones saved on their own rows,
 * and the ones read from the text of those rows and of their class, subclass,
 * species and background features.
 *
 * The same feature can be there twice, as an imported row and through the
 * matched class or species, so each feature name changes a number only once.
 * A version that follows the character's scores or level beats a saved
 * number, and a saved number beats fixed text (but takes its armor condition).
 *
 * @param own - The character's feature rows.
 * @param rules - The features their content gives, from {@link ruleFeaturesOf}.
 * @param classes - Their classes.
 * @param overrides - The player's changes to features, for the effects switched off.
 * @returns The effects with their sources.
 */
export function characterEffectList(
	own: CharacterFeature[],
	rules: RuleFeature[],
	classes: Pick<CharacterClass, "classId" | "level">[],
	overrides?: Record<string, FeatureOverride>,
): SourcedEffect[] {
	const level = classes.reduce((sum, c) => sum + c.level, 0);
	// "srd-2024_sorcerer" is "sorcerer" and "homebrew_blood-hunter" is "blood hunter".
	const classLevels = new Map(classes.map((c) => [c.classId.replace(/^.*[_:]/, "").replace(/-/g, " ").toLowerCase(), c.level]));
	const saved = own.flatMap((f) => (f.mechanicalEffectsOverride ?? []).map((effect) => ({ keys: ownKeys(f.name, rules), effect, row: f })));
	const read = [
		...rules.map((f) => ({
			keys: ruleKeys(f),
			from: { kind: "feature", key: f.rowKey ?? f.id, name: f.name } as EffectSource,
			row: null,
			effects: readFeatureText(f.name, f.text, { level, classLevel: f.classLevel, gainedAt: f.gainedAt, tableValue: f.tableValue, classLevels }),
		})),
		...own.map((f) => ({
			keys: ownKeys(f.name, rules),
			from: sourceOf(f, rules),
			row: f,
			effects: readFeatureText(f.name, f.description ?? f.snapshot?.text ?? null, { level, classLevel: null, gainedAt: f.grantedAtLevel, addedByHand: f.grantSource === "manual", tableValue: null, classLevels }),
		})),
	].flatMap(({ keys, effects, from, row }, source) => effects.map((e) => ({ ...e, keys, source, from, row })));
	// The ones that follow the character go first, so a fixed version of the same feature is the one left out.
	read.sort((a, b) => Number(b.follows) - Number(a.follows));

	/** Saved effects that the text replaces, with what counts instead (null when it's already in the list). */
	const replaced = new Map<MechanicalEffect, MechanicalEffect | null>();
	/** Which copy of a feature gave an effect. One copy can give two (+1 to Initiative, and the proficiency bonus). */
	const taken = new Map<string, number>();
	const out: { effect: MechanicalEffect; from: EffectSource; row: CharacterFeature | null; follows: boolean }[] = [];
	for (const { effect, follows, keys, source, from, row } of read) {
		const what = changes(effect);
		const id = readKey(effect);
		if (keys.some((k) => (taken.get(`${k}|${id}`) ?? source) !== source)) continue;
		const same = saved.filter((s) => s.keys.some((k) => keys.includes(k)) && changes(s.effect) === what && sameFormula(s.effect, effect));
		// The same number with its armor condition is better than the number alone.
		const better = follows || same.every((s) => replaced.get(s.effect) === null || "amount" in s.effect && "amount" in effect && s.effect.amount === effect.amount);
		for (const k of keys) taken.set(`${k}|${id}`, source);
		if (!better) {
			// The saved number stays, but the armor the text names still stops it.
			for (const { effect: kept } of same) {
				if (replaced.has(kept)) continue;
				if (kept.type === "SpeedModifier" && effect.type === "SpeedModifier" && effect.condition) replaced.set(kept, { ...kept, condition: effect.condition });
				if (kept.type === "AC" && effect.type === "AC" && effect.requiresArmor) replaced.set(kept, { ...kept, requiresArmor: true });
			}
			continue;
		}
		for (const s of same) replaced.set(s.effect, null);
		out.push({ effect, from, row, follows });
	}
	const kept = saved.flatMap(({ effect, row }) => {
		const counts = replaced.has(effect) ? replaced.get(effect) : effect;
		return counts ? [{ effect: counts, from: sourceOf(row, rules), row, follows: false }] : [];
	});
	/** How many effects of a source changed the same thing so far, to number the later ones. */
	const times = new Map<string, number>();
	const list = [...kept, ...out].map(({ effect, from, row, follows }) => {
		// Picks for different levels can share one row in Notes, so the pick is part of the key.
		const slotKey = slotKeyOf(row);
		const kind = follows ? `${effectKind(effect)}${SCALES}` : effectKind(effect);
		const what = slotKey ? `${kind}@${slotKey}` : kind;
		const n = (times.get(`${from.key}|${what}`) ?? 0) + 1;
		times.set(`${from.key}|${what}`, n);
		return { effect, source: from, effectKey: n > 1 ? `${what}#${n}` : what };
	});
	return list.map((e) => {
		const o = overrides?.[e.source.key];
		const keys = list.filter((x) => x.source.key === e.source.key).map((x) => x.effectKey);
		// Checked after repeats are left out: switching one copy off must not bring the other one back.
		return { ...e, off: !!o?.switchedOff || isSwitchedOff(o?.effectsOff, e.effectKey, keys) };
	});
}

/** The content a character's features come from. */
export interface RuleSources {
	classes: Pick<CharacterClass, "classId" | "subclassId" | "level">[];
	/** Class and subclass rows by id. */
	progressions: Record<string, { progression: string | null } | undefined>;
	/** The feature ids of the species, its lineage and the background. */
	otherIds: string[];
	/** Feature rows by id. */
	features: Record<string, ContentFeature | undefined>;
	/** Feats, for a background that names one ("Alert"). */
	feats: ContentFeature[];
}

/**
 * The features a character has through their class, subclass, species and
 * background, with the levels that decide their numbers.
 *
 * @param sources - The character's classes and the content rows.
 * @returns The features; one without text has an empty one, so a choice made for it is still found in Notes.
 */
export function ruleFeaturesOf({ classes, progressions, otherIds, features, feats }: RuleSources): RuleFeature[] {
	const out = new Map<string, RuleFeature>();
	for (const c of classes) {
		for (const source of [c.classId, c.subclassId]) {
			for (const [id, gainedAt] of featuresUpTo((source && progressions[source]?.progression) || null, c.level)) {
				const f = features[id];
				if (f) out.set(id, { id, name: f.name, text: f.description ?? "", classLevel: c.level, gainedAt, tableValue: classTableValue(f, c.level) });
			}
		}
	}
	for (const id of otherIds) {
		const f = features[id];
		if (!f?.description) continue;
		// A background's feat is only named in its text, so its own row has to be found.
		const named = f.description.trim().toLowerCase();
		const feat = feats.find((x) => x.name.trim().toLowerCase() === named);
		const text = feat ? featText(feat as ContentFeature & { mechanicalEffects: unknown }) : f.description;
		if (text) out.set(feat?.id ?? id, { id: feat?.id ?? id, ...(feat ? { rowKey: id } : {}), name: feat?.name ?? f.name, text, classLevel: null, gainedAt: 1, tableValue: null });
	}
	return [...out.values()];
}
