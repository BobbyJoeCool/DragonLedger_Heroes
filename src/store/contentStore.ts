/**
 * What the app knows about its rules content: how the download of each content
 * type stands, and a revision number raised whenever an import writes to the
 * content tables, so screens holding content rows (the Character pane) know to
 * read them again. src/data/contentDownload.ts keeps both up to date.
 */

import { create } from "zustand";
import type { ContentType } from "../data/importManager";

/**
 * How one content type's download stands. "checking" is the moment after the
 * app opens when it isn't known yet whether the type is on this device.
 */
export type DownloadStatus = "checking" | "waiting" | "downloading" | "failed" | "ready";

/** Every content type's download status. */
export type ContentStatus = Record<ContentType, DownloadStatus>;

interface ContentStore {
	/** Goes up by one after each content import. */
	revision: number;
	/** Marks the content tables as changed. */
	bump: () => void;
	/** How each content type's download stands. Starts over at "checking" each time the app opens. */
	status: ContentStatus;
	/** Changes the status of some content types. */
	setStatus: (changes: Partial<ContentStatus>) => void;
}

/** Nothing is known about any type until the database was looked at. */
export const UNCHECKED: ContentStatus = {
	races: "checking",
	backgrounds: "checking",
	classes: "checking",
	items: "checking",
	conditions: "checking",
	skills: "checking",
	spells: "checking",
	feats: "checking",
	monsters: "checking",
};

export const useContentStore = create<ContentStore>((set) => ({
	revision: 0,
	bump: () => set((s) => ({ revision: s.revision + 1 })),
	status: UNCHECKED,
	setStatus: (changes) => set((s) => ({ status: { ...s.status, ...changes } })),
}));

/**
 * Sums up several downloads in one word, for a message about all of them.
 * A failure shows at once, even while other types still download: the player
 * can already do something about it.
 *
 * @param statuses - The downloads' statuses.
 * @returns "failed" when any failed, "downloading" when any is waiting or under way, "checking" when any isn't known yet, or "ready".
 */
export function overallStatus(statuses: readonly DownloadStatus[]): Exclude<DownloadStatus, "waiting"> {
	if (statuses.includes("failed")) return "failed";
	if (statuses.includes("waiting") || statuses.includes("downloading")) return "downloading";
	return statuses.includes("checking") ? "checking" : "ready";
}
