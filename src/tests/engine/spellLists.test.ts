/**
 * Tests for picking a class's spell list: its own first, the closest name for
 * a class without one, all spells when nothing is close, and the remembered
 * pick while it can still be used.
 */

import { ALL_SPELLS, currentSpellList, onSpellList, readSpellLists, spellListOptions, type SpellListContent } from "../../engine/spellLists";
import type { ContentSpell } from "../../types/content";

/**
 * A spell on some classes' lists.
 *
 * @param id - Its id.
 * @param classes - The class ids.
 * @returns The spell.
 */
function spell(id: string, classes: string[]): ContentSpell {
	return { id, name: id, level: 0, classes: JSON.stringify(classes) } as ContentSpell;
}

/**
 * Content with three spell lists and one more class.
 *
 * @param name - The extra class's name (its id is "custom").
 * @returns The content.
 */
function contentWith(name: string): SpellListContent {
	return {
		classes: [
			{ id: "wiz", name: "Wizard" },
			{ id: "lock", name: "Warlock" },
			{ id: "bard", name: "Bard" },
			{ id: "fig", name: "Fighter" },
			{ id: "custom", name },
		],
		spells: [spell("fire-bolt", ["wiz"]), spell("eldritch-blast", ["lock"]), spell("vicious-mockery", ["bard"])],
	};
}

describe("spellListOptions", () => {
	it("starts on the class's own list, then the others by name, then all spells", () => {
		expect(spellListOptions("wiz", contentWith("X"))).toEqual([
			{ id: "wiz", label: "Wizard", note: "This class's list" },
			{ id: "bard", label: "Bard" },
			{ id: "lock", label: "Warlock" },
			{ id: ALL_SPELLS, label: "All spells" },
		]);
	});

	it.each(["Warlock 2024", "warlock (UA)", "The Warlock, Revised"])("starts %s on the Warlock list, as the closest match", (name) => {
		expect(spellListOptions("custom", contentWith(name))[0]).toEqual({ id: "lock", label: "Warlock", note: "Closest match" });
	});

	it.each(["Blood Hunter", "Warlocks", "Bardic Sage", "", "!!!"])("starts %p on all spells, since no name is close", (name) => {
		const options = spellListOptions("custom", contentWith(name));
		expect(options.map((o) => o.id)).toEqual([ALL_SPELLS, "bard", "lock", "wiz"]);
	});

	it("matches a class whose name is part of a longer one, and prefers the longest name", () => {
		const content = contentWith("War Wizard Bard");
		expect(spellListOptions("custom", content)[0].id).toBe("wiz");
		const longer = { ...content, classes: [{ id: "wiz", name: "Dark Wizard" }, { id: "custom", name: "Wizard" }] };
		expect(spellListOptions("custom", longer)[0].id).toBe("wiz");
	});
});

describe("currentSpellList", () => {
	it("uses the remembered list, and the default when it's gone", () => {
		const content = contentWith("Warlock 2024");
		expect(currentSpellList("custom", content, undefined).id).toBe("lock");
		expect(currentSpellList("custom", content, { custom: "bard" }).id).toBe("bard");
		expect(currentSpellList("custom", content, { custom: ALL_SPELLS }).id).toBe(ALL_SPELLS);
		expect(currentSpellList("custom", content, { custom: "removed", wiz: "bard" }).id).toBe("lock");
	});
});

it("tells whether a spell is on a list", () => {
	const s = spell("fire-bolt", ["wiz"]);
	expect(onSpellList(s, "wiz")).toBe(true);
	expect(onSpellList(s, "bard")).toBe(false);
	expect(onSpellList(s, ALL_SPELLS)).toBe(true);
});

it("reads saved lists, dropping anything that isn't text", () => {
	expect(readSpellLists({ a: "wiz", b: 3 })).toEqual({ a: "wiz" });
	for (const bad of [undefined, null, "wiz", ["wiz"], {}, { b: null }]) expect(readSpellLists(bad)).toBeUndefined();
});
