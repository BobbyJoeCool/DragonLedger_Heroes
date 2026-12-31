/**
 * Level up's record and undo rules, and those of a choice made later (docs/UI_DESIGN.md, "Builder, Level up and
 * Import"): what a level-up changed, kept on its Roll history entry so it can
 * be undone until the next long rest, and which entry can still be undone.
 * Pure functions, no side effects.
 */

import type { NumberOverrides, ProficiencyChoice, RollHistoryEntry, SpellSlotLevel } from "../types/character";
import { numberKeys, slotPool, usedSlots } from "./byHand";
import { effectiveMaxHp, levelHp } from "./hp";
import type { OpenChoice } from "./openChoices";
import type { UndoPatch } from "./undo";

/** The Roll history type of a level-up. */
export const LEVEL_UP_ROLL_TYPE = "levelUp";

/** What one level-up changed, kept on its Roll history entry (`context.levelUp`). */
export interface LevelUpRecord {
	/** The class leveled. */
	classId: string;
	/** Its level before (0 when it was a new class). */
	fromLevel: number;
	/** Its multiclass order. */
	order: number;
	/** Its subclass before. */
	subclassBefore: string | null;
	/** The character level reached. */
	characterLevel: number;
	/** The hit point record added. */
	hpRollId: string;
	/** Maximum HP gained (the new level, plus every earlier level when its ASI raised Constitution). */
	hpGain: number;
	/** Current HP gained: hpGain, or 0 when the character was at 0 HP. Missing on records from before 9.9a review; hpGain applies then. */
	currentGain?: number;
	/** Feature rows added (ASI, feats, Weapon Mastery, skills). */
	featureIds: string[];
	/** Spells added to the spell list. */
	addedSpells: AddedSpell[];
	/** Spells already in the spellbook that it prepared. Missing when there were none. */
	preparedSpells?: { contentId: string; sourceClassId: string }[];
	/** Skills it gave that were set by hand to less than proficient, and to what. Missing when there were none. */
	skillsByHand?: { id: string; proficiency: ProficiencyChoice }[];
	/** Spell slots before it. Missing on records from before they were kept; undo works the slots out from the classes then. */
	slotsBefore?: Record<string, SpellSlotLevel>;
	/** Set when a later level-up was undone: that later one already ended this one's undo, for good. */
	superseded?: boolean;
}

/** A spell a set of picks added to the spell list. */
export interface AddedSpell {
	contentId: string;
	sourceClassId: string;
	/**
	 * The feature it was picked for (Magical Discoveries), or null for one learned with the class. It tells apart
	 * a spell that was swapped since and the same spell learned the usual way. Missing on older records.
	 */
	pickedFor?: string | null;
}

/** The Roll history type of a choice made after its level-up. */
export const CHOICE_ROLL_TYPE = "choice";

/** What a choice made later changed, kept on its Roll history entry (`context.choice`). */
export interface ChoiceRecord {
	/** The choice as it was before, to put back in the list. */
	choice: OpenChoice;
	/** Maximum HP gained (a Constitution increase, a feat or a subclass feature). */
	hpGain: number;
	/** Current HP gained: hpGain, or 0 when the character was at 0 HP or the maximum was set by hand. */
	currentGain: number;
	featureIds: string[];
	addedSpells: AddedSpell[];
	preparedSpells: { contentId: string; sourceClassId: string }[];
	skillsByHand: { id: string; proficiency: ProficiencyChoice }[];
	/** Keys of the choices a subclass brought with it. */
	addedChoices: string[];
}

/**
 * Reads the record of a choice made later from a Roll history entry.
 *
 * @param entry - The entry.
 * @returns The record, or null when the entry isn't one.
 */
export function choiceRecordOf(entry: Pick<RollHistoryEntry, "rollType" | "context">): ChoiceRecord | null {
	if (entry.rollType !== CHOICE_ROLL_TYPE) return null;
	const record = (entry.context as { choice?: ChoiceRecord } | null)?.choice;
	return record && typeof record.choice?.slot?.key === "string" && Array.isArray(record.featureIds) ? record : null;
}

/**
 * The late choice that can be undone: the latest one, as long as no long rest
 * or level-up came after it. Newest first, because a later choice can build on
 * an earlier one (a subclass's own choices).
 *
 * @param entries - Roll history, newest first.
 * @returns The entry, or null.
 */
export function undoableChoice<T extends Pick<RollHistoryEntry, "rollType" | "context">>(entries: readonly T[]): T | null {
	for (const entry of entries) {
		if (isLongRest(entry) || levelUpRecordOf(entry)) return null;
		if (choiceRecordOf(entry)) return entry;
	}
	return null;
}

/**
 * The level-up and the choices made later whose hit points an undo still
 * takes back: everything since the last long rest, up to and with the latest level-up.
 *
 * @param entries - Roll history, newest first.
 * @returns The entries, newest first.
 */
export function undoWindow<T extends Pick<RollHistoryEntry, "rollType" | "context">>(entries: readonly T[]): T[] {
	const out: T[] = [];
	for (const entry of entries) {
		if (isLongRest(entry)) break;
		const leveled = !!levelUpRecordOf(entry);
		if (leveled || choiceRecordOf(entry)) out.push(entry);
		if (leveled) break;
	}
	return out;
}

/**
 * Reads the level-up record from a Roll history entry.
 *
 * @param entry - The entry.
 * @returns The record, or null when the entry isn't a level-up.
 */
export function levelUpRecordOf(entry: Pick<RollHistoryEntry, "rollType" | "context">): LevelUpRecord | null {
	if (entry.rollType !== LEVEL_UP_ROLL_TYPE) return null;
	const record = (entry.context as { levelUp?: LevelUpRecord } | null)?.levelUp;
	return record && typeof record.classId === "string" && typeof record.hpRollId === "string" ? record : null;
}

/**
 * Whether an entry is a finished long rest.
 *
 * @param entry - The entry.
 * @returns True for a long rest.
 */
function isLongRest(entry: Pick<RollHistoryEntry, "rollType" | "context">): boolean {
	return entry.rollType === "rest" && (entry.context as { restType?: string } | null)?.restType === "long";
}

/**
 * The level-up that can be undone: the latest one, as long as no long rest came
 * after it and no later level-up did either (even one since undone).
 *
 * @param entries - Roll history, newest first.
 * @param characterLevel - The character's level now (a level-up whose level no longer matches can't be undone).
 * @returns The entry, or null.
 */
export function undoableLevelUp<T extends Pick<RollHistoryEntry, "rollType" | "context">>(entries: readonly T[], characterLevel: number): T | null {
	for (const entry of entries) {
		if (isLongRest(entry)) return null;
		const record = levelUpRecordOf(entry);
		if (record) return record.characterLevel === characterLevel && !record.superseded ? entry : null;
	}
	return null;
}

/**
 * Maximum HP a level gains. Every level counts the current Constitution
 * modifier (engine/hp maxHp), so when the level's ASI raises it, every
 * earlier level gains too.
 *
 * @param earlierRolls - The roll (or fixed value) of every level the character has now.
 * @param newRoll - The new level's roll or fixed value.
 * @param conBefore - The Constitution modifier before the level-up.
 * @param conAfter - The modifier after it (with the level's ASI).
 * @param featureGain - What the character's features add on top (Dwarven Toughness: 1 a level).
 * @returns Maximum HP gained, at least 1.
 */
export function levelUpHpGain(earlierRolls: readonly number[], newRoll: number, conBefore: number, conAfter: number, featureGain = 0): number {
	const before = earlierRolls.reduce((s, r) => s + levelHp(r, conBefore), 0);
	const after = earlierRolls.reduce((s, r) => s + levelHp(r, conAfter), 0) + levelHp(newRoll, conAfter) + featureGain;
	return Math.max(1, after - before);
}

/**
 * Current HP after a level-up: up by the maximum HP gained, but a character
 * at 0 HP stays at 0 (a level-up isn't healing; they're still dying).
 *
 * @param current - Current HP before.
 * @param gain - Maximum HP gained.
 * @returns The new current HP.
 */
export function hpAfterLevelUp(current: number, gain: number): number {
	return current <= 0 ? 0 : current + gain;
}

/**
 * Current HP after undoing a level-up: down by what it gained, not above the
 * maximum without it, and not below 1 (0 stays 0).
 *
 * @param current - Current HP now.
 * @param gain - Current HP the level-up gained (LevelUpRecord.currentGain).
 * @param maxHp - Maximum HP once it's undone.
 * @returns The new current HP.
 */
export function hpAfterUndo(current: number, gain: number, maxHp: number): number {
	if (current <= 0) return 0;
	return Math.max(1, Math.min(current - gain, maxHp));
}

/** What limited a character's HP when a change was logged (a Roll history entry's `context.maxHp`). */
export interface HpLimit {
	/** The maximum from levels and features. */
	computed: number;
	/** The maximum set by hand, or null. */
	byHand: number | null;
}

/**
 * HP since a level-up, as it would be without that level-up.
 *
 * The level-up's HP comes off every value, with three exceptions. A drop to
 * 0 HP uses it up, so later healing stays. Healing above the maximum without
 * the level-up was only possible because of it, so that part counts as its HP
 * again. And HP never goes below 1 (0 stays 0), so healing after that counts
 * from 1. Nothing is capped at today's maximum here: whoever uses a value does that.
 *
 * @param hp - HP before each later change, oldest first, and then HP now. Each has the maximum
 *   without the level-up when the character got there (Infinity when it isn't known).
 * @param currentGain - Current HP the level-up gained (LevelUpRecord.currentGain).
 * @param hpGain - Maximum HP it gained: the most that healing can owe to it.
 * @returns The corrected HP, in the same order.
 */
export function savedHpAfterUndo(hp: readonly { hp: number; maxWithout: number }[], currentGain: number, hpGain: number): number[] {
	let extra = currentGain;
	return hp.map(({ hp: was, maxWithout }) => {
		if (was <= 0) extra = 0;
		// At most everything above 1, so the value and what comes after it agree.
		else extra = Math.min(was - 1, Math.max(extra, Math.min(hpGain, was - maxWithout)));
		return was <= 0 ? 0 : was - extra;
	});
}

/**
 * Takes the hit points a level-up (or a choice made later) gave out of
 * everything logged after it, and out of current HP. Changes logged since
 * saved HP that included the gain, so undoing them later would bring it back.
 *
 * @param later - The Roll history entries made after it, newest first.
 * @param currentHp - Current HP.
 * @param gain - What it gave.
 * @returns Current HP without it (not capped at the new maximum), and the entries; ones that didn't change are the same objects.
 */
export function withoutGain<T extends Pick<RollHistoryEntry, "context">>(later: readonly T[], currentHp: number, gain: { currentGain: number; hpGain: number }): { currentHp: number; later: T[] } {
	/**
	 * An entry's saved HP and the maximum at the time.
	 *
	 * @param e - The entry.
	 * @returns Its undo patch and maximum, when it has them.
	 */
	const read = (e: T) => (e.context ?? {}) as { undoPatch?: UndoPatch; maxHp?: HpLimit };
	if (!gain.hpGain) return { currentHp, later: [...later] };
	// Oldest first, because a drop to 0 HP uses the gain up, and healing past the old maximum gets it back.
	const changes = later.filter((e) => read(e).undoPatch?.currentHp !== undefined).reverse();
	/**
	 * The maximum without the gain when a change was made.
	 *
	 * @param e - The change's entry.
	 * @returns The maximum set by hand then, or the computed one less the gain. Infinity for entries that don't say.
	 */
	const maxWithout = (e: T) => {
		const { maxHp } = read(e);
		return maxHp && maxHp.computed > 0 ? effectiveMaxHp(maxHp.computed - gain.hpGain, maxHp.byHand) : Infinity;
	};
	// A change saves the HP from before it, so each HP comes from the change before that one (the first from the gain itself).
	const saved = savedHpAfterUndo(
		[...changes.map((e) => read(e).undoPatch!.currentHp ?? 0), currentHp].map((hp, i) => ({ hp, maxWithout: i ? maxWithout(changes[i - 1]) : Infinity })),
		gain.currentGain,
		gain.hpGain,
	);
	const fixed = new Map<T, T>(
		changes.map((e, i) => {
			const { undoPatch, maxHp } = read(e);
			// The maximum goes down with it, for the next undo that reads this entry.
			const limit = maxHp && maxHp.computed > 0 ? { maxHp: { ...maxHp, computed: maxHp.computed - gain.hpGain } } : {};
			return [e, { ...e, context: { ...(e.context as object), ...limit, undoPatch: { ...undoPatch, currentHp: saved[i] } } }];
		}),
	);
	return { currentHp: saved[saved.length - 1], later: later.map((e) => fixed.get(e) ?? e) };
}

/**
 * Maximum HP gained by each level-up, and each choice made later, after a Roll
 * history entry and still in effect (undoing one deletes its entry), so undoing
 * that older entry can keep them. HP that stayed after a pick was taken back counts too.
 *
 * @param entries - Roll history, newest first.
 * @param entryId - The older entry.
 * @returns The gains, oldest first; empty when the entry isn't in the list.
 */
export function levelUpGainsSince(entries: readonly Pick<RollHistoryEntry, "id" | "rollType" | "context">[], entryId: string): number[] {
	const at = entries.findIndex((e) => e.id === entryId);
	if (at < 0) return [];
	return entries
		.slice(0, at)
		.map((e) => {
			// HP that stayed when a pick was taken back (data/openChoices takeBackChoice).
			const kept = (e.context as { hpKept?: number } | null)?.hpKept ?? 0;
			const leveled = levelUpRecordOf(e)?.hpGain;
			return leveled === undefined ? (choiceRecordOf(e)?.hpGain ?? 0) + kept || undefined : leveled + kept;
		})
		.filter((g): g is number => typeof g === "number")
		.reverse();
}

/**
 * Spell slots after undoing a level-up: the slots there were before it, with
 * any slots used since still used.
 *
 * @param now - The slots now.
 * @param before - The slots before the level-up.
 * @returns The slots to save.
 */
export function slotsAfterUndo(now: Record<string, SpellSlotLevel>, before: Record<string, SpellSlotLevel>): Record<string, SpellSlotLevel> {
	const out: Record<string, SpellSlotLevel> = {};
	for (const [key, was] of Object.entries(before)) {
		out[key] = slotPool(was.max, usedSlots(now[key] ?? was));
	}
	return out;
}

/**
 * Spent hit dice that still make sense for a set of classes: no more of a die
 * than the classes give, and none of a die they don't have.
 *
 * @param used - Hit dice spent, keyed by die ("d10").
 * @param dice - Each class's hit die and level.
 * @param byHand - The numbers set by hand (how many dice of a size there are).
 * @returns The spent dice.
 */
export function clampHitDiceUsed(used: Record<string, number>, dice: { hitDie: number; level: number }[], byHand: NumberOverrides = {}): Record<string, number> {
	const totals: Record<string, number> = {};
	for (const d of dice) totals[`d${d.hitDie}`] = (totals[`d${d.hitDie}`] ?? 0) + d.level;
	const out: Record<string, number> = {};
	for (const [die, n] of Object.entries(used)) {
		const kept = Math.min(n, die in totals ? (byHand[numberKeys.hitDice(die)] ?? totals[die]) : 0);
		if (kept > 0) out[die] = kept;
	}
	return out;
}
