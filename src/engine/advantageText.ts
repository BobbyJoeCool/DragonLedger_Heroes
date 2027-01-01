/**
 * Reads what rules text says about Advantage, Disadvantage, attacks against
 * the character and saving throws that fail by themselves. Features, items,
 * spells and conditions all use the same sentences for it, so custom ones get
 * the same rolls by using one of these (capitals don't matter, and
 * "Disadvantage" works wherever "Advantage" does):
 *
 * - "You have Advantage on attack rolls." Also: ability checks, saving throws,
 *   Death Saving Throws, Initiative rolls, D20 Tests, "Strength checks",
 *   "Dexterity (Stealth) checks" and "Intelligence, Wisdom, and Charisma
 *   saving throws", alone or in a list.
 * - "Your attack rolls have Advantage."
 * - "Attack rolls against you have Disadvantage." or "Any creature has
 *   Disadvantage on attack rolls against you."
 * - "You automatically fail Strength and Dexterity saving throws."
 *
 * Words after the roll say when it's for: "You have Advantage on saving throws
 * against spells". The sheet can't tell what a roll is against, so those
 * become situations the player can add after rolling. "Unless you have the
 * Incapacitated condition" is one it does know.
 *
 * Pure functions, no side effects.
 */

import type { AbilityKey, AdvantageEffect, AdvantageRoll, AttacksAgainstEffect, MechanicalEffect } from "../types/mechanicalEffects";
import { ABILITY_WORDS } from "./abilities";
import { SKILL_NAMES } from "./skills";

const STATE = "(advantage|disadvantage)";
const ABILITY = "(?:strength|dexterity|constitution|intelligence|wisdom|charisma)";

/** What can come before "you have": "your instincts are so honed that", "thanks to your athleticism,". */
const LEAD_IN = /^(?:your [a-z ]+ that|thanks to [a-z ]+,) (?=you have\b)/;
/** Someone who stands for the character: "the robe gives you", "you and all creatures friendly to you in the emanation have", "each subject has". */
const OTHER_SUBJECT = new RegExp(`^(?:the \\w+ gives you|you and [a-z ]+ have|each subject has) (?=${STATE} on )`);
const ON_ROLLS = new RegExp(`^you (?:also )?have ${STATE} on (.+)$`);
const OWN_ATTACKS = new RegExp(`^your attack rolls have ${STATE}$`);
/** "If you're Invisible when you roll Initiative, you have Advantage on the roll." */
const ON_INITIATIVE = new RegExp(`^if you're \\w+ when you roll initiative, you have ${STATE} on the roll$`);
const FAILS = new RegExp(`^you automatically fail (${ABILITY}(?:(?:,? and |, )${ABILITY})*) saving throws$`);

/** One roll at the start of a list, and the abilities and skill it's with. */
const ONE_ROLL = new RegExp(
	`^(?:any |all |every |your |its )?(?:(d20 tests?)|(initiative(?: rolls?)?)|(death saving throws?)|(attack rolls?)|(?:(${ABILITY}(?:(?:,? and |,? or |, )${ABILITY})*) )?(?:\\(([a-z ]+)\\) )?(?:ability )?(checks?|saving throws?))(?=$|[ ,])`,
);
/** Between two rolls of a list. */
const NEXT_ROLL = /^(?:,? and on |,? and |,? or |, )/;
/** "unless you have the Incapacitated condition", which the sheet can check. */
const UNLESS_INCAPACITATED = /^,? ?unless you have the incapacitated condition$/;
/** Who makes the roll, which goes without saying. */
const WHO_ROLLS = /^(?:that )?you (?:are forced to )?make |^made (?=to|by|with|against)/;
/** Words that make the roll a single one, or one that an earlier sentence was about. */
const NOT_LASTING = /^(?:until|before|during|after|for)\b|\bnext\b|\bthat ability$|^against (?:it|them|that \w+|those \w+|the (?:target|creature))$/;
/** A part that says when the rest of a sentence is true. */
const CONDITION = /\b(?:if|when|whenever|while|until|unless|only|except|instead)\b/;

/** "Attack rolls against you have Advantage", "An attack roll against you has Advantage if the attacker is within 5 feet of you". */
const AGAINST_YOU = new RegExp(`^(?:an? |any )?attack rolls? against you (?:have|has) ${STATE}(?: (if .+))?$`);
/** "Spell attack rolls have Disadvantage against you." */
const KIND_AGAINST_YOU = new RegExp(`^((?:spell|opportunity|melee|ranged) attack(?: roll)?s) have ${STATE} against you$`);
/** "Any creature has Disadvantage on attack rolls against you." */
const OTHERS_AGAINST_YOU = new RegExp(`^(.+?) (?:have|has|to have) ${STATE} on attack rolls against you$`);
/** What a cloak does, after what it looks like: "… an illusion, causing any creature to have Disadvantage on attack rolls against you". */
const CAUSING = /^.+, causing (?=.+ to have )/;
/** Every attacker, so nothing has to be said about who. */
const ANYONE = /^(?:any|all|other|an?)?(?: other)? ?(?:creatures?|attackers?)$/;
/** An attacker only an earlier sentence names. */
const POINTS_BACK = /^(?:they|it|he|she|that|this)\b/;

/** The advantage a sentence's words name. */
type State = AdvantageEffect["state"];

/** One roll of a list, as the sheet tells them apart. */
type Roll = Pick<AdvantageEffect, "roll" | "ability" | "skillKey">;

/**
 * Turns one matched roll into the rolls the sheet knows.
 *
 * @param m - The match of {@link ONE_ROLL}.
 * @returns A roll per ability, or null for a skill that isn't one of the rules' own.
 */
function rollsOf(m: RegExpExecArray): Roll[] | null {
	const simple: [string | undefined, AdvantageRoll][] = [[m[1], "d20"], [m[2], "initiative"], [m[3], "deathSave"], [m[4], "attack"]];
	const found = simple.find(([words]) => words);
	if (found) return [{ roll: found[1] }];
	const roll = m[7].startsWith("check") ? "check" : "save";
	if (m[6]) {
		const skillKey = Object.keys(SKILL_NAMES).find((k) => SKILL_NAMES[k].toLowerCase() === m[6]);
		// The skill says enough: a house rule can use it with another ability.
		return skillKey && roll === "check" ? [{ roll, skillKey }] : null;
	}
	return m[5] ? abilitiesOf(m[5]).map((ability) => ({ roll, ability })) : [{ roll }];
}

/**
 * The abilities in "strength, dexterity, and constitution".
 *
 * @param words - The words.
 * @returns The abilities, in order.
 */
function abilitiesOf(words: string): AbilityKey[] {
	return words.split(/,? (?:and|or) |, /).map((w) => ABILITY_WORDS[w]);
}

/**
 * Reads the rolls after "you have Advantage on".
 *
 * @param words - The words after "on".
 * @param state - Advantage or Disadvantage.
 * @returns An effect per roll, or null when it says something the sheet can't tell.
 */
function readRolls(words: string, state: State): AdvantageEffect[] | null {
	const out: AdvantageEffect[] = [];
	/** The rolls since the last words about when, which are about all of them: "ability checks and attack rolls while…". */
	let waiting: Roll[] = [];
	/**
	 * Adds the waiting rolls.
	 *
	 * @param more - When they're for.
	 */
	const add = (more: Pick<AdvantageEffect, "when" | "unlessIncapacitated"> = {}) => {
		for (const roll of waiting) out.push({ type: "Advantage", id: `text-${state}`, state, ...roll, ...more });
		waiting = [];
	};
	let rest = words;
	for (;;) {
		const m = ONE_ROLL.exec(rest);
		const rolls = m && rollsOf(m);
		if (!m || !rolls) return null;
		waiting.push(...rolls);
		rest = rest.slice(m[0].length);
		const join = NEXT_ROLL.exec(rest)?.[0];
		if (join && ONE_ROLL.test(rest.slice(join.length))) {
			rest = rest.slice(join.length);
			continue;
		}
		if (!rest) break;
		if (UNLESS_INCAPACITATED.test(rest)) {
			add({ unlessIncapacitated: true });
			return out;
		}
		// "… and regains the maximum number of Hit Points": something else the same creature does.
		if (/^,? ?(?:and|but|or)\b|^,/.test(rest)) {
			if (CONDITION.test(rest)) return null;
			break;
		}
		// "against demons and on saving throws against their spells" is two rolls with a situation each.
		const [situation, ...more] = rest.trim().replace(/,? and (?:they|it) .+$/, "").split(/,? and on /);
		const when = situation.replace(WHO_ROLLS, "");
		if (NOT_LASTING.test(when)) return null;
		add({ when });
		if (!more.length) return out;
		rest = more.join(" and on ");
	}
	add();
	return out;
}

/**
 * Reads a statement about attack rolls against the character.
 *
 * @param s - The statement, in lower case, with the character as "you".
 * @returns The effect, or null when it's about something else.
 */
function readAgainst(s: string): AttacksAgainstEffect | null {
	/**
	 * Makes the effect.
	 *
	 * @param state - Advantage or Disadvantage.
	 * @param when - Which attacks, when it isn't all of them.
	 * @returns The effect.
	 */
	const against = (state: string, when?: string): AttacksAgainstEffect => ({ type: "AttacksAgainst", id: `text-against-${state}`, state: state as State, ...(when ? { when } : {}) });
	let m = AGAINST_YOU.exec(s);
	if (m) return against(m[1], m[2]);
	m = KIND_AGAINST_YOU.exec(s);
	if (m) return against(m[2], `on ${m[1]}`);
	m = OTHERS_AGAINST_YOU.exec(s);
	if (!m || POINTS_BACK.test(m[1]) || CONDITION.test(m[1])) return null;
	return against(m[2], ANYONE.test(m[1]) ? undefined : `for ${m[1]}`);
}

/**
 * Reads one statement about Advantage, attacks against the character or saves that fail.
 *
 * @param statement - The statement, in lower case (engine/featureText sentencesOf).
 * @returns The effects, or null when it isn't one the sheet can use.
 */
export function readAdvantage(statement: string): MechanicalEffect[] | null {
	const s = statement.replace(CAUSING, "").replace(LEAD_IN, "").replace(OTHER_SUBJECT, "you have ");
	let m = ON_ROLLS.exec(s);
	if (m) return readRolls(m[2], m[1] as State);
	m = OWN_ATTACKS.exec(s);
	if (m) return readRolls("attack rolls", m[1] as State);
	m = ON_INITIATIVE.exec(s);
	if (m) return readRolls("initiative", m[1] as State);
	m = FAILS.exec(s);
	if (m) return [{ type: "SaveFailure", id: "text-save-failure", abilities: abilitiesOf(m[1]) }];
	const against = readAgainst(s);
	return against && [against];
}

/**
 * What a roll is called after "Advantage on": "Stealth checks", "Dexterity saving throws".
 *
 * @param roll - The roll.
 * @param abilityNames - Ability names by key.
 * @returns The words.
 */
export function rollWords({ roll, ability, skillKey }: Roll, abilityNames: Record<string, string>): string {
	if (skillKey) return `${SKILL_NAMES[skillKey] ?? skillKey} checks`;
	if (roll === "check") return ability ? `${abilityNames[ability]} checks` : "ability checks";
	if (roll === "save") return ability ? `${abilityNames[ability]} saving throws` : "saving throws";
	return { attack: "attack rolls", initiative: "Initiative", deathSave: "Death Saving Throws", d20: "D20 Tests" }[roll];
}
