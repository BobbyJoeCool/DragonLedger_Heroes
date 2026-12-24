/**
 * Which class's spell list the Character Builder and Level up pick spells
 * from. A class starts on its own list; one without a list of its own (a
 * custom "Warlock 2024", say) starts on the list with the closest name, or on
 * all spells. The player can switch, and the choice is remembered per
 * character. Pure functions, no side effects.
 */

import { onClassList } from "./spellbook";
import type { ContentClass, ContentSpell } from "../types/content";

/** The list id that stands for every spell, whatever its classes. */
export const ALL_SPELLS = "all";

/** The spell list picked for each class, by class id: another class's id, or {@link ALL_SPELLS}. */
export type SpellLists = Record<string, string>;

/** One spell list to pick from. */
export interface SpellListOption {
	/** A class id, or {@link ALL_SPELLS}. */
	id: string;
	/** The class's name, or "All spells". */
	label: string;
	/** Why this one comes first ("This class's list", "Closest match"), or undefined. */
	note?: string;
}

/** The parts of the content the lists are read from. */
export interface SpellListContent {
	classes: Pick<ContentClass, "id" | "name">[];
	spells: ContentSpell[];
}

/**
 * A name as lowercase words with a space on both sides, so whole words can be
 * found in it (" warlock " is in " warlock 2024 ", but not in " warlocks ").
 *
 * @param name - The name.
 * @returns The words.
 */
function paddedWords(name: string): string {
	return ` ${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

/**
 * The class whose name is closest to another's: one whose whole name is part
 * of it ("Warlock" for "Warlock 2024"), else one it is part of. The longest
 * such name wins, since it says the most.
 *
 * @param name - The name to match.
 * @param classes - The classes to choose from.
 * @returns The closest class, or null when no name is close.
 */
function closestClass<T extends Pick<ContentClass, "name">>(name: string, classes: T[]): T | null {
	const wanted = paddedWords(name);
	// A name without letters or digits would be "part of" every other name.
	if (!wanted.trim()) return null;
	const usable = classes.filter((c) => paddedWords(c.name).trim()).sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name));
	return usable.find((c) => wanted.includes(paddedWords(c.name))) ?? usable.find((c) => paddedWords(c.name).includes(wanted)) ?? null;
}

/**
 * The spell lists a class can pick from: the one it starts on first, then the
 * other classes that have spells by name, then all spells.
 *
 * @param classId - The class picking spells.
 * @param content - The classes and spells.
 * @returns The lists; the first is the class's default.
 */
export function spellListOptions(classId: string, content: SpellListContent): SpellListOption[] {
	const withSpells = content.classes.filter((c) => content.spells.some((s) => onClassList(s, c.id))).sort((a, b) => a.name.localeCompare(b.name));
	const own = withSpells.find((c) => c.id === classId);
	const first = own ?? closestClass(content.classes.find((c) => c.id === classId)?.name ?? "", withSpells);
	const all: SpellListOption = { id: ALL_SPELLS, label: "All spells" };
	const others = withSpells.filter((c) => c !== first).map((c) => ({ id: c.id, label: c.name }));
	if (!first) return [all, ...others];
	return [{ id: first.id, label: first.name, note: own ? "This class's list" : "Closest match" }, ...others, all];
}

/**
 * The spell list a class uses: the remembered one while it can still be
 * picked (its source may have been switched off), else the class's default.
 *
 * @param classId - The class picking spells.
 * @param content - The classes and spells.
 * @param saved - The lists picked before, by class id.
 * @returns The list in use.
 */
export function currentSpellList(classId: string, content: SpellListContent, saved: SpellLists | undefined): SpellListOption {
	const options = spellListOptions(classId, content);
	return options.find((o) => o.id === saved?.[classId]) ?? options[0];
}

/**
 * Tells whether a spell is on a list.
 *
 * @param spell - The spell.
 * @param listId - A class id, or {@link ALL_SPELLS}.
 * @returns True when it is.
 */
export function onSpellList(spell: ContentSpell, listId: string): boolean {
	return listId === ALL_SPELLS || onClassList(spell, listId);
}

/**
 * Reads saved spell lists from data that may be damaged or written by hand (an imported file).
 *
 * @param raw - The saved value.
 * @returns The entries that are text, or undefined when there are none.
 */
export function readSpellLists(raw: unknown): SpellLists | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const entries = Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string");
	return entries.length ? Object.fromEntries(entries) : undefined;
}
