/**
 * Free casts: casts of a spell that don't spend a slot and come back on a long rest.
 * One spell can have several, each from a different feature ("Favored Enemy", "Fey Touched"),
 * and each is counted on its own.
 *
 * Older characters, undo entries and exports have a single `{ used, max }` without a name;
 * {@link toFreeCasts} reads both forms. Pure functions.
 */

import type { FreeCasts, KnownSpellEntry } from "../types/character";

/**
 * Reads free casts in either saved form.
 *
 * @param value - A list of them, one without a name (the older form), or anything else.
 * @returns The usable ones, or undefined when there are none.
 */
export function toFreeCasts(value: unknown): FreeCasts[] | undefined {
	const rows: unknown[] = Array.isArray(value) ? value : [value];
	const out = rows.flatMap((row): FreeCasts[] => {
		const { name, used, max } = (row ?? {}) as Record<string, unknown>;
		if (typeof max !== "number" || !Number.isFinite(max) || max < 1) return [];
		const most = Math.trunc(max);
		const spent = typeof used === "number" && Number.isFinite(used) ? Math.trunc(used) : 0;
		return [{ ...(typeof name === "string" && name ? { name } : {}), used: Math.min(most, Math.max(0, spent)), max: most }];
	});
	return out.length ? out : undefined;
}

/**
 * Brings saved known spells up to today's form of free casts.
 *
 * @param known - The spells as saved.
 * @returns The spells; ones without free casts are unchanged.
 */
export function withFreeCastLists(known: KnownSpellEntry[]): KnownSpellEntry[] {
	return known.map((k) => {
		if (!k.freeCasts) return k;
		const { freeCasts, ...rest } = k;
		const list = toFreeCasts(freeCasts);
		return list ? { ...rest, freeCasts: list } : rest;
	});
}

/**
 * Adds free casts to a spell's list. Ones with the same name (or both without) are counted together.
 *
 * @param had - The spell's free casts so far.
 * @param more - The ones to add.
 * @returns A new list, or undefined when both are empty.
 */
export function addFreeCasts(had: FreeCasts[] | undefined, more: FreeCasts[] | undefined): FreeCasts[] | undefined {
	const out = [...(had ?? [])];
	for (const casts of more ?? []) {
		const at = out.findIndex((c) => c.name === casts.name);
		if (at < 0) out.push(casts);
		else out[at] = { ...out[at], used: out[at].used + casts.used, max: out[at].max + casts.max };
	}
	return out.length ? out : undefined;
}

/**
 * Whether two known-spell entries are the same spell from the same source, so
 * a list re-read from the store still matches the entry it was built from.
 *
 * @param a - An entry in the current list.
 * @param b - The other entry, or null.
 * @returns True when they name the same spell, source kind, class and feat.
 */
export function sameEntry(a: KnownSpellEntry, b: KnownSpellEntry | null): boolean {
	return (
		!!b &&
		a.contentId === b.contentId &&
		a.source === b.source &&
		(a.sourceClassId ?? null) === (b.sourceClassId ?? null) &&
		(a.sourceName ?? null) === (b.sourceName ?? null)
	);
}

/**
 * Sets how many of one of a spell's free casts are used.
 *
 * @param known - Current known spells.
 * @param entry - The spell's entry.
 * @param index - Which of its free casts.
 * @param used - Uses spent (clamped to 0…max).
 * @returns The new known spells (the same list when the entry or its free casts are gone).
 */
export function setFreeCastsUsed(known: KnownSpellEntry[], entry: KnownSpellEntry, index: number, used: number): KnownSpellEntry[] {
	if (!known.some((k) => sameEntry(k, entry) && k.freeCasts?.[index])) return known;
	return known.map((k) =>
		sameEntry(k, entry) ? { ...k, freeCasts: k.freeCasts?.map((c, i) => (i === index ? { ...c, used: Math.max(0, Math.min(c.max, used)) } : c)) } : k,
	);
}

/**
 * Gives back every free cast (long rest).
 *
 * @param known - Current known spells.
 * @returns The new known spells, and whether any were used.
 */
export function recoverFreeCasts(known: KnownSpellEntry[]): { known: KnownSpellEntry[]; changed: boolean } {
	let changed = false;
	const next = known.map((k) => {
		if (!k.freeCasts?.some((c) => c.used)) return k;
		changed = true;
		return { ...k, freeCasts: k.freeCasts.map((c) => (c.used ? { ...c, used: 0 } : c)) };
	});
	return { known: next, changed };
}
