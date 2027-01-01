/**
 * Inventory rules for the Inventory pane (2024): item lookup (content or
 * custom), the load and carrying limits, containers and their capacity,
 * the pane's sections, item actions (wear, move, split, attune, quantity,
 * delete, sell), adding items and unpacking packs, and healing items.
 *
 * Pure functions, no side effects (except fresh ids for new entries).
 */

import { newId } from "../utils/uuid";
import type { InventoryEntry, Loadout, NumberOverrides, Purse, RestType } from "../types/character";
import type { ContentItem } from "../types/content";
import { numberKeys } from "./byHand";
import { coinWeight, costToCp } from "./money";
import { isBodyArmor, isShield, isWeapon } from "./sheetStats";

/** The most items a character can be attuned to (2024). */
export const DEFAULT_ATTUNEMENT_CAP = 3;

/** The itemContentId of a custom item. */
export const CUSTOM_ITEM_ID = "custom";

// ─── Items ──────────────────────────────────────────────────────────────────

/**
 * The item an entry is: its content row, or one built from a custom item.
 *
 * @param entry - The inventory entry.
 * @param items - Content rows by id.
 * @returns The item, or null when its content row isn't loaded.
 */
export function itemFor(entry: InventoryEntry, items: Record<string, ContentItem>): ContentItem | null {
	if (entry.custom) {
		const c = entry.custom;
		return {
			id: CUSTOM_ITEM_ID,
			sourceId: "custom",
			name: entry.customName ?? "Custom item",
			type: c.type,
			weight: c.weight,
			cost: (c.costCp / 100).toFixed(2),
			featureIds: null,
			actionIds: null,
			damageDice: null,
			damageType: null,
			weaponProperties: null,
			weaponRange: null,
			baseAc: null,
			armorType: null,
			stealthDisadvantage: null,
			maxDexBonus: null,
			requiresAttunement: null,
			charges: null,
			rechargeOn: null,
			rarity: null,
			description: c.description,
			extraData: null,
		};
	}
	return items[entry.itemContentId] ?? null;
}

/**
 * An entry's display name.
 *
 * @param entry - The inventory entry.
 * @param item - Its item, or null.
 * @returns The custom name, the item's name, or "Unknown item".
 */
export function itemName(entry: InventoryEntry, item: ContentItem | null): string {
	return entry.customName ?? item?.name ?? "Unknown item";
}

/**
 * Writes an item type as words ("adventuring-gear" → "Adventuring gear").
 *
 * @param type - The stored type.
 * @returns The words.
 */
export function typeName(type: string): string {
	const words = type.replace(/[-_]/g, " ").trim();
	return words ? words[0].toUpperCase() + words.slice(1) : "Item";
}

/**
 * The value of one of an entry's items.
 *
 * @param entry - The inventory entry.
 * @param item - Its item, or null.
 * @returns Value in copper pieces.
 */
export function itemValueCp(entry: InventoryEntry, item: ContentItem | null): number {
	if (entry.custom) return entry.custom.costCp;
	return costToCp(item?.cost);
}

// ─── Containers ─────────────────────────────────────────────────────────────

/** What a container holds. */
export interface ContainerInfo {
	/** Pounds it holds. */
	capacity: number;
	/** Its contents don't count toward the load (Bag of Holding). */
	contentsWeightless: boolean;
	/** Weight of the container itself, in pounds. */
	selfWeight: number;
}

/**
 * Whether an item is a container, and what it holds. Content items say so in
 * their text ("holds up to 30 pounds"); a Bag of Holding also weighs a set
 * amount "regardless of its contents", which then don't count.
 *
 * @param entry - The inventory entry.
 * @param item - Its item, or null.
 * @returns The container's details, or null for other items.
 */
export function containerInfo(entry: InventoryEntry, item: ContentItem | null): ContainerInfo | null {
	if (entry.custom) {
		if (!entry.custom.capacity) return null;
		return { capacity: entry.custom.capacity, contentsWeightless: !!entry.custom.contentsWeightless, selfWeight: entry.custom.weight };
	}
	const text = item?.description ?? "";
	const holds = /\bholds? up to ([\d,.]+) pounds/i.exec(text);
	if (!item || !holds) return null;
	const weightless = /regardless of its contents/i.test(text);
	const weighs = /\bweighs ([\d.]+) pounds/i.exec(text);
	return {
		capacity: Number(holds[1].replace(/,/g, "")),
		contentsWeightless: weightless,
		selfWeight: item.weight > 0 ? item.weight : weighs ? Number(weighs[1]) : 0,
	};
}

/**
 * The weight of one of an entry's items (a Bag of Holding's own set weight).
 *
 * @param entry - The inventory entry.
 * @param item - Its item, or null.
 * @returns Pounds.
 */
export function unitWeight(entry: InventoryEntry, item: ContentItem | null): number {
	return containerInfo(entry, item)?.selfWeight ?? item?.weight ?? 0;
}

/**
 * The entries directly inside a container.
 *
 * @param inventory - The inventory.
 * @param containerId - The container's entry id.
 * @returns Its contents.
 */
export function contentsOf(inventory: InventoryEntry[], containerId: string): InventoryEntry[] {
	return inventory.filter((e) => e.containerId === containerId);
}

/**
 * The weight of everything inside a container (nested containers with their contents).
 *
 * @param inventory - The inventory.
 * @param containerId - The container's entry id.
 * @param items - Content rows by id.
 * @returns Pounds, whether or not the contents count toward the load.
 */
export function contentsWeight(inventory: InventoryEntry[], containerId: string, items: Record<string, ContentItem>): number {
	return contentsOf(inventory, containerId).reduce((sum, e) => sum + entryLoad(inventory, e, items, new Set([containerId])), 0);
}

/**
 * The load an entry adds: its items, plus its contents when it's a container whose contents count.
 *
 * @param inventory - The inventory.
 * @param entry - The entry.
 * @param items - Content rows by id.
 * @param seen - Containers already counted (guards against a loop).
 * @returns Pounds.
 */
function entryLoad(inventory: InventoryEntry[], entry: InventoryEntry, items: Record<string, ContentItem>, seen: Set<string>): number {
	const item = itemFor(entry, items);
	let load = unitWeight(entry, item) * entry.quantity;
	const info = containerInfo(entry, item);
	if (info && !info.contentsWeightless && !seen.has(entry.id)) {
		const next = new Set(seen).add(entry.id);
		for (const e of contentsOf(inventory, entry.id)) load += entryLoad(inventory, e, items, next);
	}
	return load;
}

/**
 * Whether an entry is in a container that's still in the inventory.
 *
 * @param inventory - The inventory.
 * @param entry - The entry.
 * @returns True when its container exists.
 */
export function isContained(inventory: InventoryEntry[], entry: InventoryEntry): boolean {
	return !!entry.containerId && inventory.some((e) => e.id === entry.containerId);
}

// ─── Carrying ───────────────────────────────────────────────────────────────

/** Carrying limits in pounds. */
export interface CarryingLimits {
	/** Carrying capacity (Str × 15 for Small or Medium). */
	capacity: number;
	/** Drag, lift or push (Str × 30 for Small or Medium). */
	drag: number;
}

/** Where a load stands against the limits. */
export type CarryingStatus = "within" | "over" | "tooHeavy";

/** Capacity multiplier by size (2024: Tiny halves, each size above Medium doubles). */
const SIZE_FACTOR: Record<string, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 4, gargantuan: 8 };

/**
 * The total load: every item not in a container, containers with their
 * contents (unless those don't count), and coins when coin weight is tracked.
 *
 * @param inventory - The inventory.
 * @param items - Content rows by id.
 * @param purse - Coins held, when coin weight is tracked; omit otherwise.
 * @returns Pounds.
 */
export function carriedWeight(inventory: InventoryEntry[], items: Record<string, ContentItem>, purse?: Purse): number {
	let total = purse ? coinWeight(purse) : 0;
	for (const e of inventory) if (!isContained(inventory, e)) total += entryLoad(inventory, e, items, new Set());
	return Math.round(total * 100) / 100;
}

/**
 * Carrying capacity and the drag, lift or push limit (2024), or as set by
 * hand. The limit is twice the capacity, also twice one set by hand. A drag
 * limit set below the capacity is the most the character can carry, too.
 *
 * @param strength - Strength score.
 * @param size - Size name ("Medium"); unknown sizes count as Medium.
 * @param byHand - The numbers set by hand.
 * @returns The limits.
 */
export function carryingLimits(strength: number, size: string | null | undefined, byHand: NumberOverrides): CarryingLimits {
	const factor = SIZE_FACTOR[(size ?? "medium").toLowerCase()] ?? 1;
	const capacity = byHand[numberKeys.capacity] ?? strength * 15 * factor;
	const drag = byHand[numberKeys.drag] ?? capacity * 2;
	return { capacity: Math.min(capacity, drag), drag };
}

/**
 * Where a load stands.
 *
 * @param weight - The load in pounds.
 * @param limits - The limits.
 * @returns "within" up to capacity, "over" up to the drag limit, "tooHeavy" beyond it.
 */
export function carryingStatus(weight: number, limits: CarryingLimits): CarryingStatus {
	if (weight <= limits.capacity) return "within";
	return weight <= limits.drag ? "over" : "tooHeavy";
}

/**
 * The Speed limit the over-capacity rule sets: a load over capacity counts as
 * dragging (Speed at most 5 ft), and past the drag limit you can't move.
 *
 * @param status - Where the load stands.
 * @param ruleOn - The over-capacity rule is on.
 * @returns The limit and why, or null when there's none.
 */
export function carryingSpeedLimit(status: CarryingStatus, ruleOn: boolean): { feet: number; label: string } | null {
	if (!ruleOn || status === "within") return null;
	return status === "over" ? { feet: 5, label: "Over carrying capacity" } : { feet: 0, label: "Over the drag limit" };
}

/**
 * Whether adding weight is allowed: with the over-capacity rule on, the load
 * can't go past the drag limit.
 *
 * @param current - The load now.
 * @param adding - Pounds to add.
 * @param limits - The limits.
 * @param ruleOn - The over-capacity rule is on.
 * @returns True when allowed.
 */
export function canCarry(current: number, adding: number, limits: CarryingLimits, ruleOn: boolean): boolean {
	return !ruleOn || adding <= 0 || current + adding <= limits.drag;
}

// ─── Sections ───────────────────────────────────────────────────────────────

/** The Inventory pane's item groups. */
export interface InventorySections {
	/** Armor and other equipped items (not weapons or containers), and attuned items. */
	worn: InventoryEntry[];
	/** Containers not inside another container. */
	containers: InventoryEntry[];
	/** Everything else that's loose: not worn, not a container, not in a container or a weapon set. */
	loose: InventoryEntry[];
}

/**
 * Splits the inventory into the pane's groups.
 *
 * @param inventory - The inventory.
 * @param items - Content rows by id.
 * @param loadouts - Weapon sets (their items show on the set cards instead).
 * @returns The groups, each A–Z by name.
 */
export function inventorySections(inventory: InventoryEntry[], items: Record<string, ContentItem>, loadouts: Loadout[]): InventorySections {
	const inSet = new Set(loadouts.flatMap((l) => l.equippedItemIds));
	const sections: InventorySections = { worn: [], containers: [], loose: [] };
	for (const e of inventory) {
		if (isContained(inventory, e)) continue;
		const item = itemFor(e, items);
		if (containerInfo(e, item)) sections.containers.push(e);
		else if (e.attuned || (e.equipped && !(item && isWeapon(item)) && !inSet.has(e.id))) sections.worn.push(e);
		else if (!inSet.has(e.id)) sections.loose.push(e);
	}
	/**
	 * Orders entries A–Z by name.
	 *
	 * @param a - One entry.
	 * @param b - Another entry.
	 * @returns The sort order.
	 */
	const byName = (a: InventoryEntry, b: InventoryEntry) => itemName(a, itemFor(a, items)).localeCompare(itemName(b, itemFor(b, items)));
	sections.worn.sort(byName);
	sections.containers.sort(byName);
	sections.loose.sort(byName);
	return sections;
}

// ─── Item actions ───────────────────────────────────────────────────────────

/** The result of wearing an item. */
export interface WearResult {
	inventory: InventoryEntry[];
	/** Names of items taken off to make room (body armor or a shield). */
	replaced: string[];
}

/**
 * Wears or equips an item, or takes it off when it's on. Body armor replaces
 * other body armor, and a shield replaces another shield.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @returns The new inventory and what was taken off.
 */
export function toggleWear(inventory: InventoryEntry[], entryId: string, items: Record<string, ContentItem>): WearResult {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry) return { inventory, replaced: [] };
	if (entry.equipped) return { inventory: inventory.map((e) => (e.id === entryId ? { ...e, equipped: false } : e)), replaced: [] };
	const item = itemFor(entry, items);
	/**
	 * Whether another item takes the same slot (body armor, or a shield).
	 *
	 * @param other - The other item, or null.
	 * @returns True when wearing this one takes it off.
	 */
	const clash = (other: ContentItem | null) =>
		!!item && !!other && ((isBodyArmor(item) && isBodyArmor(other)) || (isShield(item) && isShield(other)));
	const replaced: string[] = [];
	const next = inventory.map((e) => {
		if (e.id === entryId) return { ...e, equipped: true, containerId: undefined };
		const other = itemFor(e, items);
		if (e.equipped && clash(other)) {
			replaced.push(itemName(e, other));
			return { ...e, equipped: false };
		}
		return e;
	});
	return { inventory: next, replaced };
}

/**
 * What would be taken off if an item were worn now.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @returns Names of the items it replaces.
 */
export function wearReplaces(inventory: InventoryEntry[], entryId: string, items: Record<string, ContentItem>): string[] {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry || entry.equipped) return [];
	return toggleWear(inventory, entryId, items).replaced;
}

/**
 * The places an entry can move to: loose, or any container that isn't the
 * entry itself, one of its contents, or where it already is.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @returns Container entries it can go into.
 */
export function moveTargets(inventory: InventoryEntry[], entryId: string, items: Record<string, ContentItem>): InventoryEntry[] {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry) return [];
	const inside = new Set<string>([entryId]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const e of inventory) {
			if (e.containerId && inside.has(e.containerId) && !inside.has(e.id)) {
				inside.add(e.id);
				grew = true;
			}
		}
	}
	return inventory.filter((e) => !inside.has(e.id) && e.id !== entry.containerId && !!containerInfo(e, itemFor(e, items)));
}

/**
 * Moves a stack into a container, or out to loose (null). It's taken off
 * if worn, and merges into the same item already there, unless either one
 * holds something (a container with contents keeps its own entry) or the
 * moved entry is one to keep (a weapon set's item keeps its id).
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param containerId - The container's entry id, or null for loose.
 * @param keepIds - Entry ids that must keep their own entry, e.g. items in weapon sets.
 * @returns The new inventory.
 */
export function moveItem(
	inventory: InventoryEntry[],
	entryId: string,
	containerId: string | null,
	keepIds: ReadonlySet<string> = new Set(),
): InventoryEntry[] {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry || entry.id === containerId) return inventory;
	const target = containerId ?? undefined;
	/**
	 * Whether an entry has anything inside it.
	 *
	 * @param id - The entry id.
	 * @returns True when some entry's containerId is this one.
	 */
	const holds = (id: string) => inventory.some((e) => e.containerId === id);
	const same = holds(entry.id) || keepIds.has(entry.id)
		? undefined
		: inventory.find(
				(e) => e.id !== entryId && canStack(e, entry) && (e.containerId ?? undefined) === target && !e.equipped && !holds(e.id),
			);
	if (same) {
		return inventory
			.filter((e) => e.id !== entryId)
			.map((e) => (e.id === same.id ? { ...e, quantity: e.quantity + entry.quantity } : e));
	}
	return inventory.map((e) => (e.id === entryId ? { ...e, containerId: target, equipped: false, attuned: false } : e));
}

/**
 * Whether two entries are the same plain item and can share a stack.
 *
 * @param a - One entry.
 * @param b - Another entry.
 * @returns True for the same content item with no custom name, charges or attunement.
 */
function canStack(a: InventoryEntry, b: InventoryEntry): boolean {
	/**
	 * Whether an entry is a plain item with nothing of its own.
	 *
	 * @param e - The entry.
	 * @returns True with no custom details, charges or attunement.
	 */
	const plain = (e: InventoryEntry) => !e.custom && !e.customName && !e.charges && !e.attuned;
	return plain(a) && plain(b) && a.itemContentId === b.itemContentId;
}

/**
 * Splits some items off a stack into a new stack in the same place.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param count - How many to split off (1 to quantity − 1).
 * @returns The new inventory (unchanged for a count out of range).
 */
export function splitStack(inventory: InventoryEntry[], entryId: string, count: number): InventoryEntry[] {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry || count < 1 || count >= entry.quantity) return inventory;
	const split: InventoryEntry = { ...entry, id: newId(), quantity: count, equipped: false, attuned: false };
	const at = inventory.indexOf(entry);
	const next = inventory.map((e) => (e.id === entryId ? { ...e, quantity: e.quantity - count } : e));
	next.splice(at + 1, 0, split);
	return next;
}

/**
 * Sets a stack's quantity; 0 deletes it.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @param quantity - The new count.
 * @returns The new inventory.
 */
export function setQuantity(inventory: InventoryEntry[], entryId: string, quantity: number): InventoryEntry[] {
	if (quantity <= 0) return deleteItem(inventory, entryId);
	return inventory.map((e) => (e.id === entryId ? { ...e, quantity: Math.floor(quantity) } : e));
}

/**
 * Deletes a stack. A container's contents move to where the container was.
 *
 * @param inventory - The inventory.
 * @param entryId - The entry.
 * @returns The new inventory.
 */
export function deleteItem(inventory: InventoryEntry[], entryId: string): InventoryEntry[] {
	const entry = inventory.find((e) => e.id === entryId);
	if (!entry) return inventory;
	return inventory
		.filter((e) => e.id !== entryId)
		.map((e) => (e.containerId === entryId ? { ...e, containerId: entry.containerId } : e));
}

/**
 * Takes deleted entries out of every weapon set.
 *
 * @param loadouts - The weapon sets.
 * @param inventory - The inventory after the change.
 * @returns The sets with only entries that still exist (the same array when nothing changed).
 */
export function pruneLoadouts(loadouts: Loadout[], inventory: InventoryEntry[]): Loadout[] {
	const ids = new Set(inventory.map((e) => e.id));
	if (loadouts.every((l) => l.equippedItemIds.every((id) => ids.has(id)))) return loadouts;
	return loadouts.map((l) => ({ ...l, equippedItemIds: l.equippedItemIds.filter((id) => ids.has(id)) }));
}

/**
 * How many items are attuned.
 *
 * @param inventory - The inventory.
 * @returns The count.
 */
export function attunementCount(inventory: InventoryEntry[]): number {
	return inventory.filter((e) => e.attuned).length;
}

/**
 * How many items a character can be attuned to.
 *
 * @param byHand - The numbers set by hand.
 * @returns The number set, or the usual 3.
 */
export function attunementCap(byHand: NumberOverrides): number {
	return byHand[numberKeys.attunement] ?? DEFAULT_ATTUNEMENT_CAP;
}

/**
 * Attunes to an item (which also equips it), or ends attunement. Blocked at the cap.
 *
 * @param inventory - The inventory.
 * @param itemId - The entry.
 * @param cap - Most attuned items.
 * @returns The new inventory (unchanged when blocked).
 */
export function toggleAttune(inventory: InventoryEntry[], itemId: string, cap: number = DEFAULT_ATTUNEMENT_CAP): InventoryEntry[] {
	return inventory.map((e) => {
		if (e.id !== itemId) return e;
		if (e.attuned) return { ...e, attuned: false };
		if (attunementCount(inventory) >= cap) return e;
		return { ...e, attuned: true, equipped: true, containerId: undefined };
	});
}

/**
 * Equips or unequips an item, with no other rules (used by the old inventory screen).
 *
 * @param inventory - The inventory.
 * @param itemId - The entry.
 * @returns The new inventory.
 */
export function toggleEquip(inventory: InventoryEntry[], itemId: string): InventoryEntry[] {
	return inventory.map((e) => (e.id === itemId ? { ...e, equipped: !e.equipped } : e));
}

/**
 * Spends one charge of an item.
 *
 * @param inventory - The inventory.
 * @param itemId - The entry.
 * @returns The new inventory (unchanged with no charges left).
 */
export function spendCharge(inventory: InventoryEntry[], itemId: string): InventoryEntry[] {
	return inventory.map((e) => {
		if (e.id !== itemId || !e.charges || e.charges.current <= 0) return e;
		return { ...e, charges: { ...e.charges, current: e.charges.current - 1 } };
	});
}

/**
 * Refills item charges that come back on this rest.
 *
 * @param inventory - The inventory.
 * @param restType - The rest taken.
 * @param itemLookup - Content rows by id.
 * @returns The new inventory.
 */
export function rechargeItems(inventory: InventoryEntry[], restType: RestType, itemLookup: Map<string, ContentItem>): InventoryEntry[] {
	return inventory.map((e) => {
		if (!e.charges) return e;
		const item = itemLookup.get(e.itemContentId);
		if (!item?.rechargeOn) return e;
		const shouldRecharge =
			item.rechargeOn === "shortRest" ||
			(item.rechargeOn === "longRest" && (restType === "long" || restType === "full")) ||
			(item.rechargeOn === "dawn" && restType === "full");
		if (!shouldRecharge) return e;
		return { ...e, charges: { ...e.charges, current: e.charges.max } };
	});
}

/**
 * Takes some items off a stack (deleting it at 0).
 *
 * @param inventory - The inventory.
 * @param itemId - The entry.
 * @param quantity - How many to remove.
 * @returns The new inventory.
 */
export function removeItem(inventory: InventoryEntry[], itemId: string, quantity: number = 1): InventoryEntry[] {
	const entry = inventory.find((e) => e.id === itemId);
	if (!entry) return inventory;
	return setQuantity(inventory, itemId, entry.quantity - quantity);
}

// ─── Adding ─────────────────────────────────────────────────────────────────

/**
 * Adds items, into a container or loose, joining a plain stack of the same item there.
 *
 * @param inventory - The inventory.
 * @param itemContentId - The content item id.
 * @param quantity - How many.
 * @param containerId - The container's entry id, or null for loose.
 * @returns The new inventory.
 */
export function addItem(inventory: InventoryEntry[], itemContentId: string, quantity: number = 1, containerId: string | null = null): InventoryEntry[] {
	const entry: InventoryEntry = { id: newId(), itemContentId, quantity, equipped: false, attuned: false, containerId: containerId ?? undefined };
	const same = inventory.find((e) => canStack(e, entry) && (e.containerId ?? undefined) === entry.containerId && !e.equipped);
	if (same) return inventory.map((e) => (e.id === same.id ? { ...e, quantity: e.quantity + quantity } : e));
	return [...inventory, entry];
}

/**
 * Adds a custom item.
 *
 * @param inventory - The inventory.
 * @param name - Its name.
 * @param custom - Its details.
 * @param quantity - How many.
 * @param containerId - The container's entry id, or null for loose.
 * @returns The new inventory.
 */
export function addCustomItem(
	inventory: InventoryEntry[],
	name: string,
	custom: NonNullable<InventoryEntry["custom"]>,
	quantity = 1,
	containerId: string | null = null,
): InventoryEntry[] {
	return [
		...inventory,
		{ id: newId(), itemContentId: CUSTOM_ITEM_ID, customName: name, custom, quantity, equipped: false, attuned: false, containerId: containerId ?? undefined },
	];
}

/** One line of a pack's contents. */
export interface PackLine {
	/** The name as the pack's text gives it, cleaned ("Torches", "Oil"). */
	name: string;
	quantity: number;
}

/**
 * Reads what a pack contains from its text ("contains the following items:
 * Backpack, Bedroll, 2 flasks of Oil, 10 days of Rations, …, and Waterskin.").
 * A length ("50 feet of Rope") counts as one item.
 *
 * @param description - The pack's text.
 * @returns The lines, empty when the text lists nothing.
 */
export function packContents(description: string | null): PackLine[] {
	const m = /contains the following items:\s*([^]*?)\.?\s*$/i.exec((description ?? "").split("\n")[0]);
	if (!m) return [];
	return m[1]
		.split(/,\s*(?:and\s+)?|\s+and\s+/)
		.map((part) => part.trim().replace(/\.$/, ""))
		.filter(Boolean)
		.map((part) => {
			const q = /^(\d+)\s+(.*)$/.exec(part);
			const rest = q ? q[2] : part;
			// "50 feet of Rope" is one rope of that length, not 50 ropes.
			const length = /^(?:feet|foot|ft\.?)\s+of\s+/i.test(rest);
			const quantity = q && !length ? Number(q[1]) : 1;
			// "flasks of Oil", "days of Rations", "feet of Rope" → the item itself.
			const name = rest.replace(/^(?:[a-z]+\s+)of\s+/, "");
			return { name, quantity };
		});
}

/**
 * Finds a pack line's item by name, allowing plurals ("Torches" → Torch, "Candles" → Candle).
 *
 * @param name - The line's name.
 * @param items - Items to search.
 * @returns The item, or null.
 */
export function findItemByName(name: string, items: ContentItem[]): ContentItem | null {
	/**
	 * A name for matching: lower case, letters, digits and spaces only.
	 *
	 * @param s - The name.
	 * @returns The key.
	 */
	const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
	const want = key(name);
	const candidates = [want, want.replace(/es$/, ""), want.replace(/s$/, "")];
	for (const c of candidates) {
		const hit = items.find((i) => key(i.name) === c);
		if (hit) return hit;
	}
	return null;
}

/** The result of unpacking a pack. */
export interface UnpackResult {
	inventory: InventoryEntry[];
	/** Lines with no matching item. */
	missing: string[];
}

/**
 * Adds a pack's contents. A container in the pack (the Backpack) is added
 * first and the rest go into it; otherwise everything goes where asked.
 *
 * @param inventory - The inventory.
 * @param pack - The pack item.
 * @param allItems - Every item, to find the contents by name.
 * @param containerId - Where to put the contents, or null for loose.
 * @returns The new inventory and any lines that matched no item.
 */
export function unpackPack(inventory: InventoryEntry[], pack: ContentItem, allItems: ContentItem[], containerId: string | null): UnpackResult {
	const lines = packContents(pack.description);
	const missing: string[] = [];
	let next = inventory;
	let into = containerId;
	const found = lines.map((l) => ({ line: l, item: findItemByName(l.name, allItems) }));
	const bag = found.find((f) => f.item && containerInfo({ id: "", itemContentId: f.item.id, quantity: 1, equipped: false, attuned: false }, f.item));
	if (bag?.item) {
		const entry: InventoryEntry = { id: newId(), itemContentId: bag.item.id, quantity: 1, equipped: false, attuned: false, containerId: containerId ?? undefined };
		next = [...next, entry];
		into = entry.id;
	}
	for (const f of found) {
		if (f === bag) continue;
		if (!f.item) missing.push(f.line.name);
		else next = addItem(next, f.item.id, f.line.quantity, into);
	}
	return { inventory: next, missing };
}

/**
 * Whether an item is a pack that unpacks into its contents.
 *
 * @param item - The item.
 * @returns True for equipment packs whose text lists their contents.
 */
export function isPack(item: ContentItem): boolean {
	return packContents(item.description).length > 0;
}

// ─── Using items ────────────────────────────────────────────────────────────

/** A healing item's roll. */
export interface HealingRoll {
	/** Dice, e.g. "2d4". */
	dice: string;
	/** Flat bonus. */
	bonus: number;
	/** "2d4 + 2". */
	label: string;
}

/**
 * Reads a healing item's roll from its text ("regains 2d4 + 2 Hit Points").
 *
 * @param item - The item.
 * @returns The roll, or null for items that don't heal this way.
 */
export function healingRoll(item: ContentItem | null): HealingRoll | null {
	const m = /\bregains?\s+(\d+d\d+)(?:\s*\+\s*(\d+))?\s+Hit Points/i.exec(item?.description ?? "");
	if (!m) return null;
	const bonus = m[2] ? Number(m[2]) : 0;
	return { dice: m[1], bonus, label: bonus ? `${m[1]} + ${bonus}` : m[1] };
}

/**
 * The verb on a usable item's button.
 *
 * @param item - The item.
 * @returns "Drink" for potions, otherwise "Use".
 */
export function actionVerb(item: ContentItem): string {
	return /potion/i.test(item.type) || /potion/i.test(item.name) ? "Drink" : "Use";
}
