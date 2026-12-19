/**
 * A revision number for the content tables, raised whenever an import writes
 * to them, so screens holding content rows (the Character pane) know to read
 * them again.
 */

import { create } from "zustand";

interface ContentStore {
	/** Goes up by one after each content import. */
	revision: number;
	/** Marks the content tables as changed. */
	bump: () => void;
}

export const useContentStore = create<ContentStore>((set) => ({
	revision: 0,
	bump: () => set((s) => ({ revision: s.revision + 1 })),
}));
