/**
 * Reads what a spell does to the numbers of the character it's active on, from
 * its rules text, the same way engine/featureText and engine/itemEffects do
 * for features and items. A custom spell gets the same numbers by using these
 * sentences ("N" is a number; capitals don't matter). "The target" can also be
 * "the creature", "the willing creature you touch", "each target" and so on;
 * for a spell with a range of Self the sentences say "you" instead:
 *
 * - "The target gains a +N bonus to AC and saving throws." Everything an
 *   item's bonus can name works, and "takes a −N penalty to" does the opposite.
 * - "The target has an Armor Class of N if its AC is lower than that."
 * - "The target's base AC becomes N plus its Dexterity modifier." (without armor)
 * - "Each target's Hit Point maximum and current Hit Points increase by N."
 * - "The target's Speed is doubled" (or halved), "increases by N feet", "The
 *   target gains a Fly Speed of N feet", "a Swim Speed equal to its Speed".
 * - "The target has Resistance to one damage type of your choice: Acid, … or
 *   Fire." The player picks one when the spell starts.
 * - "Whenever a target makes an attack roll or a saving throw before the spell
 *   ends, the target adds 1d4 to the attack roll or save." ("must subtract 1d4 from")
 * - "The creature adds 1d4 to any ability check using the chosen skill."
 * - "Your attacks with weapons deal an extra 1d4 Radiant damage on a hit."
 * - "That weapon becomes a magic weapon with a +N bonus to attack rolls and
 *   damage rolls." The player picks the weapon.
 * - "The target has Advantage on ability checks using the chosen ability." The player picks the ability.
 * - Every other sentence that works for a feature: senses, resistances,
 *   immunities, Advantage and Disadvantage, also of others "on attack rolls against the target".
 *
 * "Until the spell ends", "for the duration" and the like can go before or
 * after. Conditions and anything that asks for an action stay text.
 *
 * Spells of the same name don't add up: each thing they change counts once,
 * from the one cast at the highest level. Two castings with another choice (Guidance's
 * skill) count once as well, the latest of two that are as strong. Pure functions, no side effects.
 */

import { ABILITY_KEYS, type ActiveSpell, type CharacterClass, type FeatureOverride } from "../types/character";
import type { ContentSpell } from "../types/content";
import type { AbilityKey, AdvantageEffect, FlatBonusEffect, MechanicalEffect } from "../types/mechanicalEffects";
import { SPELL_KEY, activeSpellName } from "./activeSpells";
import { ABILITY_WORDS } from "./abilities";
import { OFFERS_OPTIONS, effectKind, sentencesOf, type SourcedEffect, type TextContext } from "./featureText";
import { DAMAGE_TYPES } from "./hp";
import { bonusesTo, readStatement } from "./itemEffects";
import { ABILITY_NAMES } from "./sheetStats";
import { SKILL_NAMES } from "./skills";

/** One effect of an active spell. */
export interface SpellEffect extends SourcedEffect {
	/** It would count now: no stronger casting of the same spell already gives it. Switches are separate, in `off`. */
	counts: boolean;
}

/** What has to be picked when a spell starts on a character. */
export interface SpellChoice {
	/** Asked above the options. */
	title: string;
	/** What can be picked; empty when the spell needs something the character doesn't have. */
	options: { value: string; label: string }[];
	/** Said instead of the options when there are none. */
	none?: string;
}

/** Time that every sentence of a spell has, so it says nothing extra. */
const LASTING_FIRST = /^(?:until (?:the spell ends|the (?:start|end) of your next turn)|for the duration|while the target is within \d+ feet of you|while in the aura), /;
const LASTING_LAST = /(?:,? (?:until the spell ends|for the duration|before the spell ends))$/;
/** "The target", "one willing creature you touch", "an affected target", "a creature of your choice within range". */
const TARGET = "(?:the|each|one|an?)(?: affected)?(?: willing)? (?:target|creature)(?: you touch)?";
/** Where a sentence starts a new statement about the same creature. */
const NEXT_STATEMENT = new RegExp(`(?:;|,)(?: and)? (?=(?:it|its|you|your|other creatures|attack rolls against|${TARGET})\\b)| and (?=(?:it|the target) (?:has|gains|takes)\\b)`);
/** Attack rolls against the character, who is the target, or the caster of a spell on themselves. */
const AGAINST = /^(.*\battack rolls? against )(it|them|you|the (?:target|creature))\b(.*)$/;
/** A statement about the target by name; "it" is only the target after one of these ("it" can also be a wall or an eye). */
const NAMES_TARGET = new RegExp(`^${TARGET}\\b`);
/** A statement about the target, or about attack rolls against it. */
const STRUCK = new RegExp(`^(?:its?|${TARGET})\\b|\\battack rolls? against (?:it|the (?:target|creature))\\b`);
/** Only true some of the time, so the sheet can't count what follows (Wind Walk's cloud form). */
const SOMETIMES = /^(?:if|when|whenever|while|once|during|on|as|at)\b/;
/** Shield of Faith: the bonus comes after what the spell looks like. */
const GRANTING = /, granting (?:it|the target|you) (.+)$/;

const HIT_POINTS = /^your hit point maximum and current hit points increase by (\d+)$/;
const AC_AT_LEAST = /^you have an armor class of (\d+) if your (?:ac|armor class) is lower than that$/;
const BASE_AC = /^your base (?:ac|armor class) becomes (\d+) plus your (\w+) modifier$/;
const BONUS = /^you (?:gain|have) a \+(\d+) bonus to (.+)$/;
const PENALTY = /^you take a -(\d+) penalty to (.+)$/;
const SPEED_FACTOR = /^your speed is (doubled|halved)$/;
const CHOSEN_RESISTANCE = /^you have resistance to one damage type of your choice\b/;
const D20_DICE =
	/^whenever (?:you|(?:a|the) (?:target|creature)(?: that fails this save)?) makes? an attack roll or a saving throw(?: before the spell ends)?, (?:you|the (?:target|creature)) (adds?|must subtract) (\d*d\d+) (?:to|from) the attack roll or save$/;
const SKILL_DICE = /^you add (\d*d\d+) to any ability check using the chosen skill$/;
const CHOSEN_CHECKS = /^you have (advantage|disadvantage) on ability checks (?:using|made with) the chosen ability$/;
const WEAPON_DICE = /^your attacks with weapons deal an extra (\d*d\d+) (\w+) damage on a hit$/;
const CHOSEN_WEAPON = /^that weapon becomes a magic weapon with a \+(\d+) bonus to attack rolls and damage rolls$/;

/** "Each target's Hit Points increase by 5 for each spell slot level above 2." */
const HP_PER_SLOT = /hit points increase by (\d+) for each spell slot level above (\d+)/i;
/** "The bonus increases to +2 with a level 3–5 spell slot." */
const BONUS_AT_SLOT = /bonus increases to \+(\d+) with a level (\d+)(?:\s*[–-]\s*\d+|\+)? spell slot/gi;

/** A choice from a list in the text: "choose Strength, Dexterity, … or Charisma", "of your choice: Acid, Cold, …". */
const LISTED = /\b(?:choose|of your choice:|choose a damage type:) ((?:\w+, )+(?:(?:or|and) )?\w+)/;

/**
 * The key an active spell's switches are kept under in the character's settings.
 * Every casting has its own: two casters' Magic Weapons are two sources.
 *
 * @param entryId - The active spell's entry id.
 * @returns The key.
 */
export function spellSourceKey(entryId: string): string {
	return `${SPELL_KEY}${entryId}`;
}

/**
 * The active spell a source key is about.
 *
 * @param key - The key, from {@link spellSourceKey}.
 * @returns The entry's id, or null when the key isn't a spell's.
 */
export function spellOfSource(key: string): string | null {
	return key.startsWith(SPELL_KEY) ? key.slice(SPELL_KEY.length) : null;
}

/**
 * Whether a spell only affects the caster, so casting it is always on them.
 *
 * @param spell - The spell.
 * @returns True for a range of Self, also with an area ("Self (30-foot radius)").
 */
export function isSelfSpell(spell: Pick<ContentSpell, "range">): boolean {
	return /^self\b/i.test(spell.range ?? "");
}

/**
 * What a spell does with a higher slot, in the rules' words.
 *
 * @param spell - The spell.
 * @returns The text, or "" when it has none.
 */
export function higherLevelText(spell: Pick<ContentSpell, "extraData">): string {
	try {
		return (JSON.parse(spell.extraData ?? "{}") as { higherLevel?: string | null } | null)?.higherLevel ?? "";
	} catch {
		return "";
	}
}

/**
 * Turns a statement about the target into one about "you", so features, items and spells can share their patterns.
 *
 * @param statement - The statement, in lower case ("it gains a +2 bonus to armor class").
 * @param self - The spell's range is Self, so "you" is already the character.
 * @returns The statement about "you", or null when it's about someone else.
 */
function aboutYou(statement: string, self: boolean): string | null {
	// In a spell on the caster, "the target" and "it" are who they strike with it (Shining Smite).
	if (self && STRUCK.test(statement)) return null;
	const against = AGAINST.exec(statement);
	// "Other creatures have Disadvantage on attack rolls against it." In a spell on someone else, "you" is its caster.
	if (against && !/^(?:it|its|you|your)\b/.test(statement) && !NAMES_TARGET.test(statement)) return against[2] === "you" && !self ? null : `${against[1]}you${against[3]}`;
	const caster = /^you(?:r)?\b/.test(statement);
	if (caster && !self) return null;
	// "The target has Disadvantage on attack rolls against you": said before "the target" becomes "you".
	const named = self ? statement : statement.replace(/\bagainst you\b/g, "against the caster");
	const s = caster
		? // Auras: "you and your allies have", "you and each creature you choose have".
			statement.replace(/^you and (?:your allies|each creature you choose) /, "you ")
		: named
				.replace(new RegExp(`^(?:${TARGET}|it)'s `), "your ")
				.replace(/^its /, "your ")
				.replace(new RegExp(`^(?:${TARGET}|it) `), "you ")
				// Holy Aura: the caster is one of them.
				.replace(/^creatures of your choice have /, "you have ");
	if (!/^your? /.test(s)) return null;
	return s
		.replace(/^you also /, "you ")
		.replace(/^you has /, "you have ")
		.replace(/^you (gain|take|add)s /, "you $1 ")
		.replace(/\bits\b/g, "your")
		.replace(/ and can hover$/, "")
		.replace(/ and leave no tracks$/, "")
		.replace(/, including against .+$/, "")
		// "Immunity to Psychic damage and the Charmed condition"
		.replace(/ damage and the \w+ condition$/, " damage");
}

/**
 * Reads one statement about the character.
 *
 * @param s - The statement, from {@link aboutYou}.
 * @param spell - The spell's name.
 * @param cast - What was picked for it.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, or null when it isn't one the sheet can count.
 */
export function readSpellStatement(s: string, spell: string, cast: Pick<ActiveSpell, "choice">, ctx: TextContext): MechanicalEffect[] | null {
	let m = HIT_POINTS.exec(s);
	if (m) return [{ type: "FlatBonus", id: "text-hp", target: "maxHp", amount: Number(m[1]) }];
	m = AC_AT_LEAST.exec(s);
	if (m) return [{ type: "AC", id: "text-ac", mode: "minimum", amount: Number(m[1]) }];
	m = BASE_AC.exec(s);
	if (m) {
		const ability = ABILITY_WORDS[m[2]];
		return ability ? [{ type: "AC", id: "text-ac", mode: "formula", formula: spell, amount: Number(m[1]), abilities: [ability], requiresUnarmored: true }] : null;
	}
	m = BONUS.exec(s);
	if (m) return bonusesTo(m[2], Number(m[1]));
	m = PENALTY.exec(s);
	if (m) return bonusesTo(m[2], -Number(m[1]));
	m = SPEED_FACTOR.exec(s);
	if (m) return [{ type: "SpeedModifier", id: "text-speed", mode: "walk", amount: m[1] === "doubled" ? 2 : 0.5, operation: "multiply" }];
	if (CHOSEN_RESISTANCE.test(s)) return cast.choice ? [{ type: "DamageResistance", id: "text-damage", damageTypes: [cast.choice.value], level: "resistance" }] : [];
	m = SKILL_DICE.exec(s);
	if (m) return cast.choice ? [{ type: "DiceBonus", id: "text-dice", target: "check", dice: m[1], skillKey: cast.choice.value }] : [];
	m = CHOSEN_CHECKS.exec(s);
	if (m) return cast.choice ? [{ type: "Advantage", id: `text-${m[1]}`, state: m[1] as "advantage" | "disadvantage", roll: "check", ability: cast.choice.value as AbilityKey }] : [];
	m = WEAPON_DICE.exec(s);
	if (m) return [{ type: "DiceBonus", id: "text-dice", target: "weaponDamage", dice: m[1], damageType: m[2] }];
	return readStatement(s, spell, ctx);
}

/**
 * Makes an effect as strong as a higher slot does.
 *
 * @param effect - The effect at the spell's own level.
 * @param higher - What the spell says about higher slots.
 * @param castLevel - The level it was cast at.
 * @returns The effect for that level.
 */
function atLevel(effect: MechanicalEffect, higher: string, castLevel: number): MechanicalEffect {
	if (effect.type !== "FlatBonus") return effect;
	if (effect.target === "maxHp") {
		const m = HP_PER_SLOT.exec(higher);
		return m ? { ...effect, amount: effect.amount + Number(m[1]) * Math.max(0, castLevel - Number(m[2])) } : effect;
	}
	let amount = effect.amount;
	for (const [, bonus, from] of higher.matchAll(BONUS_AT_SLOT)) if (castLevel >= Number(from)) amount = Math.max(amount, Number(bonus));
	return amount === effect.amount ? effect : { ...effect, amount };
}

/**
 * Reads everything a spell does to the numbers of the character it's active on.
 *
 * @param spell - The spell, with its text.
 * @param cast - The level it was cast at (its own when left out) and what was picked for it.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, in the order of the text.
 */
export function readSpellText(spell: ContentSpell, cast: Pick<ActiveSpell, "castLevel" | "choice">, ctx: TextContext): MechanicalEffect[] {
	const text = spell.description;
	if (!text || OFFERS_OPTIONS.test(text)) return [];
	const self = isSelfSpell(spell);
	const found: MechanicalEffect[] = [];
	for (const sentence of sentencesOf(text)) {
		const s = sentence.replace(LASTING_FIRST, "").replace(LASTING_LAST, "");
		const d20 = D20_DICE.exec(sentence);
		if (d20) {
			const subtract = d20[1] === "must subtract" ? { subtract: true } : {};
			found.push(...(["attack", "save"] as const).map((target): MechanicalEffect => ({ type: "DiceBonus", id: `text-dice-${target}`, target, dice: d20[2], ...subtract })));
			continue;
		}
		const weapon = CHOSEN_WEAPON.exec(s);
		if (weapon) {
			const weaponId = cast.choice?.value;
			if (weaponId) found.push(...(["attackRoll", "damageRoll"] as const).map((target): FlatBonusEffect => ({ type: "FlatBonus", id: `text-${target}`, target, amount: Number(weapon[1]), weaponId })));
			continue;
		}
		if (SOMETIMES.test(s)) continue;
		const granted = GRANTING.exec(s)?.[1];
		// "While the target is within 60 feet of you, it gains…"
		let named = /\btarget\b/.test(LASTING_FIRST.exec(sentence)?.[0] ?? "");
		for (const part of granted ? [`the target has ${granted}`] : s.split(NEXT_STATEMENT)) {
			named ||= NAMES_TARGET.test(part);
			if (/^its?\b/.test(part) && !named) continue;
			const statement = aboutYou(part, self);
			found.push(...((statement && readSpellStatement(statement, spell.name, cast, ctx)) || []));
		}
	}
	const higher = higherLevelText(spell);
	// Enlarge/Reduce gives Advantage one way and Disadvantage the other, and the sheet doesn't know which was picked.
	const both = new Set(found.flatMap((e) => (e.type === "Advantage" && found.some((x) => x.type === "Advantage" && x.state !== e.state && x.roll === e.roll && x.ability === e.ability && x.skillKey === e.skillKey && x.when === e.when) ? [e] : [])));
	return found.filter((e) => !both.has(e as AdvantageEffect)).map((effect) => atLevel(effect, higher, cast.castLevel ?? spell.level));
}

/**
 * What the player has to pick when a spell starts on a character.
 *
 * @param spell - The spell.
 * @param weapons - The weapons the character has, by inventory entry id.
 * @returns The choice, or null when there's nothing to pick.
 */
export function spellChoice(spell: Pick<ContentSpell, "description">, weapons: { id: string; name: string }[]): SpellChoice | null {
	const text = spell.description;
	if (!text || OFFERS_OPTIONS.test(text)) return null;
	for (const s of sentencesOf(text)) {
		if (/^you touch a nonmagical weapon\b/.test(s)) return { title: "Weapon", options: weapons.map((w) => ({ value: w.id, label: w.name })), none: "This character has no nonmagical weapon for this spell." };
		// Contagion also asks for an ability, for saves that only matter while poisoned.
		if (/\bchoose one ability\b/.test(s) && /ability checks (?:using|made with) the chosen ability/i.test(text)) return { title: "Ability", options: ABILITY_KEYS.map((value) => ({ value, label: ABILITY_NAMES[value] })) };
		if (/\bchoose a skill\b/.test(s)) return { title: "Skill", options: Object.entries(SKILL_NAMES).map(([value, label]) => ({ value, label })) };
		const listed = LISTED.exec(s)?.[1].split(/,? (?:or|and) |, /);
		if (listed?.every((w) => (DAMAGE_TYPES as readonly string[]).includes(w))) return { title: "Damage type", options: listed.map((w) => ({ value: w, label: w[0].toUpperCase() + w.slice(1) })) };
		if (listed?.every((w) => ABILITY_WORDS[w])) return { title: "Ability", options: listed.map((w) => ({ value: ABILITY_WORDS[w], label: ABILITY_NAMES[ABILITY_WORDS[w] as AbilityKey] })) };
	}
	return null;
}

/** No levels: spells don't grow with the character they're on. */
const NO_LEVELS: TextContext = { level: 0, classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map() };

/**
 * The slot levels that make a difference for the character a spell is on, so
 * the level is only asked for when it matters (Aid, Magic Weapon).
 *
 * @param spell - The spell.
 * @returns Each level where it gets stronger, its own first; one level when none do.
 */
export function castLevelsThatMatter(spell: ContentSpell): number[] {
	/**
	 * The spell's effects at a level, to compare. A weapon stands in for the one still to pick.
	 *
	 * @param castLevel - The level.
	 * @returns The effects as text.
	 */
	const at = (castLevel: number) => JSON.stringify(readSpellText(spell, { castLevel, choice: { value: "any", label: "" } }, NO_LEVELS));
	const levels = [spell.level];
	for (let l = spell.level + 1; l <= 9; l++) if (at(l) !== at(l - 1)) levels.push(l);
	return levels;
}

/**
 * Whether an effect is for what was picked when the spell started (Guidance's skill, Enhance Ability's ability, a damage type).
 *
 * @param effect - The effect.
 * @param choice - What was picked, if anything.
 * @returns True when it is. A picked weapon isn't included: each weapon is its own target.
 */
function isChosen(effect: MechanicalEffect, choice: string | undefined): boolean {
	if (choice === undefined) return false;
	if (effect.type === "DamageResistance") return effect.damageTypes.length === 1 && effect.damageTypes[0] === choice;
	if (effect.type === "DiceBonus") return effect.skillKey === choice;
	return effect.type === "Advantage" && effect.ability === choice;
}

/**
 * Every effect of the spells active on a character, whether it counts now or not.
 *
 * @param active - The active spells.
 * @param spells - Spell rows by content id.
 * @param classes - The character's classes.
 * @param overrides - The player's switches (see {@link spellSourceKey}).
 * @returns The effects, the spells in order.
 */
export function spellEffectList(
	active: readonly ActiveSpell[],
	spells: Record<string, ContentSpell>,
	classes: readonly Pick<CharacterClass, "level">[],
	overrides?: Record<string, FeatureOverride>,
): SpellEffect[] {
	const ctx: TextContext = { ...NO_LEVELS, level: classes.reduce((sum, c) => sum + c.level, 0) };
	const read = active.flatMap((entry) => {
		const spell = spells[entry.spellId];
		if (!spell) return [];
		const level = entry.castLevel ?? spell.level;
		const source = { kind: "spell" as const, key: spellSourceKey(entry.id), name: activeSpellName(entry) };
		const o = overrides?.[source.key];
		return readSpellText(spell, entry, ctx).map((effect) => {
			const effectKey = effectKind(effect);
			return { effect, source, effectKey, spellId: entry.spellId, choice: entry.choice?.value, level, off: !!o?.switchedOff || !!o?.effectsOff?.includes(effectKey) };
		});
	});
	/** What already counts, by spell and what it changes. */
	const taken = new Set<string>();
	const counting = new Set<object>();
	/**
	 * Whether an effect is for what was picked for its spell.
	 *
	 * @param e - The effect, with its casting's choice.
	 * @returns True when it is.
	 */
	const chosen = (e: (typeof read)[number]) => isChosen(e.effect, e.choice);
	// Between two that are as strong, the rules take the latest. That only matters when something else was picked for it.
	for (const e of [...read.filter((x) => !chosen(x)), ...read.filter(chosen).reverse()].sort((a, b) => b.level - a.level)) {
		// Two casters can each make a different weapon magic.
		const weapon = e.effect.type === "FlatBonus" ? (e.effect.weaponId ?? "") : "";
		// Another skill, ability or damage type picked for the same spell is still the same spell.
		const id = `${e.spellId}|${chosen(e) ? `chosen:${e.effect.type}` : e.effectKey}|${weapon}`;
		if (!taken.has(id)) counting.add(e);
		// One that's switched off leaves its place to the next casting.
		if (!e.off) taken.add(id);
	}
	return read.map((e): SpellEffect => ({ effect: e.effect, source: e.source, effectKey: e.effectKey, counts: counting.has(e), off: e.off }));
}

/**
 * The effects of active spells that count now: the strongest of each spell, and not switched off.
 *
 * @param args - The active spells, spell rows, classes and switches, as {@link spellEffectList} takes them.
 * @returns The effects.
 */
export function countingSpellEffects(...args: Parameters<typeof spellEffectList>): SpellEffect[] {
	return spellEffectList(...args).filter((e) => e.counts && !e.off);
}
