/**
 * The note being written or edited on the Notes page, kept outside the page so
 * it survives the page unmounting: switching tabs, swapping panes, or the
 * Notes tab moving to another pane.
 */

import { create } from "zustand";

/** An unsaved note. */
export interface NoteDraft {
	/** Character the note belongs to. */
	characterId: string;
	/** Id of the note (a new id for a new note). */
	noteId: string;
	title: string;
	body: string;
}

interface NoteDraftState {
	/** The draft in progress, or null when none. */
	draft: NoteDraft | null;
	/** Starts a draft (new note or editing an existing one), replacing any other. */
	start: (draft: NoteDraft) => void;
	/** Changes the draft's title and/or body; does nothing without a draft. */
	update: (fields: Partial<Pick<NoteDraft, "title" | "body">>) => void;
	/** Drops the draft (after saving or cancelling). */
	clear: () => void;
}

/** Store holding the current note draft. In memory only; nothing is written to the database. */
export const useNoteDraftStore = create<NoteDraftState>((set) => ({
	draft: null,
	start: (draft) => set({ draft }),
	update: (fields) => set((s) => (s.draft ? { draft: { ...s.draft, ...fields } } : s)),
	clear: () => set({ draft: null }),
}));
