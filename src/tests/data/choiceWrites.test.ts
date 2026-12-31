/** Unit tests for taking back what a set of picks added to the spell list. */

import { withoutPicks } from "../../data/choiceWrites";
import type { KnownSpellEntry } from "../../types/character";

const discoveries = { featureId: "lore_discoveries", name: "Magical Discoveries" };

/**
 * A Bard's spell.
 *
 * @param contentId - The spell.
 * @param pickedFor - The feature it was picked for, if any.
 * @returns The entry.
 */
const known = (contentId: string, pickedFor?: KnownSpellEntry["pickedFor"]): KnownSpellEntry => ({ contentId, isPrepared: true, source: "class", sourceClassId: "bard", usesSlot: true, ...(pickedFor ? { pickedFor } : {}) });

/** Sleep picked with Magical Discoveries and swapped for Shield, then Sleep learned the usual way. */
const swapped = known("shield", { ...discoveries, first: "sleep" });
const state = { knownSpells: [swapped, known("sleep")], skillEntries: [] };

/**
 * The spells left after taking a pick of Sleep back.
 *
 * @param pickedFor - The feature the record names; left out for an older record.
 * @returns The spells.
 */
const left = (pickedFor?: string | null) => withoutPicks(state, { addedSpells: [{ contentId: "sleep", sourceClassId: "bard", ...(pickedFor === undefined ? {} : { pickedFor }) }] }).knownSpells.map((k) => k.contentId);

it("tells a spell learned the usual way from the same one picked for a feature and swapped since", () => {
	expect(left(null)).toEqual(["shield"]);
	expect(left("lore_discoveries")).toEqual(["sleep"]);
});

it("takes the swapped one for a record from before features were kept", () => {
	expect(left()).toEqual(["sleep"]);
});
