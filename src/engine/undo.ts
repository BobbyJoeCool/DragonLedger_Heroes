/**
 * Undo for state changes logged in Roll history (HP changes, healing, hit dice,
 * death saves, rests, concentration, casts). Each entry keeps only the fields
 * the change touched, as they were before it (`context.undoPatch`), so undoing
 * it leaves later edits to other fields alone. The combat data is compared
 * field by field, so undoing a concentration change keeps the round and actions.
 * Pure functions.
 */

import type { CharacterState, CombatState } from "../types/character";

/** The fields a change touched, as they were before it. */
export type UndoPatch = Partial<Omit<CharacterState, "combat">> & { combat?: Partial<CombatState> };

/**
 * Whether two JSON-like values are equal (states hold only plain data).
 *
 * @param a - One value.
 * @param b - The other.
 * @returns True when they serialize the same.
 */
function same(a: unknown, b: unknown): boolean {
	return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The fields that differ between two states, with their values from before.
 *
 * @param before - The state before the change.
 * @param after - The state after it.
 * @returns The patch; empty when nothing changed.
 */
export function undoPatch(before: CharacterState, after: CharacterState): UndoPatch {
	const patch: Record<string, unknown> = {};
	const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof CharacterState>;
	for (const key of keys) {
		if (key === "combat") continue;
		if (!same(before[key], after[key])) patch[key] = before[key];
	}
	const combat: Partial<CombatState> = {};
	const b = (before.combat ?? {}) as Partial<CombatState>;
	const a = (after.combat ?? {}) as Partial<CombatState>;
	for (const key of new Set([...Object.keys(b), ...Object.keys(a)]) as Set<keyof CombatState>) {
		if (!same(b[key], a[key])) (combat as Record<string, unknown>)[key] = b[key];
	}
	if (Object.keys(combat).length) patch.combat = combat;
	return patch as UndoPatch;
}

/**
 * Puts a patch's fields back on the current state.
 *
 * @param current - The state now.
 * @param patch - The fields to restore.
 * @returns The state with those fields as they were.
 */
export function applyUndo(current: CharacterState, patch: UndoPatch): CharacterState {
	const { combat, ...rest } = patch;
	return { ...current, ...rest, ...(combat ? { combat: { ...current.combat, ...combat } } : {}) };
}

/**
 * Names the fields a patch restores, for the confirm popup ("HP, Temp HP").
 *
 * @param patch - The patch.
 * @returns Readable names, in a fixed order.
 */
export function describePatch(patch: UndoPatch): string[] {
	const names: [keyof UndoPatch, string][] = [
		["currentHp", "HP"],
		["tempHp", "Temp HP"],
		["deathSaveSuccesses", "death saves"],
		["deathSaveFailures", "death saves"],
		["conditions", "conditions"],
		["hitDiceUsed", "hit dice"],
		["spellSlots", "spell slots"],
		["knownSpells", "free casts"],
		["classResources", "resources"],
		["inventory", "inventory"],
		["exhaustionLevel", "Exhaustion"],
		["combat", "concentration"],
	];
	const out: string[] = [];
	for (const [key, name] of names) if (key in patch && !out.includes(name)) out.push(name);
	return out;
}
