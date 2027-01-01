/**
 * Reads what an item does to the sheet's numbers from its rules text, the same
 * way engine/featureText does for features. The downloaded items only have
 * text, so a custom item gets the same numbers by using these sentences ("N"
 * is a number; capitals don't matter):
 *
 * - "You gain a +N bonus to Armor Class and saving throws while you wear this
 *   cloak." Armor Class, saving throws, ability checks, Initiative, spell
 *   attack rolls and one skill ("Dexterity (Stealth) checks") work, alone or
 *   in a list. "if you are wearing no armor and using no Shield" can follow Armor Class.
 * - "You gain a +N bonus to attack rolls and damage rolls made with this magic
 *   weapon." It counts for that weapon only.
 * - "You have a bonus to … determined by its rarity": N is in the item's name, "(+1)".
 * - "Your Strength is N while you wear these gauntlets." It only helps a lower score.
 * - "Your Constitution increases by N, to a maximum of M."
 * - "Your Speed becomes N feet unless your Speed is higher."
 * - "You have a Swim Speed of N feet." Climb, fly and burrow work too.
 * - "Your Hit Point maximum increases by N for each level you have attained."
 * - "Your spell save DC and spell attack bonus each increase by N."
 * - Every sentence that works for a feature: speeds, senses, resistances, a
 *   base Armor Class, Advantage and Disadvantage.
 *
 * Armor marked as giving Disadvantage on Stealth checks does so without any text.
 *
 * An item's sentences often say more than one thing ("…, and you know
 * Abyssal"), so each part is read by itself. What has to be turned on, lasts
 * for a time, or depends on something the sheet doesn't know stays text.
 *
 * When it counts: while the item is worn or held, and attuned when it needs
 * that. "On your person" and "attuned to" don't need it worn, and a weapon's
 * own bonus counts on its attack whether it's in hand or not. Pure functions, no side effects.
 */

import type { CharacterClass, FeatureOverride, InventoryEntry } from "../types/character";
import type { ContentItem } from "../types/content";
import type { FlatBonusEffect, MechanicalEffect, SpeedModifierEffect } from "../types/mechanicalEffects";
import { ABILITY_WORDS } from "./abilities";
import { readAdvantage } from "./advantageText";
import { OFFERS_OPTIONS, TEMPORARY, effectKind, readSentence, sentencesOf, type SourcedEffect, type TextContext } from "./featureText";
import { itemFor, itemName } from "./inventory";
import { isWeapon } from "./sheetStats";
import { SKILL_NAMES } from "./skills";

/** What has to be true for an item's effect to count, besides attunement: worn or held, on the character, or part of the weapon's own attack. */
export type ItemUse = "worn" | "carried" | "attack";

/** An effect in an item's text. */
export interface ItemTextEffect {
	effect: MechanicalEffect;
	use: ItemUse;
}

/** One effect of an item on the character. */
export interface ItemEffect extends SourcedEffect {
	/** It would count now: worn or carried as it needs, attuned, and not the same as another item's. Switches are separate, in `off`. */
	counts: boolean;
	use: ItemUse;
}

/** The start of a source key for an item's effects; the rest is the inventory entry's id. */
const ITEM_KEY = "item:";

/** "it", "this cloak", "these gauntlets": the item itself, and not "no armor" or "Heavy armor". */
const THE_ITEM = "(?:it|them|this|these|the|your|an?)\\b";
/** The rest of the item's name ("this magic armor", "the ring of protection"). It stops at a word that adds something ("this cloak and are in dim light"). */
const ITS_NAME = "(?: (?!(?:and|or|but|if|when|while|as|until|unless|in|on|at|during|within|with|against|to|for|before|after)\\b)[^ ,]+)*";
const USING = "(?:you(?:'re| are)? )?(wear(?:ing)?|hold(?:ing)?|wield(?:ing)?|carry(?:ing)?|attuned to)(?: or (?:wear|hold|carry)(?:ing)?)?";
/** "While wearing this ring, …" */
const USE_FIRST = new RegExp(`^(?:while|when|as long as) ${USING} ${THE_ITEM}${ITS_NAME}, (.+)$`);
/** "… while you wear this cloak" */
const USE_LAST = new RegExp(`^(.+?),? while ${USING} ${THE_ITEM}${ITS_NAME}$`);
/** "While the weapon is on your person, …", "As long as this weapon is within your reach and you are attuned to it, …" */
const ON_PERSON = /^(?:while|as long as) (?:it|this|the)\b[^,]*\b(?:on your person|within your reach(?: and you(?:'re| are) attuned to it)?), (.+)$/;
/** "You gain the following benefits", or "This medallion provides three benefits while it is on your person". */
const BENEFITS = /\b(?:the following|these|provides \w+)(?: \w+)? (?:benefits?|effects?|properties)\b/;
/** A sentence that starts like this is about something that isn't always true. Being without armor can be checked. */
const DEPENDS = /^(?:if|when|whenever|while|once|as long as|during|for|in|on|at) (?!you aren't wearing (?:any )?armor\b)/;
/** One of those that's over right away, or a curse that lasts as long as the attunement, so what follows still counts. */
const NOTHING_TO_TURN_ON = /^(?:(?:if|when|whenever) you (?:hit|fail|succeed|roll)|as long as you remain cursed)\b/;
/** A part of a sentence that says when the rest of it is true. */
const QUALIFIED = /\b(?:if|when|whenever|while|until|unless|as long as|instead|only|except)\b/;
/** Between two things a sentence says about the character. */
const NEXT_PART = /,? and (?=(?:you|your|can|spell attack rolls have|attack rolls against you have)\b)|, (?=(?:you|your)\b)/;
/** When a benefit stops for a while, said after it (Cloak of Displacement), and how the sheet says it. */
const SUSPENDED: [RegExp, string][] = [
	[/^if you take damage, (?:the|this) property ceases to function until the start of your next turn$/, "you took damage since your last turn"],
	[/^(?:the|this) property is suppressed while your speed is 0$/, "your Speed is 0"],
];
/** Mithral has the Stealth mark of the armor it's made like, and its text says it doesn't count. */
const QUIET_ARMOR = /\bimposes disadvantage on dexterity \(stealth\) checks\b[^.]*\bdoesn['\u2019]t\b/i;

const BONUS = /^you (?:gain|have) a (?:\+(\d+) )?bonus to (.+)$/;
/** "…determined by the Shield's rarity, in addition to the Shield's normal bonus to AC" */
const BY_RARITY = / determined by (?:the \w+'s|its) rarity\b.*$/;
const OWN_ATTACK = /^attack rolls and damage rolls made with (?:this (?:magic )?weapon|it)\b/;
const UNARMORED_ONLY = /^(?:armor class|ac) if (?:you are|you're) wearing no armor( and (?:using|wielding) no shield)?$/;
const WEAPON_PROFICIENCY = /^you have proficiency with the ([a-z ]+?) and ([a-z ]+)$/;
const SCORE_IS = /^your (\w+)(?: score)? is (\d+)$/;
const SCORE_FROM_TABLE = /^your (\w+)(?: score)? changes to a score granted by the \w+$/;
const SCORE_INCREASE = /^your (\w+)(?: score)? increases by (\d+),? to a maximum of (\d+)$/;
const SPEED_AT_LEAST = /^your speed becomes (\d+) feet unless your speed is higher$/;
const SPEED_IS = /^you (?:have|gain) a (climb|swim|fly|burrow)(?:m?ing)? speed of (\d+) feet$/;
const HP_EACH_LEVEL = /^your hit point maximum increases by (\d+) for each level you have attained$/;
const SPELL_BOTH = /^your spell save dc and spell attack bonus each increase by (\d+)$/;
/** Goggles of Night, after the sentence that gives Darkvision. */
const LONGER_DARKVISION = /^if you already have darkvision, wearing the \w+ increases its range by (\d+) feet$/;

/** What "a +1 bonus to …" can name. Skills are matched apart. */
const BONUS_TARGETS: Record<string, FlatBonusEffect["target"] | "ac"> = {
	"armor class": "ac",
	ac: "ac",
	"saving throws": "savingThrowAll",
	"ability checks": "abilityCheck",
	initiative: "initiative",
	"initiative rolls": "initiative",
	"spell attack rolls": "spellAttack",
};

/**
 * The key an item's switches are kept under in the character's settings.
 *
 * @param entryId - The inventory entry's id.
 * @returns The key.
 */
export function itemSourceKey(entryId: string): string {
	return `${ITEM_KEY}${entryId}`;
}

/**
 * The inventory entry a source is, whether the source is one of its effects or the armor itself.
 *
 * @param inventory - The character's inventory.
 * @param key - The source's key.
 * @returns The entry, or undefined when it's gone.
 */
export function entryOfSource(inventory: readonly InventoryEntry[], key: string): InventoryEntry | undefined {
	if (key.startsWith(ITEM_KEY)) return inventory.find((e) => itemSourceKey(e.id) === key);
	return inventory.find((e) => e.equipped && e.itemContentId === key);
}

/**
 * The bonus in a magic item's name: 1 for "Longsword (+1)" and "Wand of the War Mage +1".
 *
 * @param name - The item's name.
 * @returns The bonus, or null when the name has none.
 */
function bonusInName(name: string): number | null {
	const n = /\+(\d+)\)?$/.exec(name.trim())?.[1];
	return n ? Number(n) : null;
}

/**
 * The score an item's own row of a table gives ("| Belt of Giant Strength (hill) | 21 | Rare |").
 *
 * @param item - The item.
 * @returns The score, or null when no row has its name.
 */
function scoreInTable(item: Pick<ContentItem, "name" | "description">): number | null {
	/**
	 * A name with only its letters.
	 *
	 * @param name - The name.
	 * @returns The letters in lower case.
	 */
	const letters = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");
	for (const line of (item.description ?? "").split("\n")) {
		const [, name, score] = /^\s*\|([^|]+)\|\s*(\d+)\s*\|/.exec(line) ?? [];
		if (name && letters(name) === letters(item.name)) return Number(score);
	}
	return null;
}

/**
 * Reads the things a "+N bonus to" is for.
 *
 * @param words - The words after "bonus to".
 * @param amount - The bonus.
 * @returns An effect for each, or null when one of them isn't something the sheet can count.
 */
export function bonusesTo(words: string, amount: number): MechanicalEffect[] | null {
	const out: MechanicalEffect[] = [];
	for (const what of words.split(/,? and |, /)) {
		const target = BONUS_TARGETS[what];
		const skill = /^\w+ \(([\w ]+)\) checks$/.exec(what)?.[1];
		const save = ABILITY_WORDS[/^(\w+) saving throws$/.exec(what)?.[1] ?? ""];
		const skillKey = skill && Object.keys(SKILL_NAMES).find((k) => SKILL_NAMES[k].toLowerCase() === skill);
		if (target === "ac") out.push({ type: "AC", id: "text-ac-bonus", mode: "bonus", amount });
		else if (save) out.push({ type: "FlatBonus", id: `text-save-${save}`, target: "savingThrowAll", amount, ability: save });
		else if (target) out.push({ type: "FlatBonus", id: `text-${target}`, target, amount });
		else if (skillKey) out.push({ type: "FlatBonus", id: `text-skill-${skillKey}`, target: "skillCheck", amount, skillKey });
		else return null;
	}
	return out;
}

/**
 * Reads what items and spells say in the same words: speeds, hit points,
 * spell bonuses and everything features can say.
 *
 * @param part - The part, starting with "you" or "your".
 * @param name - The item's or spell's name.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, or null when it isn't a part the sheet can count.
 */
export function readStatement(part: string, name: string, ctx: TextContext): MechanicalEffect[] | null {
	let m = SPEED_AT_LEAST.exec(part);
	if (m) return [{ type: "SpeedModifier", id: "text-speed", mode: "walk", amount: Number(m[1]), operation: "set" }];
	m = SPEED_IS.exec(part);
	if (m) return [{ type: "SpeedModifier", id: `text-speed-${m[1]}`, mode: m[1] as SpeedModifierEffect["mode"], amount: Number(m[2]), operation: "set" }];
	m = HP_EACH_LEVEL.exec(part);
	if (m) return [{ type: "FlatBonus", id: "text-hp", target: "maxHp", amount: Number(m[1]), perLevel: true }];
	m = SPELL_BOTH.exec(part);
	if (m) return (["spellSaveDc", "spellAttack"] as const).map((target) => ({ type: "FlatBonus", id: `text-${target}`, target, amount: Number(m![1]) }));
	const shared = readSentence(part, true, name, ctx);
	return shared && [shared].flat().map((e) => e.effect);
}

/**
 * Reads one part of a sentence.
 *
 * @param part - The part, starting with "you" or "your".
 * @param item - The item.
 * @param entryId - Its inventory entry, for a weapon's own bonus.
 * @param ctx - The levels that decide its numbers.
 * @param weapons - The kinds of weapon an earlier part of the sentence named, for "such weapons".
 * @returns The effects, or null when it isn't a part the sheet can count.
 */
function readPart(part: string, item: ContentItem, entryId: string, ctx: TextContext, weapons: string[]): MechanicalEffect[] | null {
	const bonus = BONUS.exec(part);
	if (bonus) {
		const amount = bonus[1] ? Number(bonus[1]) : bonusInName(item.name);
		if (!amount) return null;
		const words = bonus[2].replace(BY_RARITY, "");
		if (OWN_ATTACK.test(words)) {
			return (["attackRoll", "damageRoll"] as const).map((target) => ({ type: "FlatBonus", id: `text-${target}`, target, amount, weaponId: entryId }));
		}
		if (words === "damage rolls made with such weapons" && weapons.length) return [{ type: "FlatBonus", id: "text-damageRoll", target: "damageRoll", amount, weapons }];
		const bare = UNARMORED_ONLY.exec(words);
		if (bare) return [{ type: "AC", id: "text-ac-bonus", mode: "bonus", amount, requiresUnarmored: true, ...(bare[1] ? { requiresNoShield: true } : {}) }];
		return bonusesTo(words, amount);
	}
	let m = WEAPON_PROFICIENCY.exec(part);
	if (m) {
		weapons.push(m[1], m[2]);
		return [{ type: "ProficiencyGrant", id: "text-weapons", category: "weapon", options: [m[1], m[2]] }];
	}
	m = SCORE_IS.exec(part) ?? SCORE_FROM_TABLE.exec(part);
	if (m) {
		const ability = ABILITY_WORDS[m[1]];
		const score = m[2] ? Number(m[2]) : scoreInTable(item);
		return ability && score ? [{ type: "AbilityScoreBonus", id: `text-score-${ability}`, ability, amount: score, atLeast: true }] : null;
	}
	m = SCORE_INCREASE.exec(part);
	if (m) {
		const ability = ABILITY_WORDS[m[1]];
		return ability ? [{ type: "AbilityScoreBonus", id: `text-score-${ability}`, ability, amount: Number(m[2]), max: Number(m[3]) }] : null;
	}
	return readStatement(part, item.name, ctx);
}

/**
 * Reads everything an item's text does to the sheet's numbers, and what its armor does to Stealth.
 *
 * @param item - The item, with its text.
 * @param entryId - Its inventory entry.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, in the order of the text, each with when it counts.
 */
export function readItemText(item: ContentItem, entryId: string, ctx: TextContext): ItemTextEffect[] {
	const text = item.description;
	const out: ItemTextEffect[] = [];
	if (item.stealthDisadvantage && !QUIET_ARMOR.test(text ?? "")) {
		out.push({ effect: { type: "Advantage", id: "armor-stealth", state: "disadvantage", roll: "check", skillKey: "stealth" }, use: "worn" });
	}
	if (!text || OFFERS_OPTIONS.test(text)) return out;
	// A sentence that doesn't say "while wearing it" counts too, unless an earlier one was about something temporary.
	let plainUse: ItemUse | null = "worn";
	/** The same, for advantage in a situation: it also counts after something that only takes a moment, such as a Reaction. */
	let usualUse: ItemUse | null = "worn";
	/** When what the text said about attackers doesn't count. */
	const suspended: string[] = [];
	for (const sentence of sentencesOf(text)) {
		const s = sentence.replace(/^in addition, /, "");
		const longer = LONGER_DARKVISION.exec(s);
		if (longer) {
			for (const { effect } of out) if (effect.type === "SenseGrant" && effect.sense === "darkvision") effect.orAdd = Number(longer[1]);
			continue;
		}
		const against = out.findLast(({ effect }) => effect.type === "AttacksAgainst")?.effect;
		const stops = against && SUSPENDED.find(([pattern]) => pattern.test(s))?.[1];
		if (stops && against.type === "AttacksAgainst") {
			suspended.push(stops);
			against.when = `unless ${suspended.join(" or ")}`;
			continue;
		}
		if (TEMPORARY.test(s)) {
			plainUse = null;
			// What has to be turned on or lasts a while can be what gives the rest.
			if (TEMPORARY.test(s.replace(/\breaction\b/g, ""))) usualUse = null;
			continue;
		}
		const first = USE_FIRST.exec(s);
		const last = first ? null : USE_LAST.exec(s);
		const carried = ON_PERSON.exec(s);
		const verb = first?.[1] ?? last?.[2];
		const said: ItemUse | null = carried || /^(?:carry|attuned)/.test(verb ?? "") ? "carried" : verb ? "worn" : null;
		const rest = carried?.[1] ?? first?.[2] ?? last?.[1] ?? s;
		if (DEPENDS.test(rest)) {
			// Some conditions are ones the sheet knows: "When you roll Initiative, …", "While you're wearing armor, …".
			const known = readSentence(rest, true, item.name, ctx);
			if (known) {
				const use = said ?? plainUse;
				if (use) out.push(...[known].flat().map(({ effect }) => ({ effect, use })));
				continue;
			}
			// What follows can be a result of it ("If you do, …"), so only sentences that say when they count are read from here.
			plainUse = null;
			if (!NOTHING_TO_TURN_ON.test(rest)) usualUse = null;
			continue;
		}
		if (BENEFITS.test(rest)) {
			plainUse = usualUse = /\bon your person\b/.test(s) ? "carried" : (said ?? "worn");
			continue;
		}
		if (!/^(?:you|your|if you|while you|when you)\b/.test(rest)) {
			// The rules can also say it about the item or an attacker: "the robe gives you Advantage on…", "any creature has Disadvantage on attack rolls against you".
			const use = said ?? plainUse;
			const pieces = rest.split(NEXT_PART).map((p) => [p, readAdvantage(p)] as const);
			if (use && !pieces.some(([p, read]) => !read && QUALIFIED.test(p))) out.push(...pieces.flatMap(([, read]) => read ?? []).map((effect) => ({ effect, use })));
			continue;
		}
		const weapons: string[] = [];
		// "If you aren't wearing armor, your base Armor Class is…" is one thing, with its condition.
		const parts = (/^you/.test(rest) ? rest.split(NEXT_PART) : [rest]).map((p) => p.replace(/^you also /, "you "));
		const read = parts.map((p) => readPart(p, item, entryId, ctx, weapons));
		// "…, and you lose it when…": a condition in a part that can't be read may be about all of it. What the
		// character "can" do as well ("can move along ceilings, while leaving your hands free") is only about itself.
		if (parts.some((p, i) => !read[i] && !p.startsWith("can ") && QUALIFIED.test(p))) continue;
		for (const effect of read.flatMap((r) => r ?? [])) {
			const own = effect.type === "FlatBonus" && effect.weaponId !== undefined;
			if (own && !isWeapon(item)) continue;
			// Advantage for a situation is only offered after a roll, so it can come after a Reaction (Scarab of Protection) or a hit (Holy Avenger).
			const offered = effect.type === "Advantage" && effect.when !== undefined;
			const use = said ?? plainUse ?? (offered ? usualUse : null);
			// After something temporary, a weapon's own bonus is most likely part of it.
			if (use) out.push({ effect, use: own ? "attack" : use });
		}
	}
	// The same benefit can be in a text twice, as a sentence and in a list.
	const seen = new Set<string>();
	return out.filter(({ effect }) => {
		const key = JSON.stringify(effect);
		return !seen.has(key) && !!seen.add(key);
	});
}

/**
 * Every effect of the items a character has, whether it counts now or not.
 *
 * Two items with the same name give an effect once, like two of the same
 * feature do; one that's switched off leaves it to the other. A weapon's own bonus is about that weapon, so each keeps its own.
 *
 * @param inventory - The character's inventory.
 * @param items - Item rows by content id.
 * @param classes - The character's classes, for what grows with the level.
 * @param overrides - The player's switches (see {@link itemSourceKey}).
 * @returns The effects, in inventory order.
 */
export function itemEffectList(
	inventory: readonly InventoryEntry[],
	items: Record<string, ContentItem>,
	classes: readonly Pick<CharacterClass, "level">[],
	overrides?: Record<string, FeatureOverride>,
): ItemEffect[] {
	const ctx: TextContext = { level: classes.reduce((sum, c) => sum + c.level, 0), classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map() };
	/** What already counts, by item and what it changes. */
	const taken = new Set<string>();
	return inventory.flatMap((entry) => {
		const item = itemFor(entry, items);
		if (!item) return [];
		const source = { kind: "item" as const, key: itemSourceKey(entry.id), name: itemName(entry, item) };
		const o = overrides?.[source.key];
		const attuned = !item.requiresAttunement || entry.attuned;
		const same = entry.custom ? itemName(entry, item) : entry.itemContentId;
		/** How often this item changed the same thing so far, to number the later ones. */
		const times = new Map<string, number>();
		return readItemText(item, entry.id, ctx).map(({ effect, use }): ItemEffect => {
			const what = effectKind(effect);
			const n = (times.get(what) ?? 0) + 1;
			times.set(what, n);
			const effectKey = n > 1 ? `${what}#${n}` : what;
			const off = !!o?.switchedOff || !!o?.effectsOff?.includes(effectKey);
			let counts = attuned && (use !== "worn" || entry.equipped);
			if (counts && use !== "attack") {
				const id = `${same}|${effectKey}`;
				if (taken.has(id)) counts = false;
				else if (!off) taken.add(id);
			}
			return { effect, source, effectKey, use, counts, off };
		});
	});
}

/**
 * The effects of a character's items that count now: in use, attuned, and not switched off.
 *
 * @param args - The inventory, item rows, classes and switches, as {@link itemEffectList} takes them.
 * @returns The effects, in inventory order.
 */
export function countingItemEffects(...args: Parameters<typeof itemEffectList>): ItemEffect[] {
	return itemEffectList(...args).filter((e) => e.counts && !e.off);
}
