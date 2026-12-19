/**
 * Condition and Exhaustion rules: adding, removing and timing conditions, and
 * what rests do to them. Pure functions.
 */

import type { ConditionEntry, RestType } from "../types/character";

/** What each Exhaustion level does (2024 rules). */
export const EXHAUSTION_EFFECTS = {
	/** 2024 rules: d20 tests drop by 2 per level. */
	d20Penalty: (level: number) => Math.min(level, 6) * 2,
	speedReduction: (level: number) => Math.min(level, 6) * 5,
	isLethal: (level: number) => level >= 6,
} as const;

/**
 * Adds a condition, replacing an existing entry for the same condition.
 *
 * @param conditions - Active conditions.
 * @param entry - The condition to add.
 * @returns The new list.
 */
export function applyCondition(
	conditions: ConditionEntry[],
	entry: ConditionEntry,
): ConditionEntry[] {
	const existing = conditions.find(
		(c) => c.conditionContentId === entry.conditionContentId,
	);
	if (existing) {
		return conditions.map((c) =>
			c.conditionContentId === entry.conditionContentId ? entry : c,
		);
	}
	return [...conditions, entry];
}

/**
 * Removes a condition.
 *
 * @param conditions - Active conditions.
 * @param conditionContentId - The condition to remove.
 * @returns The new list.
 */
export function removeCondition(
	conditions: ConditionEntry[],
	conditionContentId: string,
): ConditionEntry[] {
	return conditions.filter(
		(c) => c.conditionContentId !== conditionContentId,
	);
}

/**
 * Tells whether a condition is active.
 *
 * @param conditions - Active conditions.
 * @param conditionContentId - The condition to look for.
 * @returns True when active.
 */
export function hasCondition(
	conditions: ConditionEntry[],
	conditionContentId: string,
): boolean {
	return conditions.some(
		(c) => c.conditionContentId === conditionContentId,
	);
}

/**
 * Counts down conditions timed in the given unit, dropping those that run out.
 *
 * @param conditions - Active conditions.
 * @param unit - The unit that passed.
 * @returns The new list.
 */
export function tickDurations(
	conditions: ConditionEntry[],
	unit: "rounds" | "minutes" | "hours",
): ConditionEntry[] {
	return conditions
		.map((c) => {
			if (!c.duration || c.duration.unit === "until_removed" || c.duration.unit !== unit) return c;
			const remaining = c.duration.amount - 1;
			if (remaining <= 0) return null;
			return {
				...c,
				duration: { ...c.duration, amount: remaining },
			};
		})
		.filter((c): c is ConditionEntry => c !== null);
}

/**
 * Drops timed conditions whose duration has reached 0.
 *
 * @param conditions - Active conditions.
 * @returns The new list.
 */
export function clearExpiredConditions(
	conditions: ConditionEntry[],
): ConditionEntry[] {
	return conditions.filter((c) => {
		if (!c.duration) return true;
		if (c.duration.unit === "until_removed") return true;
		return c.duration.amount > 0;
	});
}

/**
 * Exhaustion after a rest: a long rest removes one level, a full rest all of them.
 *
 * @param currentLevel - Current level.
 * @param restType - The rest taken.
 * @returns The new level.
 */
export function recoverExhaustion(
	currentLevel: number,
	restType: RestType,
): number {
	if (restType === "full") return 0;
	if (restType === "long") return Math.max(0, currentLevel - 1);
	return currentLevel;
}

/**
 * Conditions after a rest: a short rest keeps them all; longer rests end
 * timed conditions and keep those with no duration or "until removed"
 * (conditions added by hand last until the player removes them).
 *
 * @param conditions - Active conditions.
 * @param restType - The rest taken.
 * @returns The new list.
 */
export function clearConditionsOnRest(
	conditions: ConditionEntry[],
	restType: RestType,
): ConditionEntry[] {
	if (restType === "short") return conditions;
	return conditions.filter((c) => !c.duration || c.duration.unit === "until_removed");
}
