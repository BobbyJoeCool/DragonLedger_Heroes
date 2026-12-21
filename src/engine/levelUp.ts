/**
 * Level up's record and undo rules (docs/UI_DESIGN.md, "Builder, Level up and
 * Import"): what a level-up changed, kept on its Roll history entry so it can
 * be undone until the next long rest, and which entry can still be undone.
 * Pure functions, no side effects.
 */

import type { RollHistoryEntry } from "../types/character";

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
	/** Maximum (and current) HP gained. */
	hpGain: number;
	/** Feature rows added (ASI, feats, Weapon Mastery). */
	featureIds: string[];
	/** Spells added to the spell list. */
	addedSpells: { contentId: string; sourceClassId: string }[];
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
 * The level-up that can be undone: the latest one, as long as no long rest came after it.
 *
 * @param entries - Roll history, newest first.
 * @param characterLevel - The character's level now (a level-up whose level no longer matches can't be undone).
 * @returns The entry, or null.
 */
export function undoableLevelUp<T extends Pick<RollHistoryEntry, "rollType" | "context">>(entries: readonly T[], characterLevel: number): T | null {
	for (const entry of entries) {
		if (isLongRest(entry)) return null;
		const record = levelUpRecordOf(entry);
		if (record) return record.characterLevel === characterLevel ? entry : null;
	}
	return null;
}

/**
 * Current HP after undoing a level-up: down by what it gained, but not below 1 (0 stays 0).
 *
 * @param current - Current HP now.
 * @param gain - HP the level-up gained.
 * @returns The new current HP.
 */
export function hpAfterUndo(current: number, gain: number): number {
	if (current <= 0) return 0;
	return Math.max(1, current - gain);
}
