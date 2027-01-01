/**
 * Undo for state changes logged in Roll history (HP changes, healing, hit dice,
 * death saves, rests, concentration, casts). Each entry keeps only the fields
 * the change touched, as they were before it (`context.undoPatch`), so undoing
 * it leaves later edits to other fields alone. The combat data is compared
 * field by field, so undoing a concentration change keeps the round and actions,
 * and active spells one by one, so undoing one keeps the time the others have left.
 * Pure functions.
 */

import type { ActiveSpell, CharacterState, CombatState, KnownSpellEntry } from "../types/character";
import { activeSpellsOf } from "./activeSpells";
import { slotPool, usedSlots } from "./byHand";
import { sameEntry, toFreeCasts } from "./freeCasts";
import { hpAfterLevelUp } from "./levelUp";

/** What a change did to the active spells. */
export interface SpellChanges {
	/** The ones it ended or changed (a rest's hours), as they were before it. */
	before: ActiveSpell[];
	/** Entry ids of the ones it started. */
	started: string[];
}

/** The fields a change touched, as they were before it. */
export type UndoPatch = Partial<Omit<CharacterState, "combat">> & {
	combat?: Partial<CombatState>;
	spellChanges?: SpellChanges;
	/** Entries from before spellChanges have the whole list of active spells instead. */
	activeSpells?: ActiveSpell[];
};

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
 * What changed about the active spells between two states.
 *
 * @param before - The spells before the change.
 * @param after - The spells after it.
 * @returns The changes, or null when nothing changed.
 */
function spellChangesOf(before: ActiveSpell[], after: ActiveSpell[]): SpellChanges | null {
	const changes: SpellChanges = {
		before: before.filter((s) => !same(s, after.find((a) => a.id === s.id))),
		started: after.filter((a) => !before.some((s) => s.id === a.id)).map((a) => a.id),
	};
	return changes.before.length || changes.started.length ? changes : null;
}

/**
 * The active spells once a change is undone: the ones it started go, the ones it
 * ended or changed are as they were, and the others keep the time they have now.
 *
 * @param now - The active spells now.
 * @param patch - The change's undo patch.
 * @returns The spells (the same list when the change didn't touch any).
 */
export function spellsAfterUndo(now: ActiveSpell[], patch: UndoPatch): ActiveSpell[] {
	if (!patch.spellChanges) return patch.activeSpells ?? now;
	const { before, started } = patch.spellChanges;
	const kept = now.filter((s) => !started.includes(s.id)).map((s) => before.find((b) => b.id === s.id) ?? s);
	return [...kept, ...before.filter((b) => !now.some((s) => s.id === b.id))];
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
		if (key === "combat" || key === "activeSpells") continue;
		if (!same(before[key], after[key])) patch[key] = before[key];
	}
	const combat: Partial<CombatState> = {};
	const b = (before.combat ?? {}) as Partial<CombatState>;
	const a = (after.combat ?? {}) as Partial<CombatState>;
	for (const key of new Set([...Object.keys(b), ...Object.keys(a)]) as Set<keyof CombatState>) {
		if (!same(b[key], a[key])) (combat as Record<string, unknown>)[key] = b[key];
	}
	if (Object.keys(combat).length) patch.combat = combat;
	const spells = spellChangesOf(activeSpellsOf(before), activeSpellsOf(after));
	if (spells) patch.spellChanges = spells;
	return patch as UndoPatch;
}

/**
 * Puts free casts back on today's spell list. They're the only part of the
 * list an undoable change touches, so spells learned or lost since stay as they are.
 *
 * @param now - The spells now.
 * @param was - The spells before the change.
 * @returns Today's spells with their free casts as they were.
 */
function restoreFreeCasts(now: KnownSpellEntry[], was: KnownSpellEntry[]): KnownSpellEntry[] {
	return now.map((k) => {
		// An entry logged before free casts had names keeps them in the older form.
		const freeCasts = toFreeCasts(was.find((o) => sameEntry(o, k))?.freeCasts);
		return freeCasts ? { ...k, freeCasts } : k;
	});
}

/**
 * Puts a patch's fields back on the current state, allowing for level-ups made
 * or undone since the change. HP saved before a level-up that's still in effect
 * gains what it gave, and never goes past today's maximum. Spell slots keep
 * today's maximums with the number used restored, so slots a level-up added
 * stay (and slots that no longer exist aren't brought back).
 *
 * @param current - The state now.
 * @param patch - The fields to restore.
 * @param maxHp - Maximum HP now; omit to restore HP as it was.
 * @param levelUpGains - Maximum HP each level-up since the change gave, oldest first (engine/levelUp levelUpGainsSince).
 * @returns The state with those fields as they were.
 */
export function applyUndo(current: CharacterState, patch: UndoPatch, maxHp?: number, levelUpGains: readonly number[] = []): CharacterState {
	const { combat, spellChanges, ...rest } = patch;
	const out: CharacterState = { ...current, ...rest, ...(combat ? { combat: { ...current.combat, ...combat } } : {}) };
	if (spellChanges) out.activeSpells = spellsAfterUndo(activeSpellsOf(current), patch);
	if (rest.currentHp !== undefined) out.currentHp = levelUpGains.reduce(hpAfterLevelUp, rest.currentHp);
	if (maxHp !== undefined && out.currentHp > maxHp) out.currentHp = maxHp;
	if (rest.knownSpells) out.knownSpells = restoreFreeCasts(current.knownSpells, rest.knownSpells);
	if (rest.spellSlots) {
		const slots: CharacterState["spellSlots"] = {};
		for (const [key, now] of Object.entries(current.spellSlots)) {
			const was = rest.spellSlots[key];
			const { over: _used, ...pool } = now;
			slots[key] = was ? { ...pool, ...slotPool(now.max, usedSlots(was)) } : now;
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
		["spellChanges", "active spells"],
		["activeSpells", "active spells"],
		["hitDiceUsed", "hit dice"],
		["spellSlots", "spell slots"],
		["knownSpells", "free casts"],
		["classResources", "resources"],
		["inventory", "inventory"],
		["exhaustionLevel", "Exhaustion"],
		["numberOverrides", "numbers set by hand"],
		["combat", "concentration"],
	];
	const out: string[] = [];
	for (const [key, name] of names) if (key in patch && !out.includes(name)) out.push(name);
	return out;
}
