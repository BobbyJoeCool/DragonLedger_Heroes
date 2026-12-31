/**
 * What Level up and a choice made later share when they save: the spells and
 * skills a set of picks changes, how to take those back, and refreshing the
 * open sheet afterwards.
 */

import { useCharacterStore } from "../store/characterStore";
import type { ChoiceSlot } from "../engine/builder";
import type { ChoiceRecord } from "../engine/levelUp";
import type { CharacterState, KnownSpellEntry } from "../types/character";
import type { ChoiceValue } from "../screens/wizard/WizardState";
import { withChosenSkills, withChosenSpells, type BuilderContent } from "./builder";

/** A choice and what was picked. */
export interface ChosenPick {
	slot: ChoiceSlot;
	value: ChoiceValue;
}

/** What a set of picks changed in the play state, to take back later. */
export type StateChanges = Pick<ChoiceRecord, "addedSpells" | "preparedSpells" | "skillsByHand">;

/**
 * Identifies a class's spell in a character's list.
 *
 * @param s - The spell entry.
 * @returns "<class id>|<spell id>".
 */
export function spellKey(s: Pick<KnownSpellEntry, "contentId" | "sourceClassId">): string {
	return `${s.sourceClassId}|${s.contentId}`;
}

/**
 * The spells and skills after a set of picks, and what changed.
 *
 * @param state - The play state before them.
 * @param choices - The picks.
 * @param content - Spells and items.
 * @returns The new spells and skill entries, and the changes.
 */
export function withPicks(state: CharacterState, choices: readonly ChosenPick[], content: Pick<BuilderContent, "spells" | "items">): Pick<CharacterState, "knownSpells" | "skillEntries"> & { changes: StateChanges } {
	const had = state.knownSpells;
	const knownSpells = choices.reduce((list, { slot, value }) => withChosenSpells(list, slot, value, content), had);
	/**
	 * A spell entry as a record keeps it.
	 *
	 * @param k - The entry.
	 * @returns Its ids.
	 */
	const ids = (k: KnownSpellEntry) => ({ contentId: k.contentId, sourceClassId: k.sourceClassId ?? "" });
	const skillsHad = state.skillEntries ?? [];
	const skillEntries = choices.reduce((list, { slot, value }) => withChosenSkills(list, slot, value, content.items), skillsHad);
	return {
		knownSpells,
		skillEntries,
		changes: {
			// New spells go on the end of the list; the ones before them stay in place.
			addedSpells: knownSpells.slice(had.length).map((k) => ({ ...ids(k), pickedFor: k.pickedFor?.featureId ?? null })),
			preparedSpells: knownSpells
				.slice(0, had.length)
				.filter((k, i) => k.isPrepared && !had[i].isPrepared)
				.map(ids),
			// Entries keep their order, so each one is compared with itself.
			skillsByHand: skillsHad.flatMap((e, i) => (e.proficiency && !skillEntries[i].proficiency ? [{ id: e.id, proficiency: e.proficiency }] : [])),
		},
	};
}

/**
 * The spells and skills without what a set of picks changed: spells it added
 * go, spells it prepared are unprepared, and skills and tools it raised go back to what
 * was set by hand (one set by hand again since then stays as it is). A spell
 * swapped for another one since goes too, whichever spell it is now.
 *
 * @param state - The play state now.
 * @param changes - What to take back; anything missing counts as nothing.
 * @returns The new spells and skill entries.
 */
export function withoutPicks(state: Pick<CharacterState, "knownSpells" | "skillEntries">, changes: Partial<StateChanges>): Pick<CharacterState, "knownSpells" | "skillEntries"> {
	const removed = changes.addedSpells ?? [];
	const swapped = new Set(state.knownSpells.flatMap((k) => (k.pickedFor?.first ? [spellKey({ ...k, contentId: k.pickedFor.first })] : [])));
	/**
	 * Whether these picks added an entry. A spell that was swapped is known by the one first picked, and by the
	 * feature it was picked for: the first one can be on the list again, learned the usual way. A record from before
	 * features were kept takes the swapped one then.
	 *
	 * @param k - The entry.
	 * @returns True when it goes.
	 */
	const added = (k: KnownSpellEntry) => {
		const key = spellKey({ ...k, contentId: k.pickedFor?.first ?? k.contentId });
		return removed.some((r) => spellKey(r) === key && (r.pickedFor === undefined ? !!k.pickedFor?.first || !swapped.has(key) : r.pickedFor === (k.pickedFor?.featureId ?? null)));
	};
	const unprepared = new Set((changes.preparedSpells ?? []).map(spellKey));
	const byHand = new Map((changes.skillsByHand ?? []).map((s) => [s.id, s.proficiency]));
	return {
		knownSpells: state.knownSpells.filter((k) => !added(k)).map((k) => (unprepared.has(spellKey(k)) ? { ...k, isPrepared: false } : k)),
		skillEntries: (state.skillEntries ?? []).map((e) => (!e.proficiency && byHand.has(e.id) ? { ...e, proficiency: byHand.get(e.id)! } : e)),
	};
}

/**
 * Reloads the open character (when it's this one) and Home's list, ignoring a failed reload.
 *
 * Side effects: reads the character and the list into the store.
 *
 * @param characterId - The character.
 * @returns Resolves when reloaded.
 */
export async function reloadCharacter(characterId: string): Promise<void> {
	const store = useCharacterStore.getState();
	try {
		if (store.activeCharacterId === characterId) await store.loadCharacter(characterId);
		await store.loadCharacterList();
	} catch {
		// The save stands; the sheet reloads the next time it opens.
	}
}
