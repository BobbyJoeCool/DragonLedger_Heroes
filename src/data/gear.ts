/**
 * What a character has on them that changes their numbers besides their
 * features: the items they carry, the spells active on them and the conditions
 * they have, with the rows their effects are read from (engine/itemEffects,
 * engine/spellEffects, engine/conditionEffects).
 */

import { getAll, getByIds } from "../db/contentDb";
import { activeSpellsOf } from "../engine/activeSpells";
import type { ActiveSpell, CharacterState, ConditionEntry, InventoryEntry } from "../types/character";
import type { ConditionRows } from "../engine/conditionEffects";
import type { ContentCondition, ContentItem, ContentSpell } from "../types/content";

/** A character's inventory, active spells and conditions, with their rows by content id. */
export interface Gear {
	inventory: readonly InventoryEntry[];
	items: Record<string, ContentItem>;
	activeSpells: readonly ActiveSpell[];
	spells: Record<string, ContentSpell>;
	conditions: readonly ConditionEntry[];
	/** Every condition row, since one condition can bring another (Paralyzed: Incapacitated). */
	conditionRows: ConditionRows;
}

/** Nothing, for the scores a character has by themselves: an increase stops at 20 for those, not for the Strength a belt gives. */
export const NO_GEAR: Gear = { inventory: [], items: {}, activeSpells: [], spells: {}, conditions: [], conditionRows: {} };

/**
 * Reads content rows by id.
 *
 * Side effect: reads the content tables.
 *
 * @param table - The content table.
 * @param ids - The ids; repeats are read once.
 * @param strict - For a save that uses the numbers: a failed read stops it.
 * @returns The rows by id; none when they can't be read, so the sheet still opens with the numbers it has.
 * @throws When the rows can't be read and strict is set.
 */
async function rowsById<T extends { id: string }>(table: "contentItems" | "contentSpells", ids: string[], strict: boolean): Promise<Record<string, T>> {
	try {
		return Object.fromEntries((await getByIds<T>(table, [...new Set(ids)])).map((row) => [row.id, row]));
	} catch (e) {
		if (strict) throw e;
		return {};
	}
}

/**
 * Reads the rows of the items in an inventory. Custom items have no row; their details are on the entry.
 *
 * Side effect: reads the content tables.
 *
 * @param inventory - The entries.
 * @param strict - For a save that uses the numbers: a failed read stops it.
 * @returns The rows by content id.
 * @throws When the rows can't be read and strict is set.
 */
export function loadItemRows(inventory: readonly InventoryEntry[], strict = false): Promise<Record<string, ContentItem>> {
	return rowsById<ContentItem>("contentItems", inventory.flatMap((e) => (e.custom ? [] : [e.itemContentId])), strict);
}

/**
 * Reads the rows of active spells.
 *
 * Side effect: reads the content tables.
 *
 * @param spells - The active spells.
 * @param strict - For a save that uses the numbers: a failed read stops it.
 * @returns The rows by content id.
 * @throws When the rows can't be read and strict is set.
 */
export function loadSpellRows(spells: readonly ActiveSpell[], strict = false): Promise<Record<string, ContentSpell>> {
	return spells.length ? rowsById<ContentSpell>("contentSpells", spells.map((s) => s.spellId), strict) : Promise.resolve({});
}

/**
 * Reads every condition row, also deleted ones a character may still have. There are few, and one that's added in play then has its text at once.
 *
 * Side effect: reads the content tables.
 *
 * @param strict - For a save that uses the numbers: a failed read stops it.
 * @returns The rows by content id; none when they can't be read (the rules' own conditions still work then).
 * @throws When the rows can't be read and strict is set.
 */
export async function loadConditionRows(strict = false): Promise<ConditionRows> {
	try {
		return Object.fromEntries((await getAll<ContentCondition>("contentConditions", { withDeleted: true })).map((row) => [row.id, row]));
	} catch (e) {
		if (strict) throw e;
		return {};
	}
}

/**
 * What a character read from the database has on them, with the rows.
 *
 * Side effect: reads the content tables.
 *
 * @param state - The character's state.
 * @param strict - For a save that uses the numbers: a failed read stops it.
 * @returns The inventory, active spells, conditions and their rows.
 * @throws When the rows can't be read and strict is set.
 */
export async function loadGear(state: Pick<CharacterState, "inventory" | "activeSpells" | "conditions">, strict = false): Promise<Gear> {
	const activeSpells = activeSpellsOf(state);
	const [items, spells, conditionRows] = await Promise.all([loadItemRows(state.inventory, strict), loadSpellRows(activeSpells, strict), loadConditionRows(strict)]);
	return { inventory: state.inventory, items, activeSpells, spells, conditions: state.conditions ?? [], conditionRows };
}
