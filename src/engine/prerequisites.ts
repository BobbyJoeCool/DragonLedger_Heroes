/**
 * Feat prerequisites ("Level 4+, Strength or Dexterity 13+"): reads the text
 * and says what a character is missing. Only wording the app is sure about
 * counts; anything else (a custom feat's own condition) never stops a pick.
 * Pure functions, no side effects.
 */

import type { AbilityScores } from "../types/character";
import { ABILITIES, ABILITY_FULL } from "./builder";

/** What a character has when they take a feat. */
export interface PrerequisiteContext {
	/** Character level, all classes together. */
	level: number;
	/** Ability scores before the feat. */
	scores: AbilityScores;
	/** Has the Spellcasting feature. */
	spellcasting: boolean;
	/** Has the Pact Magic feature (Warlock), which isn't Spellcasting. */
	pactMagic: boolean;
	/** Has a Fighting Style feature. */
	fightingStyle: boolean;
}

const ABILITY = Object.values(ABILITY_FULL).join("|");

/** One or more abilities and the score they need: "Strength or Dexterity 13+", "Charisma 13 or higher". */
const SCORE_CLAUSE = new RegExp(`(?:${ABILITY})(?:(?:\\s*,\\s*(?:(?:or|and)\\s+)?|\\s+(?:or|and)\\s+)(?:${ABILITY}))*\\s+\\d+(?:\\+|\\s+or\\s+higher)?`, "gi");

/**
 * What an ability score requirement lacks.
 *
 * @param clause - "Strength or Dexterity 13+".
 * @param scores - The character's scores.
 * @returns "Strength or Dexterity 13", or null when it's met.
 */
function missingScore(clause: string, scores: AbilityScores): string | null {
	const needed = parseInt(clause.match(/\d+/)![0], 10);
	const abilities = ABILITIES.filter((a) => clause.toLowerCase().includes(ABILITY_FULL[a].toLowerCase()));
	const all = /\band\b/i.test(clause);
	const met = all ? abilities.every((a) => scores[a] >= needed) : abilities.some((a) => scores[a] >= needed);
	return met ? null : `${abilities.map((a) => ABILITY_FULL[a]).join(all ? " and " : " or ")} ${needed}`;
}

/**
 * What one part of a prerequisite lacks, when it isn't an ability score.
 *
 * @param part - "Level 4+", "Spellcasting Feature", …
 * @param ctx - What the character has.
 * @returns What's missing, or null when it's met or can't be read.
 */
function missingPart(part: string, ctx: PrerequisiteContext): string | null {
	const level = part.match(/^(?:level (\d+)(?:\+| or higher)?|(\d+)(?:st|nd|rd|th) level)$/i);
	if (level) {
		const needed = parseInt(level[1] ?? level[2], 10);
		return ctx.level >= needed ? null : `level ${needed}`;
	}
	// The 2014 "ability to cast at least one spell" isn't read: a species or a feat can give a spell too, so no class feature settles it.
	if (/^(?:the )?spellcasting or pact magic(?: feature)?$/i.test(part)) {
		return ctx.spellcasting || ctx.pactMagic ? null : "the Spellcasting or Pact Magic feature";
	}
	if (/^(?:the )?spellcasting(?: feature)?$/i.test(part)) return ctx.spellcasting ? null : "the Spellcasting feature";
	if (/^(?:the |a )?fighting style(?: feature)?$/i.test(part)) return ctx.fightingStyle ? null : "a Fighting Style feature";
	return null;
}

/**
 * Why a character can't take a feat yet.
 *
 * @param prerequisite - The feat's prerequisite text, or null.
 * @param ctx - What the character has.
 * @returns "Needs level 4, Strength or Dexterity 13", or null when nothing the app can read is missing.
 */
export function unmetPrerequisite(prerequisite: string | null | undefined, ctx: PrerequisiteContext): string | null {
	const clauses: string[] = [];
	// Score requirements can have commas inside ("Strength, Dexterity, or Constitution 13+"), so
	// each is swapped for a mark ("§0") before the text is split at its commas.
	const marked = (prerequisite ?? "").replace(SCORE_CLAUSE, (clause) => `§${clauses.push(clause) - 1}`);
	// "Strength 13+, or Dexterity 13+" is a list of ways in, and where the list starts can't be told, so none of it stops a pick.
	if (/[,;]\s*or\b/i.test(marked)) return null;
	const missing = marked
		.split(/[,;]/)
		.map((part) => part.trim().replace(/\.$/, ""))
		.map((part) => {
			// Only a part that is the whole requirement counts: "§0 or Dwarf" has a way in the app can't check.
			const score = part.match(/^§(\d+)$/);
			return score ? missingScore(clauses[Number(score[1])], ctx.scores) : missingPart(part, ctx);
		})
		.filter((m): m is string => !!m);
	return missing.length ? `Needs ${missing.join(", ")}` : null;
}
