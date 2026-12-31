/**
 * Tests for the inventory rules: custom items, containers and their
 * capacity (Bag of Holding), the load and carrying limits (2024, with size),
 * the over-capacity Speed limit and blocking, the pane's sections, wearing
 * (armor replaces armor), moving, splitting, quantity, deleting a container,
 * pruning weapon sets, attunement, adding, packs and healing items.
 */

import {
	addCustomItem,
	addItem,
	attunementCount,
	canCarry,
	carriedWeight,
	carryingLimits,
	carryingSpeedLimit,
	carryingStatus,
	containerInfo,
	contentsWeight,
	deleteItem,
	findItemByName,
	healingRoll,
	inventorySections,
	itemFor,
	itemName,
	moveItem,
	moveTargets,
	packContents,
	pruneLoadouts,
	setQuantity,
	spendCharge,
	splitStack,
	toggleAttune,
	toggleWear,
	unpackPack,
	actionVerb,
	wearReplaces,
} from "../../engine/inventory";
import { speed } from "../../engine/sheetStats";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";

// expo-crypto has no random UUIDs under Jest; give each new entry its own id.
let mockIdCount = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `id-${++mockIdCount}` }));

/**
 * A content item.
 *
 * @param id - Id.
 * @param name - Name.
 * @param fields - Other fields.
 * @returns The item.
 */
function item(id: string, name: string, fields: Partial<ContentItem> = {}): ContentItem {
	return {
		id,
		sourceId: "srd",
		name,
		type: "adventuring-gear",
		weight: 1,
		cost: "1.00 gp",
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
		description: null,
		extraData: null,
		...fields,
	};
}

const ITEMS: Record<string, ContentItem> = {
	backpack: item("backpack", "Backpack", { weight: 5, type: "equipment-pack", description: "A Backpack holds up to 30 pounds within 1 cubic foot." }),
	bag: item("bag", "Bag of Holding", {
		weight: 0,
		type: "wondrous-item",
		rarity: "uncommon",
		description: "The bag can hold up to 500 pounds, not exceeding a volume of 64 cubic feet. The bag weighs 5 pounds, regardless of its contents.",
	}),
	chain: item("chain", "Chain Mail", { weight: 55, type: "armor", baseAc: 16, armorType: "heavy", stealthDisadvantage: true }),
	plate: item("plate", "Plate Armor", { weight: 65, type: "armor", baseAc: 18, armorType: "heavy" }),
	shield: item("shield", "Shield", { weight: 6, type: "armor", baseAc: 2, armorType: "shield" }),
	axe: item("axe", "Greataxe", { weight: 7, type: "weapon", damageDice: "1d12", damageType: "slashing" }),
	torch: item("torch", "Torch", { weight: 1 }),
	rope: item("rope", "Rope", { weight: 5 }),
	rations: item("rations", "Rations", { weight: 2 }),
	potion: item("potion", "Potion of Healing", {
		weight: 0.5,
		type: "potion",
		description: "The creature that drinks the magical red fluid in this vial regains 2d4 + 2 Hit Points.",
	}),
	cloak: item("cloak", "Cloak of Protection", { weight: 1, type: "wondrous-item", rarity: "uncommon", requiresAttunement: true }),
	pack: item("pack", "Explorer's Pack", {
		weight: 59,
		type: "equipment-pack",
		description: "An Explorer's Pack contains the following items: Backpack, 2 flasks of Oil, 10 days of Rations, Rope, 10 Torches, and Waterskin.",
	}),
};

/**
 * An inventory entry.
 *
 * @param id - Entry id.
 * @param itemContentId - Item id.
 * @param fields - Other fields.
 * @returns The entry.
 */
function entry(id: string, itemContentId: string, fields: Partial<InventoryEntry> = {}): InventoryEntry {
	return { id, itemContentId, quantity: 1, equipped: false, attuned: false, ...fields };
}

describe("items and containers", () => {
	it("builds a custom item and names it", () => {
		const e = addCustomItem([], "Lucky Coin", { type: "Trinket", weight: 0.1, costCp: 150, description: "Shiny." })[0];
		const it = itemFor(e, ITEMS)!;
		expect(itemName(e, it)).toBe("Lucky Coin");
		expect(it).toMatchObject({ type: "Trinket", weight: 0.1, cost: "1.50", description: "Shiny." });
		expect(itemFor(entry("x", "missing"), ITEMS)).toBeNull();
		expect(itemName(entry("x", "missing"), null)).toBe("Unknown item");
	});

	it("reads container capacity from the text, and the Bag of Holding rule", () => {
		expect(containerInfo(entry("b", "backpack"), ITEMS.backpack)).toEqual({ capacity: 30, contentsWeightless: false, selfWeight: 5 });
		expect(containerInfo(entry("h", "bag"), ITEMS.bag)).toEqual({ capacity: 500, contentsWeightless: true, selfWeight: 5 });
		expect(containerInfo(entry("t", "torch"), ITEMS.torch)).toBeNull();
		const custom = entry("c", "custom", { customName: "Chest", custom: { type: "Container", weight: 25, costCp: 500, description: null, capacity: 300 } });
		expect(containerInfo(custom, itemFor(custom, ITEMS))).toEqual({ capacity: 300, contentsWeightless: false, selfWeight: 25 });
	});

	it("weighs a container's contents, nested ones included", () => {
		const inv = [
			entry("b", "backpack"),
			entry("r", "rations", { quantity: 5, containerId: "b" }),
			entry("h", "bag", { containerId: "b" }),
			entry("p", "plate", { containerId: "h" }),
		];
		// 10 lb of rations + the bag's own 5 lb; the plate in the bag doesn't count.
		expect(contentsWeight(inv, "b", ITEMS)).toBe(15);
		expect(contentsWeight(inv, "h", ITEMS)).toBe(65);
	});
});

describe("carrying", () => {
	const inv = [
		entry("b", "backpack", { equipped: true }),
		entry("r", "rations", { quantity: 5, containerId: "b" }),
		entry("h", "bag"),
		entry("p", "plate", { containerId: "h" }),
		entry("c", "chain", { equipped: true }),
		entry("x", "torch", { containerId: "gone" }),
	];

	it("adds up the load: containers with contents, the Bag of Holding's own weight only, and coins when tracked", () => {
		// backpack 5 + rations 10 + bag 5 + chain 55 + torch 1 (its container is gone, so it's loose)
		expect(carriedWeight(inv, ITEMS)).toBe(76);
		expect(carriedWeight(inv, ITEMS, { pp: 0, gp: 100, ep: 0, sp: 0, cp: 0 })).toBe(78);
	});

	it("works out the limits by size (2024)", () => {
		expect(carryingLimits(18, undefined, {})).toEqual({ capacity: 270, drag: 540 });
		expect(carryingLimits(18, "Large", {})).toEqual({ capacity: 540, drag: 1080 });
		expect(carryingLimits(10, "Tiny", {})).toEqual({ capacity: 75, drag: 150 });
		expect(carryingLimits(10, "Unknown", {})).toEqual({ capacity: 150, drag: 300 });
	});

	it("gives the status at the boundaries", () => {
		const limits = carryingLimits(10, undefined, {});
		expect(carryingStatus(150, limits)).toBe("within");
		expect(carryingStatus(150.5, limits)).toBe("over");
		expect(carryingStatus(300, limits)).toBe("over");
		expect(carryingStatus(301, limits)).toBe("tooHeavy");
	});

	it("caps Speed only when the rule is on and the load is over capacity", () => {
		expect(carryingSpeedLimit("within", true)).toBeNull();
		expect(carryingSpeedLimit("over", false)).toBeNull();
		expect(carryingSpeedLimit("over", true)).toEqual({ feet: 5, label: "Over carrying capacity" });
		expect(carryingSpeedLimit("tooHeavy", true)).toEqual({ feet: 0, label: "Over the drag limit" });
		const s = speed(30, resolveMechanicalEffects([], 1), 0, carryingSpeedLimit("over", true));
		expect(s.walk).toBe(5);
		expect(s.parts.at(-1)).toEqual({ label: "Over carrying capacity", amount: -25 });
		expect(speed(30, resolveMechanicalEffects([], 1), 0, null).walk).toBe(30);
	});

	it("caps other movement speeds too", () => {
		const flyer = resolveMechanicalEffects([], 1);
		flyer.speeds.fly = 60;
		expect(speed(30, flyer, 0, carryingSpeedLimit("tooHeavy", true)).others).toEqual([{ mode: "fly", feet: 0 }]);
		expect(speed(30, flyer, 0, carryingSpeedLimit("over", true)).others).toEqual([{ mode: "fly", feet: 5 }]);
		expect(speed(30, flyer, 0, null).others).toEqual([{ mode: "fly", feet: 60 }]);
	});

	it("blocks adding past the drag limit only with the rule on", () => {
		const limits = carryingLimits(10, undefined, {});
		expect(canCarry(290, 10, limits, true)).toBe(true);
		expect(canCarry(290, 11, limits, true)).toBe(false);
		expect(canCarry(290, 11, limits, false)).toBe(true);
		expect(canCarry(400, 0, limits, true)).toBe(true);
	});
});

describe("sections", () => {
	it("splits worn, containers and loose, leaving out set weapons and contents", () => {
		const inv = [
			entry("c", "chain", { equipped: true }),
			entry("k", "cloak", { attuned: true, equipped: true }),
			entry("b", "backpack", { equipped: true }),
			entry("r", "rations", { containerId: "b" }),
			entry("a", "axe", { equipped: true }),
			entry("p", "plate"),
			entry("t", "torch", { quantity: 5 }),
		];
		const s = inventorySections(inv, ITEMS, [{ id: "set", name: "Great Weapon", equippedItemIds: ["a"] }]);
		expect(s.worn.map((e) => e.id)).toEqual(["c", "k"]);
		expect(s.containers.map((e) => e.id)).toEqual(["b"]);
		expect(s.loose.map((e) => e.id)).toEqual(["p", "t"]);
		// With no sets, an equipped weapon is loose (not worn).
		expect(inventorySections(inv, ITEMS, []).loose.map((e) => e.id)).toContain("a");
	});
});

describe("item actions", () => {
	it("wears armor in place of other armor, and a shield beside it", () => {
		const inv = [entry("c", "chain", { equipped: true }), entry("p", "plate", { containerId: "b" }), entry("s", "shield")];
		expect(wearReplaces(inv, "p", ITEMS)).toEqual(["Chain Mail"]);
		const worn = toggleWear(inv, "p", ITEMS);
		expect(worn.replaced).toEqual(["Chain Mail"]);
		expect(worn.inventory.map((e) => [e.id, e.equipped, e.containerId])).toEqual([
			["c", false, undefined],
			["p", true, undefined],
			["s", false, undefined],
		]);
		expect(toggleWear(worn.inventory, "s", ITEMS).replaced).toEqual([]);
		expect(toggleWear(worn.inventory, "p", ITEMS).inventory[1].equipped).toBe(false);
	});

	it("moves into containers it can go into, merging stacks, and out again", () => {
		const inv = [
			entry("b", "backpack"),
			entry("h", "bag", { containerId: "b" }),
			entry("t1", "torch", { quantity: 2 }),
			entry("t2", "torch", { quantity: 3, containerId: "b" }),
		];
		expect(moveTargets(inv, "b", ITEMS)).toEqual([]);
		expect(moveTargets(inv, "t1", ITEMS).map((e) => e.id)).toEqual(["b", "h"]);
		expect(moveTargets(inv, "t2", ITEMS).map((e) => e.id)).toEqual(["h"]);
		const merged = moveItem(inv, "t1", "b");
		expect(merged.find((e) => e.id === "t2")!.quantity).toBe(5);
		expect(merged.find((e) => e.id === "t1")).toBeUndefined();
		expect(moveItem(merged, "t2", null).find((e) => e.id === "t2")!.containerId).toBeUndefined();
		expect(moveItem(inv, "b", "b")).toBe(inv);
	});

	it("keeps an entry to keep (a weapon set's) as its own stack when moved next to the same item", () => {
		const inv = [entry("b", "backpack"), entry("a1", "axe", { equipped: true }), entry("a2", "axe", { containerId: "b" })];
		const moved = moveItem(inv, "a1", "b", new Set(["a1"]));
		expect(moved.find((e) => e.id === "a1")).toMatchObject({ containerId: "b", equipped: false, quantity: 1 });
		expect(moved.find((e) => e.id === "a2")!.quantity).toBe(1);
		expect(moveItem(inv, "a1", "b").find((e) => e.id === "a1")).toBeUndefined();
	});

	it("keeps a container with contents as its own entry when moved next to the same container", () => {
		const inv = [
			entry("b", "backpack"),
			entry("h1", "bag", { containerId: "b" }),
			entry("r", "rope", { containerId: "h1" }),
			entry("h2", "bag"),
		];
		const moved = moveItem(inv, "h1", null);
		expect(moved.find((e) => e.id === "h1")).toMatchObject({ containerId: undefined, quantity: 1 });
		expect(moved.find((e) => e.id === "h2")!.quantity).toBe(1);
		expect(moved.find((e) => e.id === "r")!.containerId).toBe("h1");
		// An empty one still merges, but not into a bag that holds something.
		const empty = [entry("h1", "bag", { containerId: "b" }), entry("b", "backpack"), entry("h2", "bag"), entry("r", "rope", { containerId: "h2" })];
		expect(moveItem(empty, "h1", null).find((e) => e.id === "h1")!.containerId).toBeUndefined();
		expect(moveItem(empty, "h1", null).find((e) => e.id === "h2")!.quantity).toBe(1);
		const plain = [entry("h1", "bag", { containerId: "b" }), entry("b", "backpack"), entry("h2", "bag")];
		expect(moveItem(plain, "h1", null).map((e) => e.id)).toEqual(["b", "h2"]);
	});

	it("splits a stack and refuses a split that empties it", () => {
		const inv = [entry("t", "torch", { quantity: 5 })];
		const split = splitStack(inv, "t", 2);
		expect(split.map((e) => e.quantity)).toEqual([3, 2]);
		expect(split[1].id).not.toBe("t");
		expect(splitStack(inv, "t", 5)).toBe(inv);
		expect(splitStack(inv, "t", 0)).toBe(inv);
	});

	it("sets quantity, deleting at 0, and moves a deleted container's contents out", () => {
		const inv = [entry("b", "backpack", { containerId: "h" }), entry("h", "bag"), entry("r", "rations", { containerId: "b" })];
		expect(setQuantity(inv, "r", 4).find((e) => e.id === "r")!.quantity).toBe(4);
		expect(setQuantity(inv, "r", 0).map((e) => e.id)).toEqual(["b", "h"]);
		const after = deleteItem(inv, "b");
		expect(after.map((e) => [e.id, e.containerId])).toEqual([
			["h", undefined],
			["r", "h"],
		]);
	});

	it("takes deleted items out of weapon sets", () => {
		const sets = [{ id: "s", name: "Set", equippedItemIds: ["a", "gone"] }];
		expect(pruneLoadouts(sets, [entry("a", "axe")])).toEqual([{ id: "s", name: "Set", equippedItemIds: ["a"] }]);
		const kept = [{ id: "s", name: "Set", equippedItemIds: ["a"] }];
		expect(pruneLoadouts(kept, [entry("a", "axe")])).toBe(kept);
	});

	it("attunes up to three items", () => {
		const inv = [entry("1", "cloak", { attuned: true }), entry("2", "cloak", { attuned: true }), entry("3", "cloak", { attuned: true }), entry("4", "cloak")];
		expect(toggleAttune(inv, "4")).toEqual(inv);
		const freed = toggleAttune(inv, "1");
		expect(attunementCount(freed)).toBe(2);
		expect(toggleAttune(freed, "4").find((e) => e.id === "4")).toMatchObject({ attuned: true, equipped: true });
	});
});

describe("charges", () => {
	it("spends one charge and stops at zero", () => {
		const inv = [entry("w", "cloak", { charges: { current: 1, max: 7 } })];
		const once = spendCharge(inv, "w");
		expect(once[0].charges).toEqual({ current: 0, max: 7 });
		expect(spendCharge(once, "w")[0].charges).toEqual({ current: 0, max: 7 });
		expect(spendCharge([entry("t", "torch")], "t")[0].charges).toBeUndefined();
	});
});

describe("adding", () => {
	it("stacks the same item in the same place only", () => {
		let inv = addItem([], "torch", 2);
		inv = addItem(inv, "torch", 3);
		expect(inv).toHaveLength(1);
		expect(inv[0].quantity).toBe(5);
		inv = addItem(inv, "torch", 1, "b");
		expect(inv).toHaveLength(2);
	});

	it("reads a pack's contents and finds them by name", () => {
		expect(packContents(ITEMS.pack.description)).toEqual([
			{ name: "Backpack", quantity: 1 },
			{ name: "Oil", quantity: 2 },
			{ name: "Rations", quantity: 10 },
			{ name: "Rope", quantity: 1 },
			{ name: "Torches", quantity: 10 },
			{ name: "Waterskin", quantity: 1 },
		]);
		expect(packContents("A plain bag.")).toEqual([]);
		expect(packContents("This pack contains the following items: Backpack, 50 feet of Rope, and 2 flasks of Oil.")).toEqual([
			{ name: "Backpack", quantity: 1 },
			{ name: "Rope", quantity: 1 },
			{ name: "Oil", quantity: 2 },
		]);
		const all = Object.values(ITEMS);
		expect(findItemByName("Torches", all)?.id).toBe("torch");
		expect(findItemByName("Rations", all)?.id).toBe("rations");
		expect(findItemByName("Oil", all)).toBeNull();
	});

	it("unpacks a pack into its own backpack and lists what it couldn't find", () => {
		const r = unpackPack([], ITEMS.pack, Object.values(ITEMS), null);
		const bag = r.inventory.find((e) => e.itemContentId === "backpack")!;
		expect(bag.containerId).toBeUndefined();
		expect(r.inventory.filter((e) => e.containerId === bag.id).map((e) => [e.itemContentId, e.quantity])).toEqual([
			["rations", 10],
			["rope", 1],
			["torch", 10],
		]);
		expect(r.missing).toEqual(["Oil", "Waterskin"]);
	});
});

describe("healing items", () => {
	it("reads the roll from the text", () => {
		expect(healingRoll(ITEMS.potion)).toEqual({ dice: "2d4", bonus: 2, label: "2d4 + 2" });
		expect(healingRoll(item("x", "Elixir", { description: "You regain 4d4 Hit Points." }))).toEqual({ dice: "4d4", bonus: 0, label: "4d4" });
		expect(healingRoll(ITEMS.torch)).toBeNull();
		expect(healingRoll(null)).toBeNull();
		expect(actionVerb(ITEMS.potion)).toBe("Drink");
		expect(actionVerb(ITEMS.torch)).toBe("Use");
	});
});
