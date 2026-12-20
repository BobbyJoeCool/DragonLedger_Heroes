/**
 * The Notes pane's journal (docs/UI_DESIGN.md, "Notes pane"): tags, search,
 * order (pinned first, then newest), and what a new note starts with. Pure
 * functions, no side effects.
 */

import type { CharacterNote } from "../types/character";

/** Tags every journal offers; players can add their own. */
export const DEFAULT_TAGS = ["Session", "NPC", "Quest", "Loot", "Place"] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The tags to offer: the defaults, then custom tags used on any note, alphabetically.
 *
 * @param notes - The notes.
 * @returns The tag names, without duplicates (case ignored).
 */
export function journalTags(notes: Pick<CharacterNote, "tags">[]): string[] {
	const seen = new Set<string>(DEFAULT_TAGS.map((t) => t.toLowerCase()));
	const custom: string[] = [];
	for (const n of notes) {
		for (const tag of n.tags) {
			const key = tag.toLowerCase();
			if (!seen.has(key)) {
				seen.add(key);
				custom.push(tag);
			}
		}
	}
	return [...DEFAULT_TAGS, ...custom.sort((a, b) => a.localeCompare(b))];
}

/**
 * Whether a note has a tag (case ignored).
 *
 * @param note - The note.
 * @param tag - The tag.
 * @returns True when tagged.
 */
export function hasTag(note: Pick<CharacterNote, "tags">, tag: string): boolean {
	return note.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
}

/**
 * The notes to list: those matching the search (title, text or tags) and the
 * tag filter, pinned first, then newest first.
 *
 * @param notes - Every note.
 * @param query - Search text; blank matches all.
 * @param tag - Tag filter, or null for all.
 * @returns The notes in display order.
 */
export function visibleNotes(notes: CharacterNote[], query: string, tag: string | null): CharacterNote[] {
	const q = query.trim().toLowerCase();
	return notes
		.filter((n) => !tag || hasTag(n, tag))
		.filter((n) => !q || [n.title, n.body, ...n.tags].some((s) => s.toLowerCase().includes(q)))
		.sort(
			(a, b) =>
				Number(b.pinned) - Number(a.pinned) ||
				(b.noteDate ?? b.updatedAt) - (a.noteDate ?? a.updatedAt) ||
				b.updatedAt - a.updatedAt,
		);
}

/**
 * The next session number: one more than the highest used.
 *
 * @param notes - The notes.
 * @returns The number; 1 when no note has one.
 */
export function nextSessionNumber(notes: Pick<CharacterNote, "sessionNumber">[]): number {
	return notes.reduce((n, note) => Math.max(n, note.sessionNumber ?? 0), 0) + 1;
}

/**
 * Midnight (local time) of the day a time falls on.
 *
 * @param time - A time in ms.
 * @returns Midnight of that day, in ms.
 */
export function startOfDay(time: number): number {
	const d = new Date(time);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/**
 * A short date ("Dec 14").
 *
 * @param time - A time in ms.
 * @returns The text.
 */
export function shortDate(time: number): string {
	const d = new Date(time);
	return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/**
 * A note's date and session ("Dec 14 · S12").
 *
 * @param note - The note.
 * @returns The text; "" when it has neither.
 */
export function noteMeta(note: Pick<CharacterNote, "noteDate" | "sessionNumber">): string {
	return [note.noteDate !== null ? shortDate(note.noteDate) : null, note.sessionNumber !== null ? `S${note.sessionNumber}` : null]
		.filter(Boolean)
		.join(" · ");
}

/** What a new note starts with. */
export interface NoteDraft {
	title: string;
	body: string;
	tags: string[];
	noteDate: number;
	sessionNumber: number | null;
}

/**
 * A new note: today's date, the next session number, the Session tag and a
 * title starting "Session 13 · ".
 *
 * @param notes - The existing notes.
 * @param now - The current time in ms.
 * @returns The draft.
 */
export function newNoteDraft(notes: Pick<CharacterNote, "sessionNumber">[], now: number): NoteDraft {
	const session = nextSessionNumber(notes);
	return { title: `Session ${session} · `, body: "", tags: ["Session"], noteDate: startOfDay(now), sessionNumber: session };
}

/**
 * Adds or removes a tag (case ignored).
 *
 * @param tags - The current tags.
 * @param tag - The tag to toggle.
 * @returns The new tags.
 */
export function toggleTag(tags: string[], tag: string): string[] {
	const name = tag.trim();
	if (!name) return tags;
	return tags.some((t) => t.toLowerCase() === name.toLowerCase())
		? tags.filter((t) => t.toLowerCase() !== name.toLowerCase())
		: [...tags, name];
}
