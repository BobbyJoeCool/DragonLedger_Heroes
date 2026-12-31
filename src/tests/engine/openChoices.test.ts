/**
 * Unit tests for the list of choices left for later: reading a saved list,
 * splitting it by class and turned down, replacing entries, and the character
 * level a class level came at.
 */

import type { CharacterFeature } from "../../types/character";
import { characterLevelAt, madeChoices, openChoicesFor, overridesWithoutPick, readOpenChoices, withOpenChoices, type OpenChoice } from "../../engine/openChoices";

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

describe("choices already made", () => {
	/**
	 * A feature row for a pick.
	 *
	 * @param id - Its id.
	 * @param slotKey - The choice's key.
	 * @param grantedAtLevel - The character level.
	 * @param summary - What was picked.
	 * @returns The row.
	 */
	const row = (id: string, slotKey: unknown, grantedAtLevel: number | null = 1, summary: unknown = "+2 Strength") =>
		({ id, name: "Row", grantedAtLevel, chosenOptions: { slotKey, via: "f", summary } }) as unknown as CharacterFeature;

	it("lists increases and feats by level, and nothing else", () => {
		const rows = [
			row("late", "fig:asi:8", 9),
			row("style", "fig:fightingStyle:7:champion_style", 7, "Defense"),
			row("boon", "srd-2024_fighter:epicBoon:19", null, null),
			row("mastery", "fig:weaponMastery:1"),
			row("background", "background:bonus"),
			row("other", "wiz:asi:4"),
			row("broken", 4),
			{ id: "feat", name: "Alert", chosenOptions: null } as unknown as CharacterFeature,
		];
		expect(madeChoices(rows, [{ classId: "fig" }, { classId: "srd-2024_fighter" }]).map((m) => [m.rowId, m.picked, m.choice.slot.kind, m.choice.slot.level, m.choice.characterLevel])).toEqual([
			["style", "Defense", "fightingStyle", 7, 7],
			["late", "+2 Strength", "asi", 8, 9],
			["boon", "Row", "epicBoon", 19, 19],
		]);
		// It can go straight back in the list.
		const [made] = madeChoices([row("a", "fig:asi:4", 4)], [{ classId: "fig" }]);
		expect(readOpenChoices([made.choice])).toEqual([made.choice]);
	});

	it("forgets what was set for a pick, and keeps the rest", () => {
		const overrides = { "saved:a": { pinned: true }, f: { pinned: true, effectsOff: ["score:STR@fig:asi:4", "score:STR@fig:asi:4#2", "score:STR@fig:asi:14"] }, g: { hidden: true } };
		expect(overridesWithoutPick(overrides, "a", "fig:asi:4")).toEqual({ f: { pinned: true, effectsOff: ["score:STR@fig:asi:14"] }, g: { hidden: true } });
	});
});
