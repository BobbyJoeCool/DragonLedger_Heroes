/**
 * Tests for the Notes pane's journal (engine/journal).
 */

import { hasTag, journalTags, newNoteDraft, nextSessionNumber, noteMeta, shortDate, startOfDay, toggleTag, visibleNotes } from "../../engine/journal";
import type { CharacterNote } from "../../types/character";

/**
 * A note.
 *
 * @param id - Id.
 * @param extra - Fields to change.
 * @returns The note.
 */
function note(id: string, extra: Partial<CharacterNote> = {}): CharacterNote {
	return { id, characterId: "c1", title: id, body: "", sortOrder: 0, updatedAt: 0, tags: [], pinned: false, noteDate: null, sessionNumber: null, ...extra };
}

const DAY = 86_400_000;

describe("journal", () => {
	it("offers the default tags, then custom ones without duplicates", () => {
		expect(journalTags([])).toEqual(["Session", "NPC", "Quest", "Loot", "Place"]);
		expect(journalTags([note("a", { tags: ["npc", "Zhentarim", "Dragons"] }), note("b", { tags: ["dragons"] })])).toEqual([
			"Session", "NPC", "Quest", "Loot", "Place", "Dragons", "Zhentarim",
		]);
	});

	it("lists pinned notes first, then newest", () => {
		const notes = [
			note("old", { noteDate: 1 * DAY }),
			note("new", { noteDate: 5 * DAY }),
			note("pinned", { noteDate: 0, pinned: true }),
			note("undated", { updatedAt: 3 * DAY }),
		];
		expect(visibleNotes(notes, "", null).map((n) => n.id)).toEqual(["pinned", "new", "undated", "old"]);
	});

	it("searches title, text and tags, and filters by tag", () => {
		const notes = [
			note("Session 12 · The flooded mine", { body: "Found a sealed door", tags: ["Session", "Place"] }),
			note("The debt", { body: "Owe Davil 200 gp", tags: ["Quest", "NPC"] }),
		];
		expect(visibleNotes(notes, "door", null).map((n) => n.id)).toEqual(["Session 12 · The flooded mine"]);
		expect(visibleNotes(notes, "npc", null).map((n) => n.id)).toEqual(["The debt"]);
		expect(visibleNotes(notes, "  ", "place").map((n) => n.id)).toEqual(["Session 12 · The flooded mine"]);
		expect(visibleNotes(notes, "door", "Quest")).toEqual([]);
		expect(hasTag(notes[0], "SESSION")).toBe(true);
	});

	it("numbers the next session and starts a new note", () => {
		expect(nextSessionNumber([])).toBe(1);
		expect(nextSessionNumber([note("a", { sessionNumber: 12 }), note("b", { sessionNumber: 3 }), note("c")])).toBe(13);
		const now = new Date(2026, 11, 17, 15, 30).getTime();
		expect(newNoteDraft([note("a", { sessionNumber: 12 })], now)).toEqual({
			title: "Session 13 · ",
			body: "",
			tags: ["Session"],
			noteDate: new Date(2026, 11, 17).getTime(),
			sessionNumber: 13,
		});
	});

	it("writes dates and meta", () => {
		const day = new Date(2026, 11, 14, 20).getTime();
		expect(startOfDay(day)).toBe(new Date(2026, 11, 14).getTime());
		expect(shortDate(day)).toBe("Dec 14");
		expect(noteMeta(note("a", { noteDate: day, sessionNumber: 12 }))).toBe("Dec 14 · S12");
		expect(noteMeta(note("a"))).toBe("");
	});

	it("toggles tags, ignoring case and blanks", () => {
		expect(toggleTag(["Session"], "npc")).toEqual(["Session", "npc"]);
		expect(toggleTag(["Session", "NPC"], "npc")).toEqual(["Session"]);
		expect(toggleTag(["Session"], "  ")).toEqual(["Session"]);
	});
});
