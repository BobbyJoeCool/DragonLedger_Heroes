/**
 * Home screen rules: card colors, what each trading card says, searching and
 * sorting the characters, My order moves, and how many cards fit across.
 * Pure functions, no side effects.
 */

import { FIXED_COLORS } from "../theme/tokens";
import type { Character, CharacterClass } from "../types/character";

/** A card color swatch: its key, label and hex. */
export interface CardSwatch {
	key: keyof typeof FIXED_COLORS.cardFrames;
	label: string;
	hex: string;
}

/** The 8 card color swatches, in picker order. */
export const CARD_SWATCHES: CardSwatch[] = (Object.keys(FIXED_COLORS.cardFrames) as CardSwatch["key"][]).map((key) => ({
	key,
	label: key.charAt(0).toUpperCase() + key.slice(1),
	hex: FIXED_COLORS.cardFrames[key],
}));

/** A card with no color chosen is Crimson. */
export const DEFAULT_CARD_COLOR: string = FIXED_COLORS.cardFrames.crimson;

/** How Home lists the characters. */
export type HomeSort = "custom" | "name" | "level" | "updated";

/** The sort choices with their labels, in menu order. */
export const HOME_SORTS: { value: HomeSort; label: string }[] = [
	{ value: "custom", label: "My order" },
	{ value: "name", label: "Name" },
	{ value: "level", label: "Level" },
	{ value: "updated", label: "Last updated" },
];

/** Names of the content a card shows, looked up by id. */
export interface CardNames {
	/** Class names by class id. */
	classes: Record<string, string>;
	/** Subclass names by subclass id. */
	subclasses: Record<string, string>;
	/** Species names by race id. */
	races: Record<string, string>;
}

/** What one Home card says, top to bottom. */
export interface CardText {
	/** Total level (1 for a character with no classes yet). */
	level: number;
	/** Class id of the primary class (for the badge), or null. */
	primaryClassId: string | null;
	/** "Hill Dwarf • Ranger". */
	typeLine: string;
	/** Text box lines: "Ranger 5", subclass, multiclass, in order. */
	lines: string[];
	/** The tagline, or null. */
	tagline: string | null;
}

/**
 * Turns typed text into a #rrggbb color.
 *
 * @param text - "#1f4e8c", "1F4E8C", "#abc" or "abc" (spaces around are ignored).
 * @returns The lower-case #rrggbb hex, or null when it isn't a 3- or 6-digit hex color.
 */
export function normalizeHex(text: string): string | null {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
	if (!m) return null;
	const digits = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
	return `#${digits.toLowerCase()}`;
}

/**
 * The color a character's card is drawn in.
 *
 * @param character - The character.
 * @returns Its card color as #rrggbb, or Crimson when unset or not a valid hex.
 */
export function cardColorOf(character: Pick<Character, "details">): string {
	const raw = character.details?.cardColor;
	return (raw && normalizeHex(raw)) ?? DEFAULT_CARD_COLOR;
}

/**
 * Whether a character's card has the marble texture.
 *
 * @param character - The character.
 * @returns True unless it was switched off.
 */
export function cardMarbleOf(character: Pick<Character, "details">): boolean {
	return character.details?.cardMarble !== false;
}

/**
 * Picks a character's primary class: the highest level, the first added on a tie.
 *
 * @param classes - The character's classes.
 * @returns The primary class, or null with no classes.
 */
export function primaryClass(classes: CharacterClass[]): CharacterClass | null {
	let best: CharacterClass | null = null;
	for (const c of classes) {
		if (!best || c.level > best.level || (c.level === best.level && c.order < best.order)) best = c;
	}
	return best;
}

/**
 * Adds up a character's class levels.
 *
 * @param classes - The character's classes.
 * @returns The total level, at least 1.
 */
export function totalLevel(classes: CharacterClass[]): number {
	return Math.max(1, classes.reduce((sum, c) => sum + c.level, 0));
}

/**
 * Works out what a Home card says.
 *
 * @param character - The character.
 * @param names - Content names by id; a missing name falls back to the id's last word.
 * @returns The level, badge class, type line, text box lines and tagline. A character
 *   with no class gets "No class yet"; one with a single class gets "No multiclass".
 */
export function cardText(character: Pick<Character, "raceId" | "subraceId" | "classes" | "details">, names: CardNames): CardText {
	const primary = primaryClass(character.classes);
	/**
	 * A class's name.
	 *
	 * @param id - The class id.
	 * @returns Its name, or a readable form of the id.
	 */
	const className = (id: string) => names.classes[id] ?? fallbackName(id);
	const species = character.subraceId
		? names.races[character.subraceId] ?? names.races[character.raceId ?? ""]
		: character.raceId
			? names.races[character.raceId]
			: undefined;
	const lines: string[] = [];
	if (!primary) {
		lines.push("No class yet");
	} else {
		lines.push(`${className(primary.classId)} ${primary.level}`);
		const sub = primary.subclassId ? names.subclasses[primary.subclassId] ?? fallbackName(primary.subclassId) : null;
		lines.push(sub ?? "No subclass yet");
		const others = [...character.classes].filter((c) => c.id !== primary.id).sort((a, b) => a.order - b.order);
		lines.push(others.length ? others.map((c) => `+ ${className(c.classId)} ${c.level}`).join(", ") : "No multiclass");
	}
	const typeParts = [species, primary ? className(primary.classId) : null].filter((p): p is string => !!p);
	return {
		level: totalLevel(character.classes),
		primaryClassId: primary?.classId ?? null,
		typeLine: typeParts.length ? typeParts.join(" • ") : "Adventurer",
		lines,
		tagline: character.details?.tagline?.trim() || null,
	};
}

/**
 * A readable name from a content id when its row can't be found.
 *
 * @param id - A content id such as "srd-2024_hill-dwarf".
 * @returns Its last part in title case ("Hill Dwarf").
 */
export function fallbackName(id: string): string {
	const last = id.split(/[_:/]/).pop() ?? id;
	return last
		.split("-")
		.filter(Boolean)
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(" ");
}

/**
 * The name banner's font size: names over 15 characters drop to 15 px and wrap.
 *
 * @param name - The character's name.
 * @returns 15 for long names, 20 otherwise.
 */
export function nameFontSize(name: string): number {
	return name.length > 15 ? 15 : 20;
}

/**
 * Keeps the characters whose name, species or class contains the search text.
 *
 * @param characters - The characters.
 * @param query - Search text (case and surrounding spaces ignored; empty keeps all).
 * @param names - Content names, so "dwarf" or "ranger" match too.
 * @returns The matching characters, in the same order.
 */
export function searchCharacters(characters: Character[], query: string, names: CardNames): Character[] {
	const q = query.trim().toLowerCase();
	if (!q) return characters;
	return characters.filter((c) => {
		const t = cardText(c, names);
		return [c.name, t.typeLine, ...t.lines].some((s) => s.toLowerCase().includes(q));
	});
}

/**
 * Sorts the characters for Home.
 *
 * @param characters - The characters (not changed).
 * @param sort - My order (sortOrder), Name (A–Z), Level (highest first) or Last updated (newest first).
 *   Ties fall back to My order.
 * @returns A new sorted list.
 */
export function sortCharacters(characters: Character[], sort: HomeSort): Character[] {
	/**
	 * Compares two characters by My order, then creation time.
	 *
	 * @param a - First character.
	 * @param b - Second character.
	 * @returns Negative when a comes first.
	 */
	const byOrder = (a: Character, b: Character) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt;
	const compare: Record<HomeSort, (a: Character, b: Character) => number> = {
		custom: byOrder,
		name: (a, b) => a.name.localeCompare(b.name) || byOrder(a, b),
		level: (a, b) => totalLevel(b.classes) - totalLevel(a.classes) || byOrder(a, b),
		updated: (a, b) => b.updatedAt - a.updatedAt || byOrder(a, b),
	};
	return [...characters].sort(compare[sort]);
}

/**
 * Moves one character a step earlier or later in My order.
 *
 * @param ids - Character ids in My order.
 * @param id - The character to move.
 * @param delta - -1 for earlier, 1 for later.
 * @returns The new order; the same order when the id is missing or already at that end.
 */
export function moveInOrder(ids: string[], id: string, delta: -1 | 1): string[] {
	const from = ids.indexOf(id);
	const to = from + delta;
	if (from < 0 || to < 0 || to >= ids.length) return ids;
	const next = [...ids];
	[next[from], next[to]] = [next[to], next[from]];
	return next;
}

/**
 * How many cards fit across Home.
 *
 * @param width - Window width in points.
 * @param height - Window height in points.
 * @returns 4 on a tablet in landscape, 3 on a tablet in portrait, 2 on a phone.
 */
export function gridColumns(width: number, height: number): number {
	const shortSide = Math.min(width, height);
	if (shortSide < 600) return 2;
	return width > height ? 4 : 3;
}
