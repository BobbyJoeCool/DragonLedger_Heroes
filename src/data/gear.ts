/**
 * What a character has on them that changes their numbers besides their
 * features: the items they carry and the spells active on them, with the rows
 * their effects are read from (engine/itemEffects, engine/spellEffects).
 */

import { getByIds } from "../db/contentDb";
import { activeSpellsOf } from "../engine/activeSpells";
import type { ActiveSpell, CharacterState, InventoryEntry } from "../types/character";
import type { ContentItem, ContentSpell } from "../types/content";

/** A character's inventory and active spells, with their rows by content id. */
export interface Gear {
	inventory: readonly InventoryEntry[];
	items: Record<string, ContentItem>;
	activeSpells: readonly ActiveSpell[];
	spells: Record<string, ContentSpell>;
}

/** Nothing, for the scores a character has by themselves: an increase stops at 20 for those, not for the Strength a belt gives. */
export const NO_GEAR: Gear = { inventory: [], items: {}, activeSpells: [], spells: {} };

/**
 * Reads content rows by id.
 *
 * Side effect: reads the content tables.
 *
 * @param table - The content table.
 * @param ids - The ids; repeats are read once.
 * @returns The rows by id; none when they can't be read, so the sheet still opens with the numbers it has.
 */
async function rowsById<T extends { id: string }>(table: "contentItems" | "contentSpells", ids: string[]): Promise<Record<string, T>> {
	try {
		return Object.fromEntries((await getByIds<T>(table, [...new Set(ids)])).map((row) => [row.id, row]));
	} catch {
		return {};
	}
}

/**
 * Reads the rows of the items in an inventory. Custom items have no row; their details are on the entry.
 *
 * Side effect: reads the content tables.
 *
 * @param inventory - The entries.
 * @returns The rows by content id.
 */
export function loadItemRows(inventory: readonly InventoryEntry[]): Promise<Record<string, ContentItem>> {
	return rowsById<ContentItem>("contentItems", inventory.flatMap((e) => (e.custom ? [] : [e.itemContentId])));
}

/**
 * Reads the rows of active spells.
 *
 * Side effect: reads the content tables.
 *
 * @param spells - The active spells.
 * @returns The rows by content id.
 */
export function loadSpellRows(spells: readonly ActiveSpell[]): Promise<Record<string, ContentSpell>> {
	return spells.length ? rowsById<ContentSpell>("contentSpells", spells.map((s) => s.spellId)) : Promise.resolve({});
}

/**
 * What a character read from the database has on them, with the rows.
 *
 * Side effect: reads the content tables.
 *
 * @param state - The character's state.
 * @returns The inventory, active spells and their rows.
 */
export async function loadGear(state: Pick<CharacterState, "inventory" | "activeSpells">): Promise<Gear> {
	const activeSpells = activeSpellsOf(state);
	const [items, spells] = await Promise.all([loadItemRows(state.inventory), loadSpellRows(activeSpells)]);
	return { inventory: state.inventory, items, activeSpells, spells };
}
