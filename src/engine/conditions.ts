import type { ConditionEntry, RestType } from "../types/character";

export const EXHAUSTION_EFFECTS = {
	d20Penalty: (level: number) => Math.min(level, 6),
	speedReduction: (level: number) => Math.min(level, 6) * 5,
	isLethal: (level: number) => level >= 6,
} as const;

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

export function removeCondition(
	conditions: ConditionEntry[],
	conditionContentId: string,
): ConditionEntry[] {
	return conditions.filter(
		(c) => c.conditionContentId !== conditionContentId,
	);
}

export function hasCondition(
	conditions: ConditionEntry[],
	conditionContentId: string,
): boolean {
	return conditions.some(
		(c) => c.conditionContentId === conditionContentId,
	);
}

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

export function clearExpiredConditions(
	conditions: ConditionEntry[],
): ConditionEntry[] {
	return conditions.filter((c) => {
		if (!c.duration) return true;
		if (c.duration.unit === "until_removed") return true;
		return c.duration.amount > 0;
	});
}

export function recoverExhaustion(
	currentLevel: number,
	restType: RestType,
): number {
	if (restType === "full") return 0;
	if (restType === "long") return Math.max(0, currentLevel - 1);
	return currentLevel;
}

export function clearConditionsOnRest(
	conditions: ConditionEntry[],
	restType: RestType,
): ConditionEntry[] {
	if (restType === "short") return conditions;
	return conditions.filter((c) => {
		if (c.duration?.unit === "until_removed") return true;
		return false;
	});
}
