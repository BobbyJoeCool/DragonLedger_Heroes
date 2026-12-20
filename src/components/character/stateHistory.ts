/**
 * Logs a change to the character's state in Roll history with the full state
 * from before it, so Roll history can undo the latest HP change or rest
 * (Phase 9.7b reads `context.undoState`).
 */

import { useCharacterStore } from "../../store/characterStore";
import type { CharacterState, RollHistoryEntry } from "../../types/character";

/** The Roll history types whose entries can be undone. */
export const UNDOABLE_ROLL_TYPES = ["hp", "healing", "rest", "deathSave", "hitDie", "concentration", "cast"] as const;

/**
 * Adds a Roll history entry for a state change, keeping the state from before it.
 *
 * Side effect: inserts a Roll history row (through the character store).
 *
 * @param entry - The entry, without its id, character or time.
 * @param before - The state before the change.
 * @returns Resolves when saved.
 */
export function recordStateChange(
	entry: Omit<RollHistoryEntry, "id" | "createdAt" | "characterId" | "context"> & { context?: Record<string, unknown> },
	before: CharacterState,
): Promise<void> {
	return useCharacterStore.getState().recordRoll({ ...entry, context: { ...(entry.context ?? {}), undoState: before } });
}
