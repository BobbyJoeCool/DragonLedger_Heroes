import { create } from "zustand";
import type { RollHistoryEntry } from "../types/character";
import type { ActionEconomyState } from "../engine/combat";
import { newTurnEconomy } from "../engine/combat";
import * as charDb from "../db/characterDb";

const MAX_RING_BUFFER = 50;

interface SessionStore {
	rollHistory: RollHistoryEntry[];
	actionEconomy: ActionEconomyState | null;
	isRolling: boolean;

	loadRollHistory: (characterId: string) => Promise<void>;
	addRoll: (entry: Omit<RollHistoryEntry, "id" | "createdAt">) => Promise<void>;
	clearRollHistory: (characterId: string) => Promise<void>;

	startTurn: (hasActionSurge: boolean) => void;
	endTurn: () => void;
	setActionEconomy: (economy: ActionEconomyState) => void;
	setIsRolling: (rolling: boolean) => void;
}

export const useSessionStore = create<SessionStore>((set, get) => ({
	rollHistory: [],
	actionEconomy: null,
	isRolling: false,

	loadRollHistory: async (characterId) => {
		const history = await charDb.getRollHistory(characterId, MAX_RING_BUFFER);
		set({ rollHistory: history });
	},

	addRoll: async (entry) => {
		const id = await charDb.addRollHistoryEntry(entry);
		const newEntry: RollHistoryEntry = {
			...entry,
			id,
			createdAt: Date.now(),
		};
		set((s) => ({
			rollHistory: [newEntry, ...s.rollHistory].slice(0, MAX_RING_BUFFER),
		}));
	},

	clearRollHistory: async (characterId) => {
		await charDb.clearRollHistory(characterId);
		set({ rollHistory: [] });
	},

	startTurn: (hasActionSurge) => {
		set({ actionEconomy: newTurnEconomy(hasActionSurge) });
	},

	endTurn: () => {
		set({ actionEconomy: null });
	},

	setActionEconomy: (economy) => {
		set({ actionEconomy: economy });
	},

	setIsRolling: (rolling) => {
		set({ isRolling: rolling });
	},
}));
