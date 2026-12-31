/**
 * The items a character has, with the rows their effects are read from
 * (engine/itemEffects).
 */

import { getByIds } from "../db/contentDb";
import type { InventoryEntry } from "../types/character";
import type { ContentItem } from "../types/content";

/** A character's inventory and the rows of its items, by content id. */
export interface Gear {
	inventory: readonly InventoryEntry[];
	items: Record<string, ContentItem>;
}

/** No items, for the scores a character has by themselves: an increase stops at 20 for those, not for the Strength a belt gives. */
export const NO_GEAR: Gear = { inventory: [], items: {} };

/**
 * Reads the rows of the items in an inventory. Custom items have no row; their details are on the entry.
 *
 * Side effect: reads the content tables.
 *
 * @param inventory - The entries.
 * @returns The rows by content id; none when they can't be read, so the sheet still opens with the numbers it has.
 */
export async function loadItemRows(inventory: readonly InventoryEntry[]): Promise<Record<string, ContentItem>> {
	const ids = [...new Set(inventory.flatMap((e) => (e.custom ? [] : [e.itemContentId])))];
	try {
		return Object.fromEntries((await getByIds<ContentItem>("contentItems", ids)).map((row) => [row.id, row]));
	} catch {
		return {};
	}
}

/**
 * An inventory with its rows, for a character read from the database.
 *
 * Side effect: reads the content tables.
 *
 * @param inventory - The character's inventory.
 * @returns The inventory and its rows.
 */
export async function loadGear(inventory: readonly InventoryEntry[]): Promise<Gear> {
	return { inventory, items: await loadItemRows(inventory) };
}
