/**
 * Session state for the open character sheet: the recent Roll history the
 * sheet loads on open. (Turn tracking moved to the saved combat data in
 * Phase 9.7b; see engine/combatTurn.)
 */

import { create } from "zustand";
import type { RollHistoryEntry } from "../types/character";
import * as charDb from "../db/characterDb";

/** How many recent rolls the session keeps. */
const MAX_RING_BUFFER = 50;

/** The session store's state and actions. */
interface SessionStore {
	rollHistory: RollHistoryEntry[];
	isRolling: boolean;

	/**
	 * Loads a character's recent rolls.
	 * Side effect: reads Roll history.
	 */
	loadRollHistory: (characterId: string) => Promise<void>;
	/**
	 * Adds a roll and keeps it in the session list.
	 * Side effect: inserts a Roll history row.
	 */
	addRoll: (entry: Omit<RollHistoryEntry, "id" | "createdAt">) => Promise<void>;
	/**
	 * Deletes a character's Roll history.
	 * Side effect: deletes Roll history rows.
	 */
	clearRollHistory: (characterId: string) => Promise<void>;
	/** Marks a roll animation as running or done. */
	setIsRolling: (rolling: boolean) => void;
}

export const useSessionStore = create<SessionStore>((set) => ({
	rollHistory: [],
	isRolling: false,

	loadRollHistory: async (characterId) => {
		const history = await charDb.getRollHistory(characterId, MAX_RING_BUFFER);
		set({ rollHistory: history });
	},

	addRoll: async (entry) => {
		const id = await charDb.addRollHistoryEntry(entry);
		const newEntry: RollHistoryEntry = { ...entry, id, createdAt: Date.now() };
		set((s) => ({ rollHistory: [newEntry, ...s.rollHistory].slice(0, MAX_RING_BUFFER) }));
	},

	clearRollHistory: async (characterId) => {
		await charDb.clearRollHistory(characterId);
		set({ rollHistory: [] });
	},

	setIsRolling: (rolling) => {
		set({ isRolling: rolling });
	},
}));
