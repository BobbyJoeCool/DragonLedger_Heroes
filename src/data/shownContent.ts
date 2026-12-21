/**
 * Content reads that respect the Settings source switches: a source switched
 * off is hidden in pickers, the Compendium and the builder. What characters
 * already have is never filtered.
 */

import { getAll, type ContentTableName } from "../db/contentDb";
import { useSettingsStore } from "../store/settingsStore";
import { filterBySources } from "../engine/compendium";

/**
 * Keeps the rows whose source is switched on right now.
 *
 * @param rows - Content rows.
 * @returns The rows shown (all of them before settings load).
 */
export function shownRows<T extends { sourceId: string }>(rows: readonly T[]): T[] {
	return filterBySources(rows, useSettingsStore.getState().settings?.contentSources);
}

/**
 * Keeps the rows whose source is switched on, plus any the character already
 * has (so a class can still be leveled after its source is switched off).
 *
 * @param rows - Content rows.
 * @param ownedIds - Ids of rows the character already has.
 * @returns The rows shown, in the same order.
 */
export function shownOrOwned<T extends { id: string; sourceId: string }>(rows: readonly T[], ownedIds: readonly string[]): T[] {
	const shown = new Set(shownRows(rows).map((r) => r.id));
	return rows.filter((r) => shown.has(r.id) || ownedIds.includes(r.id));
}

/**
 * Reads a content table, leaving out sources that are switched off.
 *
 * Side effect: reads the database.
 *
 * @param table - The table.
 * @returns The rows shown.
 */
export async function getAllShown<T extends { sourceId: string }>(table: ContentTableName): Promise<T[]> {
	return shownRows(await getAll<T>(table));
}

/**
 * Reads every row of a content table, keeping those whose source is switched
 * on, and says how many rows the table has in all (0 means nothing has been
 * downloaded yet, rather than everything being switched off).
 *
 * Side effect: reads the database.
 *
 * @param table - The table.
 * @returns The rows shown, and the table's row count before filtering.
 */
export async function getAllShownWithTotal<T extends { sourceId: string }>(table: ContentTableName): Promise<{ rows: T[]; total: number }> {
	const all = await getAll<T>(table);
	return { rows: shownRows(all), total: all.length };
}
