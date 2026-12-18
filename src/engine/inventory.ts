import { newId } from "../utils/uuid";
import type {
	InventoryEntry,
	CharacterState,
	RestType,
} from "../types/character";
import type { ContentItem } from "../types/content";

export const DEFAULT_ATTUNEMENT_CAP = 3;

export function equippedItems(inventory: InventoryEntry[]): InventoryEntry[] {
	return inventory.filter((e) => e.equipped);
}

export function attunedItems(inventory: InventoryEntry[]): InventoryEntry[] {
	return inventory.filter((e) => e.attuned);
}

export function attunementCount(inventory: InventoryEntry[]): number {
	return attunedItems(inventory).length;
}

export function canAttune(
	inventory: InventoryEntry[],
	attunementCap: number = DEFAULT_ATTUNEMENT_CAP,
): boolean {
	return attunementCount(inventory) < attunementCap;
}

export function toggleEquip(
	inventory: InventoryEntry[],
	itemId: string,
): InventoryEntry[] {
	return inventory.map((e) =>
		e.id === itemId ? { ...e, equipped: !e.equipped } : e,
	);
}

export function toggleAttune(
	inventory: InventoryEntry[],
	itemId: string,
	attunementCap: number = DEFAULT_ATTUNEMENT_CAP,
): InventoryEntry[] {
	return inventory.map((e) => {
		if (e.id !== itemId) return e;
		if (e.attuned) return { ...e, attuned: false };
		if (attunementCount(inventory) >= attunementCap) return e;
		return { ...e, attuned: true, equipped: true };
	});
}

export function useCharge(
	inventory: InventoryEntry[],
	itemId: string,
): InventoryEntry[] {
	return inventory.map((e) => {
		if (e.id !== itemId || !e.charges || e.charges.current <= 0) return e;
		return {
			...e,
			charges: { ...e.charges, current: e.charges.current - 1 },
		};
	});
}

export function rechargeItems(
	inventory: InventoryEntry[],
	restType: RestType,
	itemLookup: Map<string, ContentItem>,
): InventoryEntry[] {
	return inventory.map((e) => {
		if (!e.charges) return e;
		const item = itemLookup.get(e.itemContentId);
		if (!item?.rechargeOn) return e;
		const shouldRecharge =
			item.rechargeOn === "shortRest" ||
			(item.rechargeOn === "longRest" &&
				(restType === "long" || restType === "full")) ||
			(item.rechargeOn === "dawn" && restType === "full");
		if (!shouldRecharge) return e;
		return { ...e, charges: { ...e.charges, current: e.charges.max } };
	});
}

export function totalWeight(
	inventory: InventoryEntry[],
	itemLookup: Map<string, ContentItem>,
): number {
	let total = 0;
	for (const entry of inventory) {
		const item = itemLookup.get(entry.itemContentId);
		if (item) {
			total += item.weight * entry.quantity;
		}
	}
	return total;
}

export function carryCapacity(
	strengthScore: number,
	bonusCapacity: number,
): number {
	return strengthScore * 15 + bonusCapacity;
}

export function isEncumbered(
	currentWeight: number,
	strengthScore: number,
): boolean {
	return currentWeight > strengthScore * 5;
}

export function isHeavilyEncumbered(
	currentWeight: number,
	strengthScore: number,
): boolean {
	return currentWeight > strengthScore * 10;
}

export function addItem(
	inventory: InventoryEntry[],
	itemContentId: string,
	quantity: number = 1,
): InventoryEntry[] {
	const existing = inventory.find(
		(e) => e.itemContentId === itemContentId && !e.customName,
	);
	if (existing) {
		return inventory.map((e) =>
			e.id === existing.id
				? { ...e, quantity: e.quantity + quantity }
				: e,
		);
	}
	const entry: InventoryEntry = {
		id: newId(),
		itemContentId,
		quantity,
		equipped: false,
		attuned: false,
	};
	return [...inventory, entry];
}

export function removeItem(
	inventory: InventoryEntry[],
	itemId: string,
	quantity: number = 1,
): InventoryEntry[] {
	return inventory
		.map((e) => {
			if (e.id !== itemId) return e;
			const remaining = e.quantity - quantity;
			if (remaining <= 0) return null;
			return { ...e, quantity: remaining };
		})
		.filter((e): e is InventoryEntry => e !== null);
}
