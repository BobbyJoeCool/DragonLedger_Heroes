/** Items the starting equipment tests share, named as the SRD content names them. */

import type { ContentItem } from "../../types/content";

/**
 * An item row.
 *
 * @param name - Its name; the id is the name in lower case with dashes.
 * @param extra - Other fields.
 * @returns The row.
 */
export function item(name: string, extra: Partial<ContentItem> = {}): ContentItem {
	return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""), name, type: "gear", rarity: null, requiresAttunement: null, extraData: null, weaponProperties: null, ...extra } as ContentItem;
}

/**
 * A weapon row.
 *
 * @param name - Its name.
 * @param simple - Whether it's a simple weapon.
 * @param ranged - Whether it uses ammunition.
 * @param rarity - Its rarity, for a magic weapon.
 * @returns The row.
 */
function weapon(name: string, simple: boolean, ranged = false, rarity: string | null = null): ContentItem {
	return item(name, { type: "weapon", damageDice: "1d6", rarity, extraData: JSON.stringify({ isSimple: simple }), weaponProperties: JSON.stringify(ranged ? [{ property: { name: "Ammunition" } }] : []) });
}

/** Weapons, armor, ammunition, focuses and tools. */
export const EQUIPMENT_ITEMS: ContentItem[] = [
	weapon("Greataxe", false),
	weapon("Longsword", false),
	weapon("Longbow", false, true),
	weapon("Handaxe", true),
	weapon("Javelin", true),
	weapon("Dagger", true),
	weapon("Dart", true),
	weapon("Spear", true),
	weapon("Shortbow", true, true),
	weapon("Vicious Longsword", false, false, "rare"),
	// Filed under weapons by Open5e, without damage.
	item("Net", { type: "weapon", extraData: '{"size":"tiny"}' }),
	item("Shield", { type: "armor" }),
	item("Leather Armor", { type: "armor" }),
	item("Arrows (20)"),
	item("Bolts (20)"),
	item("Quiver"),
	item("Pouch"),
	item("Block and Tackle"),
	item("Explorer's Pack"),
	item("Clothes, Traveler's"),
	item("Holy Symbol, Amulet"),
	item("Holy Symbol, Emblem"),
	item("Holy Symbol, Reliquary"),
	item("Druidic Focus, Wooden Staff"),
	item("Druidic Focus, Yew Wand"),
	item("Musical Instrument, Flute"),
	item("Musical Instrument, Lute"),
	item("Gaming Set, Dice"),
	item("Gaming Set, Playing Cards"),
	item("Smith's Tools (20 GP)"),
	item("Cook's Utensils (1 GP)"),
	item("Thieves' Tools"),
];
