/**
 * The Character Builder's draft: everything picked so far, saved as JSON on
 * the draft character (characters.draftState) so the builder can be closed and
 * resumed. Also the step list and pure helpers that read a draft (final ability
 * scores, the choices still to make, what's missing on Review). No side effects.
 */

import type { AbilityKey, AbilityScores, CharacterDetails } from "../../types/character";
import {
	ABILITIES,
	STANDARD_ARRAY,
	POINT_BUY_BUDGET,
	asiValid,
	bonusValid,
	pointBuyCost,
	withBonuses,
	type BonusSplit,
	type ChoiceSlot,
	type HpRolls,
	hpRollKey,
} from "../../engine/builder";
import { readSpellLists, type SpellLists } from "../../engine/spellLists";

/** The builder's steps, in order (2024 order: class, then background, then species). */
export const WIZARD_STEPS = ["Class", "Background", "Species", "Abilities", "Equipment", "Details", "Review"] as const;

/** A step's name. */
export type WizardStepName = (typeof WIZARD_STEPS)[number];

/** How ability scores are set. */
export type AbilityMethod = "standard" | "pointBuy" | "roll" | "manual";

/** One class the new character starts with. */
export interface BuilderClass {
	classId: string;
	/** Starting level in this class (1–20). */
	level: number;
	/** Subclass (class level 3 and up), or null. */
	subclassId: string | null;
}

/**
 * What was picked for one choice slot: the scores of an Ability Score
 * Improvement, a feat (in place of an ASI, Fighting Style, Epic Boon), or a
 * list (weapons mastered, cantrips, spells, skills).
 */
export interface ChoiceValue {
	/** +2 / +1 to scores (an ASI taken as scores). */
	scores?: Partial<Record<AbilityKey, number>>;
	/** A feat's content id. */
	featId?: string;
	/** Picked ids (weapon items, spells) or skill names. */
	ids?: string[];
	/** A subclass's content id (Level up's subclass choice). */
	subclassId?: string;
}

/** Everything the builder has picked so far. */
export interface WizardState {
	/** Draft format, for later changes. */
	version: 1;
	/** The step shown (0–6). */
	step: number;
	/** The furthest step reached; steps up to it can be reopened from the progress bar. */
	reached: number;
	/** Classes, first class first. */
	classes: BuilderClass[];
	backgroundId: string | null;
	raceId: string | null;
	abilityMethod: AbilityMethod;
	/** Scores for Point buy and Manual. */
	baseAbilityScores: AbilityScores;
	/** Standard array and Roll: which value (index into the array or the rolls) each ability has. */
	assigned: Partial<Record<AbilityKey, number>>;
	/** The six rolled totals (Roll 4d6), or empty. */
	rolled: number[];
	/** How the background bonus is split. */
	bonusSplit: BonusSplit;
	/** The background bonus by ability. */
	bonus: Partial<Record<AbilityKey, number>>;
	/** Starting equipment options picked for the first class: a letter per choice, joined by commas ("A", "B,A"), or null. */
	classEquipment: string | null;
	/** Starting equipment options picked for the background, written the same way, or null. */
	backgroundEquipment: string | null;
	/** Items picked where the equipment text fits several, by pick key (see EquipmentPick in engine/startingEquipment). */
	equipmentPicks: Record<string, string>;
	/** Level-based choices by slot key. */
	choices: Record<string, ChoiceValue>;
	/** The spell list picked for each class, by class id (see engine/spellLists); a class not in it uses its default. */
	spellLists: SpellLists;
	/** Class skill names picked. */
	skills: string[];
	/** Rolled hit dice by class level, or null for the fixed value. */
	hpRolls: HpRolls | null;
	name: string;
	/** Alignment, appearance, tagline and card color. */
	details: Pick<CharacterDetails, "alignment" | "appearance" | "tagline" | "cardColor">;
}

/** Every ability at 8 (Point buy's start). */
export const POINT_BUY_START: AbilityScores = { STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 };

/** Every ability at 10 (Manual's start). */
export const DEFAULT_SCORES: AbilityScores = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };

export { STANDARD_ARRAY };

/**
 * An empty draft.
 *
 * @returns The draft.
 */
export function initialWizardState(): WizardState {
	return {
		version: 1,
		step: 0,
		reached: 0,
		classes: [],
		backgroundId: null,
		raceId: null,
		abilityMethod: "standard",
		baseAbilityScores: { ...DEFAULT_SCORES },
		assigned: {},
		rolled: [],
		bonusSplit: "twoOne",
		bonus: {},
		classEquipment: null,
		backgroundEquipment: null,
		equipmentPicks: {},
		choices: {},
		spellLists: {},
		skills: [],
		hpRolls: null,
		name: "",
		details: {},
	};
}

/**
 * A saved draft's hit die rolls. Drafts saved before rolls were kept by class
 * level hold a plain list, one per character level from 2, which is read
 * against the draft's classes.
 *
 * @param parsed - The parsed draft.
 * @returns The rolls by class level, or null for the fixed value.
 */
function readHpRolls(parsed: Partial<WizardState>): HpRolls | null {
	const saved: unknown = parsed.hpRolls;
	if (!saved || typeof saved !== "object") return null;
	if (!Array.isArray(saved)) return saved as HpRolls;
	const out: HpRolls = {};
	const keys = (parsed.classes ?? []).flatMap((c) => Array.from({ length: c.level }, (_, i) => hpRollKey(c.classId, i + 1)));
	saved.forEach((roll: unknown, i) => {
		// The list starts at character level 2: level 1 takes the die's maximum.
		if (typeof roll === "number" && keys[i + 1]) out[keys[i + 1]] = roll;
	});
	return out;
}

/**
 * Reads a saved draft, filling anything missing from an empty one.
 *
 * @param raw - The saved JSON text, or null.
 * @returns The draft; an empty one when the text is missing or unreadable.
 */
export function parseDraft(raw: string | null | undefined): WizardState {
	const empty = initialWizardState();
	if (!raw) return empty;
	try {
		const parsed = JSON.parse(raw) as Partial<WizardState> | null;
		if (!parsed || typeof parsed !== "object") return empty;
		return { ...empty, ...parsed, version: 1, hpRolls: readHpRolls(parsed), spellLists: readSpellLists(parsed.spellLists) ?? {}, equipmentPicks: { ...(parsed.equipmentPicks ?? {}) }, details: { ...(parsed.details ?? {}) } };
	} catch {
		return empty;
	}
}

/**
 * The values the Standard array or Roll methods place.
 *
 * @param state - The draft.
 * @returns The six values (the array, or the rolls); empty when not rolled yet.
 */
export function poolOf(state: Pick<WizardState, "abilityMethod" | "rolled">): number[] {
	if (state.abilityMethod === "standard") return [...STANDARD_ARRAY];
	if (state.abilityMethod === "roll") return state.rolled;
	return [];
}

/**
 * The ability scores before the background bonus.
 *
 * @param state - The draft.
 * @returns The scores; an unplaced ability (array or roll) counts as 8.
 */
export function baseScores(state: WizardState): AbilityScores {
	if (state.abilityMethod === "pointBuy" || state.abilityMethod === "manual") return { ...state.baseAbilityScores };
	const pool = poolOf(state);
	const out = { ...POINT_BUY_START };
	for (const a of ABILITIES) {
		const i = state.assigned[a];
		if (i !== undefined && pool[i] !== undefined) out[a] = pool[i];
	}
	return out;
}

/**
 * The scores with the background bonus.
 *
 * @param state - The draft.
 * @returns The scores.
 */
export function scoresWithBackground(state: WizardState): AbilityScores {
	return withBonuses(baseScores(state), state.bonus);
}

/**
 * The scores with the background bonus and every Ability Score Improvement taken as scores.
 *
 * @param state - The draft.
 * @returns The final scores.
 */
export function finalScores(state: WizardState): AbilityScores {
	const asis = Object.values(state.choices)
		.map((c) => c.scores)
		.filter((s): s is Partial<Record<AbilityKey, number>> => !!s);
	return withBonuses(scoresWithBackground(state), ...asis);
}

/**
 * Whether the ability scores are set: every value placed (array, roll), within budget (point buy), and each score 1–30 (manual).
 *
 * @param state - The draft.
 * @returns True when the Abilities step's scores are complete.
 */
export function scoresComplete(state: WizardState): boolean {
	switch (state.abilityMethod) {
		case "standard":
		case "roll": {
			const pool = poolOf(state);
			if (pool.length !== 6) return false;
			const used = ABILITIES.map((a) => state.assigned[a]);
			return used.every((i) => i !== undefined && i >= 0 && i < 6) && new Set(used).size === 6;
		}
		case "pointBuy": {
			const cost = pointBuyCost(state.baseAbilityScores);
			return cost !== null && cost <= POINT_BUY_BUDGET;
		}
		case "manual":
			return ABILITIES.every((a) => state.baseAbilityScores[a] >= 1 && state.baseAbilityScores[a] <= 30);
	}
}

/**
 * Whether the Abilities step is done: scores set and the background bonus valid.
 *
 * @param state - The draft.
 * @param allowed - The background's bonus abilities.
 * @returns True when done.
 */
export function abilitiesDone(state: WizardState, allowed: AbilityKey[]): boolean {
	return scoresComplete(state) && bonusValid(state.bonus, state.bonusSplit, allowed);
}

/**
 * Whether one choice slot has been made in full.
 *
 * @param slot - The slot.
 * @param value - What was picked, or undefined.
 * @param scoresBefore - The scores before this slot (for an ASI's cap).
 * @param available - How many options the list offers; a list with fewer than the count is done once all are picked. Defaults to no limit.
 * @returns True when complete.
 */
export function choiceDone(slot: ChoiceSlot, value: ChoiceValue | undefined, scoresBefore: AbilityScores, available = Infinity): boolean {
	// Everything but a subclass, scores or a feat picks a number of things from a list.
	const listKind = !["subclass", "asi", "epicBoon", "fightingStyle"].includes(slot.kind);
	// Nothing left to pick from (all already known, or the sources are off): nothing to do.
	if (listKind && available <= 0) return true;
	if (!value) return false;
	switch (slot.kind) {
		case "asi":
			return value.featId ? true : !!value.scores && asiValid(value.scores, scoresBefore);
		case "epicBoon":
		case "fightingStyle":
			return !!value.featId || (slot.kind === "epicBoon" && !!value.scores && asiValid(value.scores, scoresBefore));
		case "weaponMastery":
		case "cantrips":
		case "spells":
		case "spellbook":
		case "prepared":
		case "bonusSpells":
		case "skills":
		case "tools":
			return (value.ids?.length ?? 0) >= Math.min(slot.count, available);
		case "subclass":
			return !!value.subclassId;
	}
}

/** One Review summary row. */
export interface ReviewRow {
	/** Row label ("Class"). */
	label: string;
	/** What was picked. */
	value: string;
	/** The step its Edit link opens. */
	step: number;
	/** What's still missing, or null. */
	missing: string | null;
}

/**
 * The plural or singular of a count ("1 more", "2 more").
 *
 * @param n - The count.
 * @param one - The singular noun.
 * @param many - The plural noun.
 * @returns The phrase.
 */
export function countOf(n: number, one: string, many: string): string {
	return `${n} ${n === 1 ? one : many}`;
}
