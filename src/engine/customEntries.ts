/**
 * The rules for custom entries: content the player writes, kept in the same
 * tables as the SRD's. Says which kinds can be written in the app, which
 * entries are the player's own, and how copying and deleting are worded.
 * Each kind is added to {@link CUSTOM_KINDS} when its form is ready.
 * Pure functions, no side effects.
 */

import type { CompendiumCategory } from "../types/character";

/** The content source every entry written in the app belongs to (the "Homebrew" switch covers it). */
export const CUSTOM_SOURCE_ID = "homebrew";

/** A kind of entry the player can write. Stored in customEntries.kind. */
export type CustomKind = "condition";

/** A whole entry as a character's file carries it, so another device can add it. */
export interface EntryDefinition {
	kind: CustomKind;
	/** Its id, the same on every device. */
	id: string;
	/** When it was deleted from the Compendium (ms), or null. */
	deletedAt: number | null;
	/** Its content's columns, without id and source. */
	fields: Record<string, string | number | null>;
}

/** What the app says about a kind. */
export interface CustomKindInfo {
	kind: CustomKind;
	/** The Compendium category its entries are listed in. */
	category: CompendiumCategory;
	/** Its name, as in "New condition". */
	label: string;
	/** One line about it, for the kind picker. */
	about: string;
}

/** The kinds that can be written, in the kind picker's order. */
export const CUSTOM_KINDS: readonly CustomKindInfo[] = [{ kind: "condition", category: "conditions", label: "Condition", about: "A name and what it does to a character" }];

/**
 * What the app says about a kind.
 *
 * @param kind - The kind.
 * @returns Its details.
 */
export function customKindInfo(kind: CustomKind): CustomKindInfo {
	return CUSTOM_KINDS.find((k) => k.kind === kind) ?? CUSTOM_KINDS[0];
}

/**
 * The kind of entry written in a Compendium category.
 *
 * @param category - The category.
 * @returns The kind, or null when the app has no form for it (yet).
 */
export function customKindOf(category: CompendiumCategory): CustomKindInfo | null {
	return CUSTOM_KINDS.find((k) => k.category === category) ?? null;
}

/**
 * Whether the player wrote an entry in the app, so it can be edited and deleted.
 *
 * @param entry - The entry or its row.
 * @returns True for the player's own.
 */
export function isOwnEntry(entry: { sourceId: string }): boolean {
	return entry.sourceId === CUSTOM_SOURCE_ID;
}

/**
 * The name a copy starts with.
 *
 * @param name - The original's name.
 * @returns "Poisoned (copy)"; a copy of a copy keeps the one "(copy)".
 */
export function copyName(name: string): string {
	return `${name.replace(/ \(copy\)$/, "")} (copy)`;
}

/**
 * Names as a sentence lists them.
 *
 * @param names - The names.
 * @returns "Drake", "Drake and Mira" or "Drake, Mira and Theron".
 */
export function listNames(names: readonly string[]): string {
	if (names.length < 2) return names[0] ?? "";
	return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * What deleting an entry does, for the question before it.
 *
 * @param users - The names of the characters who have it.
 * @returns The text.
 */
export function deleteText(users: readonly string[]): string {
	if (!users.length) return "No character has it, so it's gone for good.";
	const [have, sheets] = users.length === 1 ? ["has", "That sheet keeps"] : ["have", "Those sheets keep"];
	return `${listNames(users)} ${have} it. ${sheets} it, and it works as before, but it says “Deleted from the Compendium”. It can be put back from there.`;
}
