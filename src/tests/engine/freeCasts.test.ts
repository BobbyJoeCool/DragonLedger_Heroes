/**
 * Tests for free casts: reading both saved forms, adding them up by name, and
 * spending and recovering one of several.
 */

import { addFreeCasts, recoverFreeCasts, sameEntry, setFreeCastsUsed, toFreeCasts, withFreeCastLists } from "../../engine/freeCasts";
import type { KnownSpellEntry } from "../../types/character";

const mark: KnownSpellEntry = { contentId: "mark", isPrepared: true, source: "class", sourceClassId: "ranger", usesSlot: true };

it("reads the list, the older single form, and nothing usable", () => {
	expect(toFreeCasts([{ name: "Favored Enemy", used: 1, max: 2 }])).toEqual([{ name: "Favored Enemy", used: 1, max: 2 }]);
	expect(toFreeCasts({ used: 1, max: 1 })).toEqual([{ used: 1, max: 1 }]);
	expect(toFreeCasts([{ used: 9, max: 2 }, { used: -1, max: 1 }, { max: 1 }, null, { max: 0 }])).toEqual([{ used: 2, max: 2 }, { used: 0, max: 1 }, { used: 0, max: 1 }]);
	for (const broken of [undefined, null, 3, "1", [], {}, { max: NaN }]) expect(toFreeCasts(broken)).toBeUndefined();
});

it("updates saved spells, leaving ones without free casts alone", () => {
	const old = { ...mark, freeCasts: { used: 1, max: 2 } as never };
	expect(withFreeCastLists([old, mark])).toEqual([{ ...mark, freeCasts: [{ used: 1, max: 2 }] }, mark]);
	expect(withFreeCastLists([{ ...mark, freeCasts: [] }])).toEqual([mark]);
});

it("counts the same name together and keeps others apart, without changing the lists given", () => {
	const had = [{ name: "A", used: 1, max: 1 }];
	expect(addFreeCasts(had, [{ name: "A", used: 0, max: 1 }, { name: "B", used: 0, max: 3 }])).toEqual([{ name: "A", used: 1, max: 2 }, { name: "B", used: 0, max: 3 }]);
	expect(had).toEqual([{ name: "A", used: 1, max: 1 }]);
	expect(addFreeCasts(undefined, undefined)).toBeUndefined();
});

it("tells the same spell from different sources apart", () => {
	expect(sameEntry(mark, { ...mark, isPrepared: false })).toBe(true);
	expect(sameEntry(mark, { ...mark, sourceClassId: "bard" })).toBe(false);
	expect(sameEntry({ ...mark, sourceName: "Fey Touched" }, mark)).toBe(false);
	expect(sameEntry(mark, null)).toBe(false);
});

it("spends one of several free casts, and gives all of them back", () => {
	const known = [{ ...mark, freeCasts: [{ name: "A", used: 0, max: 2 }, { name: "B", used: 0, max: 1 }] }];
	const used = setFreeCastsUsed(known, known[0], 1, 5);
	expect(used[0].freeCasts).toEqual([{ name: "A", used: 0, max: 2 }, { name: "B", used: 1, max: 1 }]);
	expect(setFreeCastsUsed(known, known[0], 2, 1)).toBe(known);
	expect(recoverFreeCasts(used)).toEqual({ known, changed: true });
	expect(recoverFreeCasts(known).changed).toBe(false);
});
