/**
 * The type line under an item's name in the Inventory pane
 * ("Heavy armor · AC 18 · not worn", "Potion · tap to drink").
 */

import { actionVerb, healingRoll, typeName } from "../../engine/inventory";
import { isBodyArmor, isShield, isWeapon } from "../../engine/sheetStats";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";

/**
 * Builds an item's type line.
 *
 * @param entry - The inventory entry.
 * @param item - Its item, or null.
 * @returns The line, or null when there's nothing to say.
 */
export function itemSubLine(entry: InventoryEntry, item: ContentItem | null): string | null {
	if (!item) return null;
	const parts: string[] = [];
	if (isShield(item)) parts.push(`Shield · +${item.baseAc ?? 2} AC`);
	else if (isBodyArmor(item)) {
		parts.push(`${typeName(item.armorType ?? "")} armor · AC ${item.baseAc}`);
		if (item.stealthDisadvantage) parts.push("Stealth disadvantage");
	} else if (isWeapon(item)) parts.push([typeName(item.type), item.damageDice, item.damageType].filter(Boolean).join(" "));
	else parts.push(typeName(item.type));
	if (item.requiresAttunement && !entry.attuned) parts.push("requires attunement");
	if ((isBodyArmor(item) || isShield(item)) && !entry.equipped) parts.push("not worn");
	if (isWeapon(item) && entry.equipped) parts.push("equipped");
	if (entry.charges) parts.push(`${entry.charges.current}/${entry.charges.max} charges`);
	if (healingRoll(item)) parts.push(`tap to ${actionVerb(item).toLowerCase()}`);
	return parts.join(" · ");
}
