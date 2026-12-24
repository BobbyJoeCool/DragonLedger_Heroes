/**
 * Reads a Fight Club 5e character export (`<pc version="5"><character>…`, one
 * XML file). The format isn't documented: the number codes below were worked
 * out from real exports. Two things to know about it:
 *
 * - A tag whose value is 0 is left out, so a missing `<level>` on a spell means a cantrip.
 * - Everything is by name, not id, so content ids here are {@link nameId}s for match.ts to look up.
 *
 * The rules in the file are mostly 2014's. The numbers (scores, hit points,
 * slots) are kept as they were; which of its features are added is decided
 * after matching (`dropCovered` in match.ts).
 */

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { abilityModifier, proficiencyBonus } from "../../engine/abilities";
import { MAX_LEVEL } from "../../engine/builder";
import { featureResourceKey } from "../../engine/features";
import { levelHp } from "../../engine/hp";
import { EMPTY_PURSE } from "../../engine/money";
import { maxSpellSlots, pactMagicSlots } from "../../engine/spells";
import { EMPTY_COMBAT, normalizeVitals } from "../../engine/vitals";
import {
	ABILITY_KEYS,
	type AbilityScores,
	type CharacterClass,
	type CharacterDetails,
	type CharacterFeature,
	type CharacterHpRoll,
	type CharacterSettings,
	type CoinKey,
	type InventoryEntry,
	type KnownSpellEntry,
	type SkillEntry,
} from "../../types/character";
import type { AbilityKey, MechanicalEffect } from "../../types/mechanicalEffects";
import type { CharacterBundle } from "../characterExport";
import { ImportError, SUBCLASS_FEATURE, idName, nameId, type ImportedCharacter, type Portrait, type ReadFile } from "./types";

/** A parsed tag: its child tags by name, each a list. A tag with only text is a string. */
type Tag = Record<string, unknown>;

/** The 18 skills in the file's order: proficiency code 100 is Acrobatics, 117 is Survival. */
const SKILL_CODES: { key: string; ability: AbilityKey }[] = [
	{ key: "acrobatics", ability: "DEX" },
	{ key: "animalHandling", ability: "WIS" },
	{ key: "arcana", ability: "INT" },
	{ key: "athletics", ability: "STR" },
	{ key: "deception", ability: "CHA" },
	{ key: "history", ability: "INT" },
	{ key: "insight", ability: "WIS" },
	{ key: "intimidation", ability: "CHA" },
	{ key: "investigation", ability: "INT" },
	{ key: "medicine", ability: "WIS" },
	{ key: "nature", ability: "INT" },
	{ key: "perception", ability: "WIS" },
	{ key: "performance", ability: "CHA" },
	{ key: "persuasion", ability: "CHA" },
	{ key: "religion", ability: "INT" },
	{ key: "sleightOfHand", ability: "DEX" },
	{ key: "stealth", ability: "DEX" },
	{ key: "survival", ability: "WIS" },
];

/** The first skill's proficiency code; lower codes are saving throws, which the class gives. */
const FIRST_SKILL_CODE = 100;

/** Hit die sizes by the file's `hd` code. */
const HIT_DICE = [4, 6, 8, 10, 12];

/** Item types by the file's code; no code is plain gear. */
const ITEM_TYPES = ["Gear", "Light armor", "Medium armor", "Heavy armor", "Shield", "Melee weapon", "Ranged weapon", "Ammunition", "Rod", "Staff", "Wand", "Ring", "Potion", "Scroll", "Wondrous item", "Wealth"];

/** Damage types by the file's code. Only these three were in the exports checked; others are left out of the text. */
const DAMAGE_TYPES: Record<number, string> = { 1: "bludgeoning", 2: "piercing", 3: "slashing" };

/** What `<mod>`s without a category change, by the file's type code. */
const MOD = { maxHp: 9, initiative: 12, speed: 13 };

/** `<mod>` categories. */
const CATEGORY = { ability: 1, skill: 4 };

/** Classes that could cast every spell they knew in 2014, so their files mark none as prepared. */
const KNOWN_CASTERS = /^(bard|ranger|sorcerer|warlock)$/i;

/** The most spells a subclass or feature adds to the ones a known caster picks (2014's largest is 10). */
const MOST_BONUS_SPELLS = 10;

/** Classes whose every level counts toward the spell slots that classes share. */
const FULL_CASTERS = /^(bard|cleric|druid|sorcerer|wizard)$/i;

/** Classes that count half their levels. */
const HALF_CASTERS = /^(artificer|paladin|ranger)$/i;

/** How names say that something is from the 2024 rules. */
const RULES_2024 = /One D&D|5\.5|2024/i;

/** Entries that describe the species or background, or that the app already covers, rather than being features. */
const NOT_FEATURES = /^(description|age|size|speed|life ?span|creature type|suggested characteristics|ability score (increases?|improvement)|starting .+)$/i;

/** Coins kept as items: "Gold (gp)". */
const COIN_ITEM = /\((pp|gp|ep|sp|cp)\)$/i;

/** What a backpack holds, in pounds. */
const BACKPACK_POUNDS = 30;

const parser = new XMLParser({
	ignoreAttributes: true,
	// Text stays text: "007" and "1e3" are valid names.
	parseTagValue: false,
	// Every tag is a list, so one <item> and several are read the same way.
	isArray: () => true,
	// Also reads numbered characters such as &#8226; (a bullet), which the item texts are full of.
	htmlEntities: true,
});

/**
 * A tag's children with one name.
 *
 * @param tag - The parent.
 * @param name - The child tags' name.
 * @returns Those that have tags inside; empty ones and plain text are left out.
 */
function kids(tag: Tag | undefined, name: string): Tag[] {
	const list = tag?.[name];
	return Array.isArray(list) ? list.filter((x): x is Tag => typeof x === "object" && x !== null) : [];
}

/**
 * The texts of a tag's children with one name.
 *
 * @param tag - The parent.
 * @param name - The child tags' name.
 * @returns Their texts, trimmed, without empty ones.
 */
function texts(tag: Tag | undefined, name: string): string[] {
	const list = tag?.[name];
	return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean) : [];
}

/**
 * The text of a tag's child.
 *
 * @param tag - The parent.
 * @param name - The child tag's name.
 * @returns Its text, or "" when it's missing or empty.
 */
function text(tag: Tag | undefined, name: string): string {
	return texts(tag, name)[0] ?? "";
}

/**
 * The number in a tag's child.
 *
 * @param tag - The parent.
 * @param name - The child tag's name.
 * @param fallback - Used when it's missing or not a number. The file leaves zeros out, so usually 0.
 * @returns The number.
 */
function num(tag: Tag | undefined, name: string, fallback = 0): number {
	const value = text(tag, name);
	const n = Number(value);
	return value !== "" && Number.isFinite(n) ? n : fallback;
}

/**
 * A comma-separated list of numbers ("16,8,16,8,12,12,").
 *
 * @param value - The text.
 * @returns The numbers; anything else in it becomes 0.
 */
function numbers(value: string): number[] {
	return value.replace(/,\s*$/, "").split(",").map((x) => Math.max(0, Math.trunc(Number(x)) || 0));
}

/**
 * A name without the rules version compendiums add: "Monk (One D&D)", "Monk 2024", "Level 3: Deflect Attacks".
 *
 * @param name - The name in the file.
 * @returns The plain name.
 */
function withoutEdition(name: string): string {
	return name
		.replace(/^Level \d+: /i, "")
		.replace(/\s*(\((One D&D|(5\.5e?|2014|2024))[^)]*\)|\b(2014|2024))$/i, "")
		.trim();
}

/**
 * A small formula from a tracker: whole numbers and codes joined by "+".
 *
 * @param formula - The text, e.g. "1+%6" (1 plus the Charisma modifier).
 * @param scores - The character's ability scores.
 * @param level - The character's level.
 * @returns The value (at least 1), or null when it holds something else, like dice.
 */
function formulaValue(formula: string, scores: AbilityScores, level: number): number | null {
	let sum = 0;
	for (const part of formula.split("+")) {
		const [, code, plain] = /^\s*(?:%(\d)|(\d+))\s*$/.exec(part) ?? [];
		if (plain !== undefined) sum += Number(plain);
		// %1 to %6 are the ability modifiers in order; %8 is the proficiency bonus.
		else if (code !== undefined && Number(code) >= 1 && Number(code) <= 6) sum += abilityModifier(scores[ABILITY_KEYS[Number(code) - 1]]);
		else if (code === "8") sum += proficiencyBonus(level);
		else return null;
	}
	return Math.max(1, sum);
}

/** One `<feat>` and where it was found. */
interface FoundFeat {
	tag: Tag;
	name: string;
	/** Shown before the feature's summary: the class, species or background it came with, or "Feat". */
	source: string;
	/** A feat the player took, rather than something a class, species or background gives. */
	taken: boolean;
}

/**
 * The parts of the sheet a feature changes by itself: hit points, initiative and speed. The app
 * only applies what's saved on the character, so nothing here is added twice by the 2024 content.
 *
 * @param feat - The feature.
 * @returns The effects, or null when there are none.
 */
function effectsOf(feat: FoundFeat): MechanicalEffect[] | null {
	const out: MechanicalEffect[] = [];
	for (const [i, mod] of kids(feat.tag, "mod").entries()) {
		const amount = num(mod, "value");
		if (text(mod, "category") || !amount) continue;
		const type = num(mod, "type");
		if (type === MOD.maxHp) out.push({ type: "FlatBonus", id: `mod-${i}`, target: "maxHp", amount });
		if (type === MOD.initiative) out.push({ type: "FlatBonus", id: `mod-${i}`, target: "initiative", amount });
		if (type === MOD.speed) out.push({ type: "SpeedModifier", id: `mod-${i}`, mode: "walk", amount, operation: "add" });
	}
	return out.length ? out : null;
}

/**
 * The class rows.
 *
 * @param tags - The `<class>` tags.
 * @param name - The character's name, for the error.
 * @returns One row per class, in the file's order (the first is the one the character started in).
 * @throws ImportError when there is none, one is listed twice, or the levels total more than 20.
 */
function readClasses(tags: Tag[], name: string): CharacterClass[] {
	if (!tags.length) throw new ImportError(`${name} has no class in this file, so it can't be imported.`);
	// Added up as written: each row's own level is capped below, which would hide a single class above 20.
	let levels = 0;
	const rows = tags.map((tag, order): CharacterClass => {
		const subclass = kids(tag, "feat")
			.map((f) => SUBCLASS_FEATURE.exec(withoutEdition(text(f, "name")))?.[1])
			.find(Boolean);
		levels += Math.max(1, Math.trunc(num(tag, "level", 1)));
		return {
			id: "",
			characterId: "",
			// "Bard (Heavy Metal)" is a player's own version of the Bard.
			classId: nameId(withoutEdition(text(tag, "name")).replace(/\s*\([^)]*\)$/, "") || "Unnamed class"),
			subclassId: subclass ? nameId(withoutEdition(subclass)) : null,
			level: Math.min(MAX_LEVEL, Math.max(1, Math.trunc(num(tag, "level", 1)))),
			order,
		};
	});
	if (new Set(rows.map((r) => r.classId)).size !== rows.length) throw new ImportError(`${name} has the same class twice in this file.`);
	if (levels > MAX_LEVEL) throw new ImportError(`${name} is above level ${MAX_LEVEL} in this file.`);
	return rows;
}

/**
 * The ability scores as Fight Club shows them. The file has the scores before any increase, and
 * the increases from the species, class levels and feats as `<mod>`s. They're added together here:
 * in 2024 the species gives none, so nothing in the app would add them again.
 *
 * @param c - The `<character>` tag.
 * @param givers - The tags whose own `<mod>`s count: species, classes and every feature.
 * @param name - The character's name, for the error.
 * @returns The scores, each 1 to 30.
 * @throws ImportError when the file doesn't have six scores.
 */
function readScores(c: Tag, givers: Tag[], name: string): AbilityScores {
	const base = numbers(text(c, "abilities"));
	if (base.length !== 6 || base.some((n) => n < 1)) throw new ImportError(`${name} is missing ability scores in this file.`);
	for (const mod of givers.flatMap((g) => kids(g, "mod"))) {
		// No type means 0, which is Strength.
		const ability = num(mod, "type");
		if (num(mod, "category") === CATEGORY.ability && ability in base) base[ability] += Math.trunc(num(mod, "value"));
	}
	return Object.fromEntries(ABILITY_KEYS.map((k, i) => [k, Math.min(30, Math.max(1, base[i]))])) as AbilityScores;
}

/**
 * Hit point records that add up to the file's maximum. The file only has the total; keeping
 * records (instead of a fixed maximum) lets levelling up and Constitution changes work as usual.
 * What's shared out is what each level adds, Constitution included, because the sheet never
 * counts a level as less than 1.
 *
 * @param total - The maximum in the file, Constitution included.
 * @param classes - The class rows.
 * @param dice - Each class's hit die, in the same order.
 * @param conMod - The Constitution modifier.
 * @returns One record per level.
 */
function readHpRolls(total: number, classes: CharacterClass[], dice: number[], conMod: number): CharacterHpRoll[] {
	const levels = classes.flatMap((c, i) => Array.from({ length: c.level }, () => ({ classId: c.classId, die: dice[i] })));
	const least = levelHp(1, conMod);
	// A total below the least possible can't be written as rolls; readCharacter sets it as a fixed maximum.
	let left = Math.max(levels.length * least, total);
	// A total the dice can't reach (a bonus the file doesn't explain) has to go over them somewhere.
	const reachable = left <= levels.reduce((sum, l) => sum + levelHp(l.die, conMod), 0);
	const adds: number[] = [];
	// Level 1 first, then the smallest dice: what doesn't fit on those is left for the bigger ones.
	const order = levels.map((_, i) => i).sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : levels[a].die - levels[b].die));
	order.forEach((i, done) => {
		const after = levels.length - done - 1;
		const most = levelHp(levels[i].die, conMod);
		const share = Math.ceil(left / (after + 1));
		// Level 1 is the die's maximum when that leaves the least for every later level; the rest is spread evenly.
		adds[i] = i === 0 && after > 0 ? Math.min(most, left - after * least) : reachable ? Math.min(most, share) : share;
		left -= adds[i];
	});
	return levels.map(({ classId }, i) => ({ id: "", characterId: "", classId, characterLevel: i + 1, method: i === 0 ? "max" : "rolled", rollValue: adds[i] - conMod, conModifierSnapshot: conMod }));
}

/**
 * The skills the character is proficient in. Written on each skill, so they stay right whatever
 * the class and background are matched to.
 *
 * @param givers - Every tag that can hold `<proficiency>` codes.
 * @param feats - The features, for the ones that double a skill's bonus.
 * @returns One changed skill row per proficient skill.
 */
function readSkills(givers: Tag[], feats: FoundFeat[]): SkillEntry[] {
	const codes = new Set(givers.flatMap((g) => texts(g, "proficiency")).map((p) => Number(p) - FIRST_SKILL_CODE));
	// A skill <mod> can also be a small bonus, so the feature has to say it's Expertise.
	const doubled = new Set(
		feats
			.filter((f) => /expertise|double (your )?proficiency|proficiency bonus is doubled/i.test(texts(f.tag, "text").join(" ")))
			.flatMap((f) => kids(f.tag, "mod"))
			.filter((m) => num(m, "category") === CATEGORY.skill)
			.map((m) => num(m, "type")),
	);
	return SKILL_CODES.flatMap(({ key, ability }, i): SkillEntry[] =>
		codes.has(i) || doubled.has(i) ? [{ id: key, kind: "skill", baseKey: key, name: null, ability, proficiency: doubled.has(i) ? "expertise" : "full", description: null }] : [],
	);
}

/**
 * The spellbook.
 *
 * @param classTags - The `<class>` tags.
 * @param classes - Their rows, in the same order.
 * @param race - The `<race>` tag, for the species' own spells.
 * @returns The spells, each listed once per class.
 */
function readSpells(classTags: Tag[], classes: CharacterClass[], race: Tag | undefined): KnownSpellEntry[] {
	const out = new Map<string, KnownSpellEntry>();
	classTags.forEach((tag, i) => {
		const { classId, level } = classes[i];
		const spells = kids(tag, "spell").filter((s) => text(s, "name"));
		const leveled = spells.filter((s) => num(s, "level") > 0);
		// Most 2014 known casters pick at most level + 4 spells, and subclasses add up to one per level or so.
		// A longer list is the whole class list, not what they can cast.
		const mostKnown = level + 4 + Math.min(MOST_BONUS_SPELLS, level);
		const allReady = KNOWN_CASTERS.test(idName(classId)) && leveled.length <= mostKnown && !leveled.some((s) => text(s, "prepared"));
		for (const s of spells) {
			const contentId = nameId(withoutEdition(text(s, "name")));
			const cantrip = num(s, "level") === 0;
			out.set(`${classId}|${contentId}`, { contentId, isPrepared: cantrip || allReady || text(s, "prepared") === "1", source: "class", sourceClassId: classId, usesSlot: !cantrip });
		}
	});
	const castingAbility = ABILITY_KEYS[num(race, "spellAbility", -1)];
	for (const s of kids(race, "spell").filter((x) => text(x, "name"))) {
		const contentId = nameId(withoutEdition(text(s, "name")));
		const cantrip = num(s, "level") === 0;
		out.set(`racial|${contentId}`, {
			contentId,
			isPrepared: true,
			source: "racial",
			usesSlot: !cantrip,
			...(cantrip ? {} : { freeCasts: { used: 0, max: 1 } }),
			...(castingAbility ? { castingAbility } : {}),
		});
	}
	return [...out.values()];
}

/**
 * The spell slots. A Warlock's are a pool of their own (Pact Magic), which the file mixes in with the rest.
 *
 * @param c - The `<character>` tag, which has the slots of all classes together.
 * @param classTags - The `<class>` tags, which have each class's own.
 * @param classes - Their rows, in the same order.
 * @returns The slots by level, and `pact`.
 */
function readSlots(c: Tag, classTags: Tag[], classes: CharacterClass[]): CharacterBundle["state"]["spellSlots"] {
	/**
	 * One tag's slots.
	 *
	 * @param tag - The tag.
	 * @returns The levels it has slots for. Place 0 in the file is the number of cantrips known.
	 */
	const slotsOf = (tag: Tag) => {
		const [most, now] = [numbers(text(tag, "slots")), numbers(text(tag, "slotsCurrent"))];
		return most.flatMap((max, l) => (l > 0 && l <= 9 && max > 0 ? [[String(l), { max, current: Math.min(max, now[l] ?? 0) }] as const] : []));
	};
	const casters = classes.filter((k) => FULL_CASTERS.test(idName(k.classId)) || HALF_CASTERS.test(idName(k.classId)));
	const own = classTags.map((tag, i) => {
		const [name, { level }] = [idName(classes[i].classId).toLowerCase(), classes[i]];
		// How many levels count toward shared slots. 2014 rounds a Paladin's or Ranger's half down; 2024, the Artificer and
		// anyone with no other class to share with round up.
		const roundedUp = RULES_2024.test(text(tag, "name")) || name === "artificer" || casters.length === 1;
		const half = roundedUp ? Math.ceil(level / 2) : Math.floor(level / 2);
		// Any other class with slots has them from a subclass such as Eldritch Knight, which counts a third.
		return { name, slots: slotsOf(tag), counts: FULL_CASTERS.test(name) ? level : HALF_CASTERS.test(name) ? half : Math.floor(level / 3) };
	});
	const pact = own.filter((k) => k.name === "warlock").flatMap((k) => k.slots);
	// The other casters, also when the file doesn't list their own slots.
	const others = own.filter((k) => k.name !== "warlock" && (k.slots.length || ((FULL_CASTERS.test(k.name) || HALF_CASTERS.test(k.name)) && k.counts > 0)));
	const together = slotsOf(c);
	const warlock = classes.find((k) => /^warlock$/i.test(idName(k.classId)));
	const only = !!warlock && !others.length;
	// The slots without Pact Magic: a single caster's own, or the shared table for several.
	const usual: CharacterBundle["state"]["spellSlots"] =
		others.length === 1 && others[0].slots.length ? Object.fromEntries(others[0].slots) : maxSpellSlots(others.reduce((sum, k) => sum + k.counts, 0));
	/**
	 * The pact slots inside the whole character's total, for a file that doesn't list the Warlock's own.
	 *
	 * @returns The slots, or none when the total doesn't have them. Which ones were spent isn't known, so the pact slots count as the ones left.
	 */
	const pactInTotal = (): typeof together => {
		const expected = warlock ? pactMagicSlots(warlock.level) : null;
		const found = expected && together.find(([level, slot]) => level === String(expected.level) && slot.max === (usual[level]?.max ?? 0) + expected.count);
		return found ? [[found[0], { max: expected.count, current: Math.min(expected.count, found[1].current) }] as const] : [];
	};
	const pool = pact.length ? pact : only ? together : pactInTotal();
	// All pact slots are of one level; the sheet works out which.
	const [pactLevel, pactSlots] = pool.length ? pool[pool.length - 1] : [];
	/**
	 * The slots of one level spent, over every class but the Warlock.
	 *
	 * @param level - The slot level.
	 * @returns How many.
	 */
	const spent = (level: string) => others.flatMap((k) => k.slots).reduce((sum, [l, s]) => sum + (l === level ? s.max - s.current : 0), 0);
	// Without a total for the whole character, it's the usual slots minus what each class spent.
	// A file with no slots at all gets none.
	const all = together.length ? together : !others.some((k) => k.slots.length) ? [] : Object.entries(usual).map(([level, { max }]) => [level, { max, current: Math.max(0, max - spent(level)) }] as const);
	const shared = all.flatMap(([level, slot]) => {
		// The whole character's total can have the pact slots added in. They're taken out, or they'd count twice.
		if (!pactSlots || level !== pactLevel || slot.max !== (usual[level]?.max ?? 0) + pactSlots.max) return [[level, slot] as const];
		const max = slot.max - pactSlots.max;
		return max > 0 ? [[level, { max, current: Math.min(max, Math.max(0, slot.current - pactSlots.current)) }] as const] : [];
	});
	return {
		// With no other caster, the slots of the whole character are the Warlock's.
		...(only ? {} : Object.fromEntries(shared)),
		...(pactSlots ? { pact: pactSlots } : {}),
	};
}

/**
 * One inventory entry. It carries its own details, used if nothing in the compendium matches.
 *
 * @param tag - An `<item>` or `<container>` tag.
 * @param id - The entry's id.
 * @param containerId - The entry it's inside, if any.
 * @returns The entry.
 */
function readItem(tag: Tag, id: string, containerId?: string): InventoryEntry {
	const detail = text(tag, "detail");
	const equipped = num(tag, "slot") > 0;
	const [one, two] = [text(tag, "damage1H"), text(tag, "damage2H")];
	const damage = [one, two && (one ? `${two} two-handed` : two)].filter(Boolean).join(", ");
	const lines = [detail, damage && `Damage: ${[damage, DAMAGE_TYPES[num(tag, "damageType")]].filter(Boolean).join(" ")}`, texts(tag, "text").join("\n")];
	return {
		id,
		itemContentId: nameId(text(tag, "name")),
		quantity: Math.max(0, Math.trunc(num(tag, "quantity", 1))),
		equipped,
		// The file doesn't say what's attuned. Its bonuses count while it's worn, so worn means attuned.
		attuned: equipped && /attun/i.test(detail),
		customName: text(tag, "name"),
		...(containerId ? { containerId } : {}),
		custom: {
			type: ITEM_TYPES[num(tag, "type")] ?? "Gear",
			weight: Math.max(0, num(tag, "weight")),
			// Values are in gold pieces.
			costCp: Math.max(0, Math.round(num(tag, "value") * 100)),
			description: lines.filter(Boolean).join("\n\n") || null,
		},
	};
}

/**
 * Everything carried, and the coins.
 *
 * @param c - The `<character>` tag.
 * @returns The inventory and the purse.
 */
function readInventory(c: Tag): { inventory: InventoryEntry[]; money: CharacterBundle["state"]["money"] } {
	const inventory: InventoryEntry[] = [];
	const money = { ...EMPTY_PURSE };
	let coins = false;
	/**
	 * Adds items to the inventory, or to the purse when they're coins.
	 *
	 * @param tags - The `<item>` tags.
	 * @param containerId - The entry they're inside, if any.
	 */
	const add = (tags: Tag[], containerId?: string) => {
		for (const tag of tags) {
			const name = text(tag, "name");
			if (!name) continue;
			const coin = COIN_ITEM.exec(name)?.[1].toLowerCase() as CoinKey | undefined;
			if (coin) {
				coins = true;
				money[coin] += Math.max(0, Math.trunc(num(tag, "quantity", 1)));
			} else inventory.push(readItem(tag, `fc-${inventory.length}`, containerId));
		}
	};
	add(kids(c, "item"));
	for (const box of kids(c, "container")) {
		const entry = { ...readItem(box, `fc-${inventory.length}`), ...(text(box, "name") ? {} : { itemContentId: nameId(text(box, "label") || "Container"), customName: text(box, "label") || "Container" }) };
		inventory.push(entry);
		add(kids(box, "item"), entry.id);
		const inside = inventory.filter((e) => e.containerId === entry.id).reduce((sum, e) => sum + e.quantity * (e.custom?.weight ?? 0), 0);
		// Only something with a capacity can hold things. The file has none, so it's a backpack's, or more when more is in it.
		Object.assign(entry.custom!, { type: "Container", capacity: Math.max(BACKPACK_POUNDS, Math.ceil(inside)), ...(num(box, "ignore") === 1 ? { contentsWeightless: true } : {}) });
	}
	// <money> is the gold rolled when the character was made; a coin item is the purse kept since.
	if (!coins) {
		const cp = Math.max(0, Math.round(num(c, "money") * 100));
		Object.assign(money, { gp: Math.floor(cp / 100), sp: Math.floor((cp % 100) / 10), cp: cp % 10 });
	}
	return { inventory, money };
}

/**
 * The features, and the uses tracked on them.
 *
 * @param feats - The features found, best source first.
 * @param classTrackers - The classes' `<tracker>` tags (counters with a name). Used only with a feature
 *   of the same name: the file also lists the counters of subclasses the character doesn't have.
 * @param ownTrackers - The character's own. One without a feature is the player's, and gets a row of its own.
 * @param scores - The ability scores, for trackers with a formula.
 * @param level - The character's level.
 * @returns The custom feature rows, the settings that track their uses, and the uses left.
 */
function readFeatures(
	feats: FoundFeat[],
	classTrackers: Tag[],
	ownTrackers: Tag[],
	scores: AbilityScores,
	level: number,
): { features: CharacterFeature[]; featureOverrides: NonNullable<CharacterSettings["featureOverrides"]>; classResources: CharacterBundle["state"]["classResources"] } {
	const features: CharacterFeature[] = [];
	const featureOverrides: NonNullable<CharacterSettings["featureOverrides"]> = {};
	const classResources: CharacterBundle["state"]["classResources"] = {};
	const trackers = new Map([...classTrackers, ...ownTrackers].map((t) => [text(t, "label").toLowerCase(), t]));
	/**
	 * The uses a tracker counts.
	 *
	 * @param tracker - The tracker, if any.
	 * @returns Its maximum and when it resets, or null when it doesn't count uses.
	 */
	const usesOf = (tracker: Tag | undefined) => {
		const max = tracker ? formulaValue(text(tracker, "formula"), scores, level) : null;
		const reset = num(tracker, "resetType");
		// Trackers that never reset are notes (a save DC, a die size), not uses.
		return max === null || (reset !== 1 && reset !== 2) ? null : { max, resetOn: reset === 1 ? ("shortRest" as const) : ("longRest" as const) };
	};
	/**
	 * The names a feature's tracker can have: "Rage", or "Call the Hunt" for "Call the Hunt (Path of the Beast)".
	 *
	 * @param name - The feature's name.
	 * @returns The names, in lower case.
	 */
	const labels = (name: string) => [name, name.replace(/\s*\(.*\)$/, "")].map((n) => n.toLowerCase());
	const named = new Set(feats.flatMap((f) => labels(f.name)));
	const loose = ownTrackers
		.filter((t) => text(t, "label") && !named.has(text(t, "label").toLowerCase()) && usesOf(t))
		.map((tag): FoundFeat => ({ tag, name: text(tag, "label"), source: "Counter", taken: true }));
	const seen = new Set<string>();
	for (const feat of [...feats, ...loose]) {
		// The same feature can be listed twice (once chosen, once given).
		if (seen.has(feat.name.toLowerCase())) continue;
		seen.add(feat.name.toLowerCase());
		const id = `fc-feature-${features.length}`;
		features.push({
			id,
			characterId: "",
			// "manual" rows are the sheet's custom features: listed, editable and deletable.
			grantSource: "manual",
			sourceContentId: null,
			grantedById: null,
			grantedAtLevel: null,
			isAutomatic: false,
			chosenOptions: { customSource: feat.source },
			mechanicalEffectsOverride: effectsOf(feat),
			snapshot: null,
			name: feat.name,
			description: texts(feat.tag, "text").join("\n\n") || null,
		});
		const tracker = labels(feat.name).map((l) => trackers.get(l)).find(Boolean);
		const uses = usesOf(tracker);
		if (!uses) continue;
		const key = `custom:${id}`;
		featureOverrides[key] = { uses: { name: feat.name, ...uses } };
		classResources[featureResourceKey(key)] = { max: uses.max, current: Math.min(uses.max, Math.max(0, Math.trunc(num(tracker, "value")))) };
	}
	return { features, featureOverrides, classResources };
}

/**
 * The id in a tag's `<imageData>`, which links a character to its picture.
 *
 * @param tag - The tag around it.
 * @returns The id, or "" when there is none.
 */
function imageId(tag: Tag): string {
	return text(kids(tag, "imageData")[0], "uid");
}

/**
 * The character's picture.
 *
 * @param root - The `<pc>` tag, which holds the pictures.
 * @param c - The `<character>` tag, which names one by its uid.
 * @returns The picture, or undefined when there is none or it isn't a JPEG or PNG.
 */
function readPortrait(root: Tag, c: Tag): Portrait | undefined {
	const uid = imageId(c);
	const image = uid ? kids(root, "imageData").find((d) => text(d, "uid") === uid) : undefined;
	const base64 = text(image, "encoded").replace(/\s+/g, "");
	// What the first bytes of a JPEG and a PNG look like in base64.
	const type = base64.startsWith("/9j/") ? "jpg" : base64.startsWith("iVBORw0KGgo") ? "png" : null;
	return type && /^[A-Za-z0-9+/]+={0,2}$/.test(base64) ? { base64, type } : undefined;
}

/**
 * One character.
 *
 * @param c - Its `<character>` tag.
 * @returns The character in the app's own shape, with names for content ids.
 * @throws ImportError when it has no name, usable class or ability scores.
 */
function readCharacter(c: Tag): CharacterBundle {
	const name = text(c, "name");
	if (!name) throw new ImportError("A character in this file has no name.");
	const classTags = kids(c, "class");
	const classes = readClasses(classTags, name);
	const level = classes.reduce((sum, k) => sum + k.level, 0);
	const race = kids(c, "race")[0];
	const background = kids(c, "background")[0];
	/**
	 * The features listed in one tag.
	 *
	 * @param tag - The parent.
	 * @param source - What to say they came from.
	 * @param taken - They're feats the player took.
	 * @returns Its named features.
	 */
	const featsIn = (tag: Tag | undefined, source: string, taken = false): FoundFeat[] =>
		kids(tag, "feat")
			.map((f) => ({ tag: f, name: withoutEdition(text(f, "name")), source, taken }))
			.filter((f) => f.name);
	const taken = featsIn(c, "Feat", true);
	/**
	 * Whether a feature is another copy of a feat the player took (some files list one in both places), so its bonuses count once.
	 *
	 * @param f - A feature from a class, species or background.
	 * @returns True when the name and the bonuses are the same.
	 */
	const isCopy = (f: FoundFeat) => taken.some((x) => x.name.toLowerCase() === f.name.toLowerCase() && JSON.stringify(x.tag.mod) === JSON.stringify(f.tag.mod));
	const given = [
		...classTags.flatMap((k) => featsIn(k, text(k, "name"))),
		...featsIn(race, text(race, "name") || "Species"),
		...featsIn(background, text(background, "name") || "Background"),
	];
	const feats = [...taken, ...given.filter((f) => !isCopy(f))];
	const givers = [...[race, background].filter((t): t is Tag => !!t), ...classTags, ...feats.map((f) => f.tag)];
	const scores = readScores(c, givers, name);
	const dice = classTags.map((k) => HIT_DICE[num(k, "hd")] ?? 8);
	// By class for now: the matched class can have another die, so applyFixes in match.ts turns these into dice.
	const hitDiceUsed: Record<string, number> = {};
	classTags.forEach((k, i) => {
		const used = classes[i].level - Math.min(classes[i].level, Math.max(0, Math.trunc(num(k, "hdCurrent"))));
		if (used) hitDiceUsed[classes[i].classId] = used;
	});
	const { features, featureOverrides, classResources } = readFeatures(
		// The bare "Sacred Oath" only says that a subclass is chosen here.
		feats.filter((f) => f.taken || !(NOT_FEATURES.test(f.name) || (SUBCLASS_FEATURE.test(f.name) && !f.name.includes(":")))),
		classTags.flatMap((t) => kids(t, "tracker")),
		kids(c, "tracker"),
		scores,
		level,
	);
	const { inventory, money } = readInventory(c);
	const hpMax = Math.trunc(num(c, "hpMax", 1));
	const conMod = abilityModifier(scores.CON);
	// The file's maximum leaves out what features add; a fixed maximum has to include it.
	const hpBonus = features.flatMap((f) => f.mechanicalEffectsOverride ?? []).reduce((sum, e) => sum + (e.type === "FlatBonus" && e.target === "maxHp" ? e.amount : 0), 0);
	const details: CharacterDetails = {};
	for (const key of ["age", "height", "weight", "eyes", "skin", "hair"] as const) if (text(race, key)) details[key] = text(race, key);
	return {
		character: {
			id: "",
			name,
			raceId: text(race, "name") ? nameId(withoutEdition(text(race, "name"))) : null,
			subraceId: null,
			backgroundId: text(background, "name") ? nameId(withoutEdition(text(background, "name"))) : null,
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
			currentHp: Math.max(0, Math.trunc(num(c, "hpCurrent"))),
			tempHp: 0,
			exhaustionLevel: 0,
			inventory,
			spellSlots: readSlots(c, classTags, classes),
			knownSpells: readSpells(classTags, classes, race),
			classResources,
			conditions: [],
			loadouts: [],
			deathSaveSuccesses: 0,
			deathSaveFailures: 0,
			inCombat: false,
			activeTransformId: null,
			transformTempHp: null,
			skillEntries: readSkills(givers, feats),
			quickAccessPins: [],
			hitDiceUsed,
			inspiration: false,
			// Only when the levels would add up to more than the file says, whatever was rolled.
			maxHpOverride: hpMax < level * levelHp(1, conMod) ? Math.max(1, hpMax + hpBonus) : null,
			money,
			combat: { ...EMPTY_COMBAT },
		}),
		features,
		hpRolls: readHpRolls(hpMax, classes, dice, conMod),
		companions: [],
		transforms: [],
		notes: [],
		settings: Object.keys(featureOverrides).length ? { featureOverrides } : {},
	};
}

/**
 * Each character's own part of the file, so importing one again doesn't bring the others.
 *
 * @param fileText - The file's text.
 * @param tags - The `<character>` tags read from it.
 * @returns One text per character, readable by {@link readFightClub}. The whole file for each when it can't be split.
 */
function splitFile(fileText: string, tags: Tag[]): string[] {
	const count = tags.length;
	/**
	 * Blanks out parts of a text without moving the rest.
	 *
	 * @param from - The text.
	 * @param part - Matches what to blank out.
	 * @returns A text of the same length.
	 */
	const blank = (from: string, part: RegExp) => from.replace(part, (m) => " ".repeat(m.length));
	// Comments and CDATA can hold text that looks like a tag. Places are looked up in a copy without them.
	const tagsOnly = blank(fileText, /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g);
	/**
	 * The parts of the file where a pattern is found.
	 *
	 * @param within - A copy of the file with some parts blanked out.
	 * @param pattern - What to find.
	 * @returns The file's own text at each place.
	 */
	const cut = (within: string, pattern: RegExp) => [...within.matchAll(pattern)].map((m) => fileText.slice(m.index, m.index + m[0].length));
	const whole = /<character(?:\s[^>]*)?>[\s\S]*?<\/character\s*>/g;
	const parts = count > 1 ? cut(tagsOnly, whole) : [];
	if (parts.length !== count) return Array.from({ length: count }, () => fileText);
	const images = cut(blank(tagsOnly, whole), /<imageData(?:\s[^>]*)?>[\s\S]*?<\/imageData\s*>/g).map((xml) => ({ xml, uid: imageId(parser.parse(xml) as Tag) }));
	return parts.map((part, i) => {
		const uid = imageId(tags[i]);
		return `<pc version="5">${part}${images.find((image) => uid && image.uid === uid)?.xml ?? ""}</pc>`;
	});
}

/**
 * Reads a Fight Club 5e character export.
 *
 * @param fileText - The file's text.
 * @returns Its characters, in file order, with content ids still names (see `matchNames` in match.ts), and what's wrong with any that can't be used.
 * @throws ImportError when it isn't a Fight Club character export, or no character in it can be used.
 */
export function readFightClub(fileText: string): ReadFile {
	const xml = fileText.replace(/^\uFEFF/, "").trim();
	// Real exports never have a DOCTYPE; one can define entities that blow up to fill the memory.
	if (!xml.startsWith("<") || /<!DOCTYPE/i.test(xml)) throw new ImportError("This file isn't a Fight Club 5e character export.");
	// The parser takes a file that stops halfway and gives what it had until then, so that's checked first.
	if (XMLValidator.validate(xml) !== true) throw new ImportError("This file couldn't be read. It may have been cut short: export the character again.");
	const file = parser.parse(xml) as Tag;
	if (file.compendium) throw new ImportError("This is a Fight Club compendium, not a character. In Fight Club, open the character and export it.");
	if (file.characters) throw new ImportError("This file was made for Game Master 5e, which leaves most of the character out. Export the character from Fight Club 5e instead.");
	const root = kids(file, "pc")[0];
	const tags = kids(root, "character");
	if (!root || !tags.length) throw new ImportError("This file isn't a Fight Club 5e character export.");
	const originals = splitFile(fileText, tags);
	const characters: ImportedCharacter[] = [];
	const problems: string[] = [];
	tags.forEach((tag, i) => {
		try {
			const portrait = readPortrait(root, tag);
			characters.push({ bundle: readCharacter(tag), original: originals[i], ...(portrait ? { portrait } : {}) });
		} catch (e) {
			// One broken character mustn't stop the others.
			if (!(e instanceof ImportError)) throw e;
			problems.push(e.message);
		}
	});
	if (!characters.length) throw new ImportError(problems.join(" "));
	return { characters, problems };
}
