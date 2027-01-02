/**
 * Logs a change to the character's state in Roll history with the fields it
 * touched, as they were before it (`context.undoPatch`), and undoes the latest
 * such change from Roll history.
 */

import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { conditionsWithin } from "../../engine/conditionEffects";
import { normalizeVitals } from "../../engine/vitals";
import { applyUndo, spellsAfterUndo, undoPatch, type UndoPatch } from "../../engine/undo";
import type { CharacterState, RollHistoryEntry } from "../../types/character";
import { loadSpellRows } from "../../data/gear";
import { classSlotsFor } from "../../data/classSlots";
import { activeSpellsOf } from "../../engine/activeSpells";
import { slotsAfterNumbers } from "../../engine/byHand";
import { effectiveMaxHp } from "../../engine/hp";
import { levelUpGainsSince, type HpLimit } from "../../engine/levelUp";

/** The Roll history types whose entries can be undone. */
export const UNDOABLE_ROLL_TYPES = ["hp", "healing", "rest", "deathSave", "hitDie", "concentration", "cast", "byHand"] as const;

/** A state change to log, before its undo patch is added. */
type StateChange = Omit<RollHistoryEntry, "id" | "createdAt" | "characterId" | "context"> & { context?: Record<string, unknown> };

/** How far back Undo looks for a change to undo. */
const UNDO_LOOKBACK = 1000;

/**
 * Adds a Roll history entry for a state change, keeping the fields it changed as they were.
 * An HP change also keeps the maximum at the time: the computed one and one set by hand
 * (null for none), so undoing a level-up later can tell what limited the healing.
 *
 * Side effect: inserts a Roll history row (through the character store).
 *
 * @param entry - The entry, without its id, character or time.
 * @param before - The state before the change.
 * @param after - The state after it (normalized here, as saving does).
 * @returns Resolves when saved.
 */
export function recordStateChange(
	entry: StateChange,
	before: CharacterState,
	after: CharacterState,
): Promise<unknown> {
	const store = useCharacterStore.getState();
	return store.recordRoll(stateChangeEntry(entry, before, after, store.computedMaxHp));
}

/**
 * A Roll history entry for a state change, with the fields it changed as they were.
 *
 * @param entry - The entry, without its id, character or time.
 * @param before - The state before the change.
 * @param after - The state after it (normalized here, as saving does).
 * @param computedMaxHp - Maximum HP after it, from levels and effects.
 * @returns The entry to save.
 */
export function stateChangeEntry(entry: StateChange, before: CharacterState, after: CharacterState, computedMaxHp: number): Omit<RollHistoryEntry, "id" | "createdAt" | "characterId"> {
	const patch = undoPatch(before, normalizeVitals(after, (c) => conditionsWithin(c, useCharacterStore.getState().activeConditionRows).keys()));
	const maxHp: HpLimit = { computed: computedMaxHp, byHand: after.maxHpOverride };
	return { ...entry, context: { ...(entry.context ?? {}), ...(patch.currentHp !== undefined ? { maxHp } : {}), ...(Object.keys(patch).length ? { undoPatch: patch } : {}) } };
}

/**
 * The fields an entry can put back, or null when it can't be undone.
 *
 * @param entry - A Roll history entry.
 * @returns Its undo patch, or null.
 */
export function undoPatchOf(entry: RollHistoryEntry): UndoPatch | null {
	if (!(UNDOABLE_ROLL_TYPES as readonly string[]).includes(entry.rollType)) return null;
	const patch = (entry.context as { undoPatch?: UndoPatch } | null)?.undoPatch;
	return patch && Object.keys(patch).length ? patch : null;
}

/**
 * The latest entry that can be undone.
 *
 * Side effect: reads Roll history.
 *
 * @returns The entry and its patch, or null when there is none (or no character).
 */
export async function latestUndoable(): Promise<{ entry: RollHistoryEntry; patch: UndoPatch } | null> {
	const id = useCharacterStore.getState().activeCharacterId;
	if (!id) return null;
	for (const entry of await charDb.getRollHistory(id, UNDO_LOOKBACK)) {
		const patch = undoPatchOf(entry);
		if (patch) return { entry, patch };
	}
	return null;
}

/**
 * Undoes one logged change: puts its fields back and removes its entry, so the next
 * Undo steps back to the change before. Level-ups made since the change stay in effect.
 *
 * Side effects: reads Roll history and the rows of spells it brings back (kept in the character
 * store), saves the character's state and deletes a Roll history row.
 *
 * @param entry - The entry to undo.
 * @param patch - Its undo patch.
 * @returns Resolves when saved.
 * @throws When a read or write fails.
 */
export async function undoChange(entry: RollHistoryEntry, patch: UndoPatch): Promise<void> {
	// History is read before the state, so the state is saved straight after it's read.
	const id = useCharacterStore.getState().activeCharacterId;
	const gains = id && patch.currentHp !== undefined ? levelUpGainsSince(await charDb.getRollHistory(id, UNDO_LOOKBACK), entry.id) : [];
	const numbers = patch.numberOverrides;
	const { activeState: now, activeClasses } = useCharacterStore.getState();
	// From today's classes, which can have leveled since. This reads content, so it's before the state is read too.
	const classSlots = numbers && now ? await classSlotsFor(activeClasses, now.numberOverrides, numbers) : {};
	// A spell that ended before the character was opened has no row yet, and without it the maximum below would miss what it adds.
	const { activeSpellRows } = useCharacterStore.getState();
	const missing = (patch.spellChanges?.before ?? patch.activeSpells ?? []).filter((s) => !activeSpellRows[s.spellId]);
	if (missing.length) {
		const rows = await loadSpellRows(missing, true);
		useCharacterStore.setState((s) => ({ activeSpellRows: { ...s.activeSpellRows, ...rows } }));
	}
	const store = useCharacterStore.getState();
	const state = store.activeState;
	if (!state || store.activeCharacterId !== id) return;
	// Level-ups don't raise a maximum set by hand, so they gave no HP to keep.
	const kept = state.maxHpOverride === null ? gains : [];
	// HP that came down with a lower Constitution, or when Aid ended, goes back up to the maximum it's put back with.
	const computed = numbers || patch.spellChanges || patch.activeSpells || patch.conditions ? activeNumbersWith({ numberOverrides: numbers, conditions: patch.conditions, activeSpells: spellsAfterUndo(activeSpellsOf(state), patch) }).computedMaxHp : store.computedMaxHp;
	const undone = applyUndo(state, patch, effectiveMaxHp(computed, state.maxHpOverride), kept);
	await store.saveState(numbers ? { ...undone, spellSlots: slotsAfterNumbers(undone.spellSlots, state.numberOverrides, numbers, classSlots) } : undone);
	await charDb.deleteRollHistoryEntry(entry.id);
}
