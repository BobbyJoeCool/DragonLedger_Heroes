/** Tests for the rules of custom entries: which kinds can be written, whose an entry is, and the wording. */

import { copyName, customKindInfo, customKindOf, deleteText, isOwnEntry, listNames } from "../../engine/customEntries";

it("knows which categories can be written in", () => {
	expect(customKindOf("conditions")?.kind).toBe("condition");
	expect(customKindOf("rules")).toBeNull();
	expect(customKindInfo("condition")).toMatchObject({ category: "conditions", label: "Condition" });
});

it("tells the player's own entries from every other source, imported homebrew too", () => {
	expect(isOwnEntry({ sourceId: "homebrew" })).toBe(true);
	expect(isOwnEntry({ sourceId: "homebrew-pack" })).toBe(false);
	expect(isOwnEntry({ sourceId: "srd2024" })).toBe(false);
});

it("names a copy, and a copy of a copy, once", () => {
	expect(copyName("Poisoned")).toBe("Poisoned (copy)");
	expect(copyName("Poisoned (copy)")).toBe("Poisoned (copy)");
});

it("lists names the way a sentence does", () => {
	expect([[], ["Drake"], ["Drake", "Mira"], ["Drake", "Mira", "Theron"]].map(listNames)).toEqual(["", "Drake", "Drake and Mira", "Drake, Mira and Theron"]);
});

it("says what deleting does, for nobody, one character and several", () => {
	expect(deleteText([])).toBe("No character has it, so it's gone for good.");
	expect(deleteText(["Drake"])).toMatch(/^Drake has it\. That sheet keeps it/);
	expect(deleteText(["Drake", "Mira"])).toMatch(/^Drake and Mira have it\. Those sheets keep it/);
});
