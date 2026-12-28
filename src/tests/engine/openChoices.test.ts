/**
 * Unit tests for the list of choices left for later: reading a saved list,
 * splitting it by class and turned down, replacing entries, and the character
 * level a class level came at.
 */

import { characterLevelAt, openChoicesFor, readOpenChoices, withOpenChoices, type OpenChoice } from "../../engine/openChoices";

/**
 * An open ability score choice.
 *
 * @param classId - Its class.
 * @param level - The class level.
 * @param characterLevel - The character level.
 * @returns The choice.
 */
function asi(classId: string, level: number, characterLevel = level): OpenChoice {
	return { slot: { key: `${classId}:asi:${level}`, kind: "asi", classId, level, count: 1, featureId: null }, characterLevel };
}

it("reads a saved list, leaving out what isn't a choice and second copies", () => {
	const good = asi("fig", 4);
	expect(readOpenChoices(undefined)).toEqual([]);
	expect(readOpenChoices("x")).toEqual([]);
	const bad = [null, 3, {}, { slot: null }, { slot: { ...good.slot, key: 1 } }, { slot: { ...good.slot, key: "a", kind: "toString" } }, { slot: { ...good.slot, key: "b", count: 0 } }, { slot: { ...good.slot, key: "c", level: "4" } }];
	expect(readOpenChoices([...bad, good, good])).toEqual([good]);
});

it("keeps what limits a choice, drops unknown fields, and falls back to the class level", () => {
	const slot = { ...asi("wiz", 3).slot, kind: "spellbook", school: "evocation", spellLevelCap: 2, skillOptions: ["Arcana"], toolOptions: [4], extra: true };
	expect(readOpenChoices([{ slot, turnedDown: "yes" }])).toEqual([{ slot: { ...asi("wiz", 3).slot, kind: "spellbook", school: "evocation", spellLevelCap: 2, skillOptions: ["Arcana"] }, characterLevel: 3 }]);
});

it("splits a character's choices by turned down, without those of a class it doesn't have", () => {
	const down = { ...asi("fig", 6), turnedDown: true };
	expect(openChoicesFor([asi("fig", 4), down, asi("bard", 4)], [{ classId: "fig" }])).toEqual({ open: [asi("fig", 4)], turnedDown: [down] });
});

it("replaces a choice by its key and orders by character level", () => {
	const more = { ...asi("fig", 4), slot: { ...asi("fig", 4).slot, count: 2 } };
	expect(withOpenChoices([asi("fig", 6), asi("fig", 4)], [more, asi("wiz", 1, 5)])).toEqual([more, asi("wiz", 1, 5), asi("fig", 6)]);
});

it("finds the character level a class level came at", () => {
	const rolls = [{ classId: "fig", characterLevel: 1 }, { classId: "fig", characterLevel: 4 }, { classId: "wiz", characterLevel: 2 }, { classId: "wiz", characterLevel: 3 }];
	expect(characterLevelAt(rolls, "fig", 2)).toBe(4);
	expect(characterLevelAt(rolls, "wiz", 1)).toBe(2);
	expect(characterLevelAt([], "fig", 3)).toBe(3);
});
