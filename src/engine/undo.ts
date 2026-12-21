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
 * Puts a patch's fields back on the current state. Values saved before a
 * level-up that has since been undone can't go past today's limits: current
 * HP stops at the maximum HP now, and spell slots keep today's maximums (slots
 * that no longer exist aren't brought back), with the used count restored.
 *
 * @param current - The state now.
 * @param patch - The fields to restore.
 * @param maxHp - Maximum HP now; omit to restore HP as it was.
 * @returns The state with those fields as they were.
 */
export function applyUndo(current: CharacterState, patch: UndoPatch, maxHp?: number): CharacterState {
	const { combat, ...rest } = patch;
	const out: CharacterState = { ...current, ...rest, ...(combat ? { combat: { ...current.combat, ...combat } } : {}) };
	if (maxHp !== undefined && out.currentHp > maxHp) out.currentHp = maxHp;
	if (rest.spellSlots) {
		const slots: CharacterState["spellSlots"] = {};
		for (const [key, now] of Object.entries(current.spellSlots)) {
			const was = rest.spellSlots[key];
			slots[key] = was ? { ...now, current: Math.min(was.current, now.max) } : now;
		}
		out.spellSlots = slots;
	}
	return out;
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
