/**
 * Component tests for the Inventory pane: money (add, spend, not enough),
 * carrying (load, status, the over-capacity switch), worn items and
 * attunement, weapon sets (make one, equip one), containers (load, fold
 * open), item detail and drinking a potion, item actions (move, sell,
 * delete), the Add item picker (pay for it, not enough money) and the empty
 * state. Content and character tables are mocked; the stores are real.
 */

import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { InventoryPane } from "../../screens/sheet/InventoryPane";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import type { AppSettings, CharacterState, InventoryEntry, Loadout } from "../../types/character";
import type { ContentItem } from "../../types/content";
import * as charDb from "../../db/characterDb";
import * as contentDb from "../../db/contentDb";

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveStateWithHistory: jest.fn(async () => {}),
	addRollHistoryEntry: jest.fn(async () => "roll-id"),
	addMoneyLogEntry: jest.fn(async () => "log-id"),
	getRollHistory: jest.fn(async () => []),
	saveCharacterSettings: jest.fn(async () => {}),
	getCharacterState: jest.fn(async () => mockSaved()),
}));

/** The state in the store, as the database would have it. */
const mockSaved = () => useCharacterStore.getState().activeState;

/** Runs work in a transaction without a database. */
jest.mock("../../db/transaction", () => ({ inTransaction: jest.fn(async (work: (tx: unknown) => Promise<void>) => work({})) }));

let mockIdCount = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `new-${++mockIdCount}` }));

/**
 * A content item for the mocked table.
 *
 * @param id - Id.
 * @param name - Name.
 * @param fields - Other fields.
 * @returns The item.
 */
function mockItem(id: string, name: string, fields: Partial<ContentItem> = {}): ContentItem {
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

const mockItems: Record<string, ContentItem> = {
	backpack: mockItem("backpack", "Backpack", { weight: 5, type: "equipment-pack", cost: "2.00 gp", description: "A Backpack holds up to 30 pounds within 1 cubic foot." }),
	chain: mockItem("chain", "Chain Mail", { weight: 55, type: "armor", baseAc: 16, armorType: "heavy", cost: "75.00 gp" }),
	axe: mockItem("axe", "Greataxe", { weight: 7, type: "weapon", damageDice: "1d12", damageType: "slashing", cost: "30.00 gp" }),
	rations: mockItem("rations", "Rations", { weight: 2, cost: "0.50 gp" }),
	torch: mockItem("torch", "Torch", { weight: 1, cost: "0.01 gp" }),
	potion: mockItem("potion", "Potion of Healing", {
		weight: 0.5,
		type: "potion",
		cost: "50.00 gp",
		description: "The creature that drinks the magical red fluid in this vial regains 2d4 + 2 Hit Points.",
	}),
	cloak: mockItem("cloak", "Cloak of Protection", { type: "wondrous-item", rarity: "uncommon", requiresAttunement: true, cost: "500.00 gp", description: "You gain a +1 bonus to Armor Class and saving throws while you wear this cloak." }),
	bag: mockItem("bag", "Bag of Holding", {
		weight: 5,
		type: "wondrous-item",
		rarity: "uncommon",
		cost: "500.00 gp",
		description: "The bag can hold up to 500 pounds, not exceeding a volume of 64 cubic feet. The bag weighs 5 pounds, regardless of its contents.",
	}),
};

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => (table === "contentItems" ? mockItems[id] ?? null : null)),
	getAll: jest.fn(async (table: string) => (table === "contentItems" ? Object.values(mockItems) : [])),
	updateAppSettings: jest.fn(async () => {}),
}));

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

const INVENTORY: InventoryEntry[] = [
	entry("chain", "chain", { equipped: true }),
	entry("cloak", "cloak", { equipped: true, attuned: true }),
	entry("bp", "backpack", { equipped: true }),
	entry("rat", "rations", { quantity: 5, containerId: "bp" }),
	entry("axe", "axe"),
	entry("pot", "potion", { quantity: 2 }),
	entry("tor", "torch", { quantity: 5 }),
];

/**
 * Puts a STR 10 character (capacity 150 lb) with the sample inventory in the stores.
 *
 * @param change - State fields to override.
 */
function seed(change: Partial<CharacterState> = {}) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake", raceId: null, baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 } } as never,
		activeState: {
			currentHp: 10,
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: INVENTORY,
			spellSlots: {},
			knownSpells: [],
			classResources: {},
			conditions: [],
			loadouts: [],
			deathSaveSuccesses: 0,
			deathSaveFailures: 0,
			inCombat: false,
			activeTransformId: null,
			transformTempHp: null,
			skillEntries: [],
			quickAccessPins: [],
			hitDiceUsed: {},
			inspiration: false,
			maxHpOverride: null,
			numberOverrides: {},
			activeSpells: [],
			money: { pp: 1, gp: 7, ep: 0, sp: 3, cp: 8 },
			combat: { concentration: null, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
			...change,
		},
		activeClasses: [],
		activeItems: mockItems,
		activeSettings: {},
		resolvedEffects: resolveMechanicalEffects([], 1),
		effectiveScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
		characterLevel: 1,
		computedMaxHp: 20,
		activeHpRolls: [{ id: "h1", characterId: "c1", classId: "fig", characterLevel: 1, method: "max", rollValue: 20, conModifierSnapshot: 0 }],
	});
	useSettingsStore.setState({
		settings: {
			coinHandling: "lowest",
			usePlatinum: true,
			useElectrum: false,
			trackCoinWeight: false,
			overCapacityRule: true,
		} as AppSettings,
	});
}

/**
 * Renders the pane in a popup host and waits for its content to load.
 */
async function renderPane() {
	render(
		<PopupProvider>
			<InventoryPane />
		</PopupProvider>,
	);
	await screen.findByTestId("inventory-pane");
}

/** The latest state. */
const state = (): CharacterState => useCharacterStore.getState().activeState!;

/** The last money log entry written. */
const lastLog = () => (charDb.addMoneyLogEntry as jest.Mock).mock.calls.at(-1)[0];

/** Queries that see under an open popup. */
const hidden = { includeHiddenElements: true };

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

afterEach(() => jest.restoreAllMocks());

describe("money", () => {
	it("shows the coins and the total", async () => {
		await renderPane();
		expect(screen.getByTestId("money-count-gp")).toHaveTextContent("7");
		expect(screen.getByTestId("money-total")).toHaveTextContent("≈ 17.38 gp in all");
		expect(screen.queryByTestId("money-count-ep")).toBeNull();
	});

	it("adds coins and logs it", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("money-add"));
		fireEvent.changeText(await screen.findByTestId("money-field-gp"), "5");
		fireEvent.changeText(screen.getByTestId("money-note"), "Loot");
		expect(screen.getByTestId("money-preview")).toHaveTextContent(/Adds 5 gp\./);
		fireEvent.press(screen.getByTestId("money-confirm"));
		await waitFor(() => expect(state().money).toEqual({ pp: 2, gp: 2, ep: 0, sp: 3, cp: 8 }));
		expect(lastLog()).toMatchObject({ kind: "add", coins: { gp: 5 }, note: "Loot", characterId: "c1" });
	});

	it("refuses adding coins whose weight passes the drag limit", async () => {
		// With coin weight on: 84 lb of gear, 165 lb of chain mail, a 50 lb load and 0.38 lb of coins.
		seed({
			inventory: [
				...INVENTORY,
				entry("chain2", "chain", { quantity: 3 }),
				entry("load", "custom", { customName: "Load", custom: { type: "Gear", weight: 50, costCp: 0, description: "" } }),
			],
		});
		// Keep coins, so the 100 gp stay as 100 coins (2 lb).
		useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings!, trackCoinWeight: true, coinHandling: "keep" } });
		await renderPane();
		fireEvent.press(screen.getByTestId("money-add"));
		fireEvent.changeText(await screen.findByTestId("money-field-gp"), "100");
		fireEvent.press(screen.getByTestId("money-confirm"));
		expect(await screen.findByTestId("money-heavy")).toHaveTextContent(/Too heavy/);
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("spends with change made, and refuses more than the purse holds", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("money-spend"));
		fireEvent.changeText(await screen.findByTestId("money-field-gp"), "9");
		expect(screen.getByTestId("money-preview")).toHaveTextContent(/Pays 9 gp\. Breaks 1 pp into 10 gp to make change\./);
		fireEvent.changeText(screen.getByTestId("money-field-gp"), "99");
		expect(screen.getByTestId("money-preview")).toHaveTextContent(/Not enough money/);
		fireEvent.press(screen.getByTestId("money-confirm"));
		expect(charDb.addMoneyLogEntry).not.toHaveBeenCalled();
		fireEvent.changeText(screen.getByTestId("money-field-gp"), "9");
		fireEvent.press(screen.getByTestId("money-confirm"));
		await waitFor(() => expect(state().money).toEqual({ pp: 0, gp: 8, ep: 0, sp: 3, cp: 8 }));
		expect(lastLog()).toMatchObject({ kind: "spend", coins: { gp: 9 } });
	});
});

describe("carrying", () => {
	it("shows the load against capacity and saves the over-capacity switch", async () => {
		await renderPane();
		// chain 55 + cloak 1 + backpack 5 + rations 10 + axe 7 + potions 1 + torches 5
		expect(screen.getByTestId("carrying-load")).toHaveTextContent("84 / 150 lb");
		expect(screen.getByTestId("carrying-status")).toHaveTextContent("Within capacity");
		fireEvent(screen.getByTestId("carrying-rule"), "valueChange", false);
		await waitFor(() => expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ overCapacityRule: false }));
		expect(useSettingsStore.getState().settings?.overCapacityRule).toBe(false);
	});

	it("shows over capacity", async () => {
		seed({ inventory: [...INVENTORY, entry("chain2", "chain", { quantity: 2 })] });
		await renderPane();
		expect(screen.getByTestId("carrying-status")).toHaveTextContent("Over capacity");
	});
});

describe("limits set by hand", () => {
	beforeEach(() =>
		useCharacterStore.setState({ activeCharacter: { id: "c1", name: "Drake", raceId: null, baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 } } as never }),
	);

	/**
	 * Raises the number in the open Set by hand popup by ten steps and saves it.
	 */
	const raise = async () => {
		fireEvent.press(screen.getByTestId("set-by-hand-more"));
		fireEvent.press(screen.getByTestId("set-by-hand-set"));
		await waitFor(() => expect(screen.queryByTestId("set-by-hand")).toBeNull());
	};

	it("sets carrying capacity, and the drag limit follows", async () => {
		await renderPane();
		fireEvent(screen.getByLabelText(/^Carrying .* of 150 pounds, drag limit 300$/), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-capacity"));
		await raise();
		const capacity = state().numberOverrides.capacity;
		expect(capacity).toBeGreaterThan(150);
		expect(screen.getByLabelText(new RegExp(`of ${capacity} pounds, set by hand, drag limit ${capacity * 2}$`))).toBeTruthy();
	});

	it("sets how many items can be attuned", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("attunement"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-attunement"));
		fireEvent.press(screen.getByTestId("set-by-hand-value-plus"));
		fireEvent.press(screen.getByTestId("set-by-hand-set"));
		await waitFor(() => expect(screen.getByTestId("attunement-count")).toHaveTextContent("Attunement 1 / 4 ✎"));
	});
});

describe("equipment", () => {
	it("lists worn items with their chips and the attunement count", async () => {
		await renderPane();
		const worn = within(screen.getByTestId("equipment-box"));
		expect(worn.getByLabelText(/Chain Mail, 1, Heavy armor · AC 16, WORN/)).toBeTruthy();
		expect(worn.getByLabelText(/Cloak of Protection, 1, .*✦ ATTUNED/)).toBeTruthy();
		expect(screen.getByTestId("attunement-count")).toHaveTextContent("Attunement 1 / 3");
	});

	it("makes a weapon set and equips it", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("weapon-set-add"));
		fireEvent.changeText(await screen.findByTestId("weapon-set-name"), "Great Weapon");
		fireEvent.press(screen.getByTestId("weapon-set-main-axe"));
		fireEvent.press(screen.getByText("Save"));
		await waitFor(() => expect(state().loadouts).toEqual([{ id: "new-1", name: "Great Weapon", equippedItemIds: ["axe"] }]));
		// The axe now lives on the set card, not in the loose list.
		await waitFor(() => expect(screen.queryByTestId("item-axe")).toBeNull());
		fireEvent.press(screen.getByTestId("weapon-set-new-1"));
		expect(await screen.findByTestId("weapon-set-equip")).toBeTruthy();
		fireEvent.press(screen.getByText("Equip"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "axe")!.equipped).toBe(true));
	});

	it("opens a set's editor on long press", async () => {
		const loadouts: Loadout[] = [{ id: "s", name: "Set", equippedItemIds: ["axe", "tor"] }];
		seed({ loadouts });
		await renderPane();
		fireEvent(screen.getByTestId("weapon-set-s"), "longPress");
		expect(await screen.findByTestId("weapon-set-edit")).toBeTruthy();
	});

	it("lists a set's items with their details and actions", async () => {
		seed({ loadouts: [{ id: "s", name: "Set", equippedItemIds: ["axe"] }] });
		await renderPane();
		expect(screen.getByTestId("weapon-set-s-item-axe-name")).toHaveTextContent("Greataxe");
		fireEvent.press(screen.getByTestId("weapon-set-s-item-axe"));
		expect(await screen.findByTestId("item-detail")).toBeTruthy();
		fireEvent.press(screen.getByTestId("item-detail-close"));
		fireEvent(screen.getByTestId("weapon-set-s-item-axe"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-delete"));
		fireEvent.press(await screen.findByText("Delete"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "axe")).toBeUndefined());
		// Deleting the item drops it from the set.
		expect(state().loadouts[0].equippedItemIds).toEqual([]);
	});
});

describe("containers", () => {
	it("shows a container's load and folds it open", async () => {
		await renderPane();
		expect(screen.getByTestId("container-bp-load")).toHaveTextContent("10 / 30 lb");
		expect(screen.queryByTestId("item-rat")).toBeNull();
		fireEvent.press(screen.getByTestId("container-bp-header"));
		expect(screen.getByTestId("item-rat")).toBeTruthy();
	});

	it("shows a container inside another as its own card, with its contents", async () => {
		seed({ inventory: [...INVENTORY, entry("bag", "bag", { containerId: "bp" }), entry("tor2", "torch", { quantity: 3, containerId: "bag" })] });
		await renderPane();
		fireEvent.press(screen.getByTestId("container-bp-header"));
		expect(screen.getByTestId("container-bag-load")).toHaveTextContent("3 / 500 lb · 3 items");
		expect(screen.queryByTestId("item-tor2")).toBeNull();
		fireEvent.press(screen.getByTestId("container-bag-header"));
		expect(screen.getByTestId("item-tor2")).toBeTruthy();
	});
});

describe("items", () => {
	it("drinks a potion: heals, logs the roll and lowers the count", async () => {
		jest.spyOn(Math, "random").mockReturnValue(0.99); // every die rolls its highest
		await renderPane();
		fireEvent.press(screen.getByTestId("item-pot"));
		expect(await screen.findByTestId("item-detail")).toBeTruthy();
		fireEvent.press(screen.getByText("Drink: roll 2d4 + 2"));
		await waitFor(() => expect(state().currentHp).toBe(20));
		expect(state().inventory.find((e) => e.id === "pot")!.quantity).toBe(1);
		expect(await screen.findByTestId("item-heal-total")).toHaveTextContent("+10");
		expect((charDb.addRollHistoryEntry as jest.Mock).mock.calls[0][0]).toMatchObject({ rollType: "healing", grandTotal: 10 });
	});

	it("won't heal a dead character", async () => {
		seed({ currentHp: 0, deathSaveFailures: 3 });
		await renderPane();
		fireEvent.press(screen.getByTestId("item-pot"));
		await screen.findByTestId("item-detail");
		fireEvent.press(screen.getByText("Drink: roll 2d4 + 2"));
		expect(await screen.findByTestId("item-heal-dead")).toBeTruthy();
		expect(state().currentHp).toBe(0);
		expect(state().inventory.find((e) => e.id === "pot")!.quantity).toBe(2);
	});

	it("changes the quantity from the detail card", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("item-tor"));
		fireEvent.press(await screen.findByTestId("item-qty-plus"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "tor")!.quantity).toBe(6));
	});

	it("refuses raising the quantity past the drag limit", async () => {
		// 84 lb of gear plus 3 × 55 lb of chain mail is 249 lb; a fourth passes the 300 lb drag limit.
		seed({ inventory: [...INVENTORY, entry("chain2", "chain", { quantity: 3 })] });
		await renderPane();
		fireEvent.press(screen.getByTestId("item-chain2"));
		fireEvent.press(await screen.findByTestId("item-qty-plus"));
		expect(await screen.findByTestId("item-qty-heavy")).toHaveTextContent(/Too heavy/);
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
		fireEvent.press(screen.getByTestId("item-qty-minus"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "chain2")!.quantity).toBe(2));
		expect(screen.queryByTestId("item-qty-heavy")).toBeNull();
	});

	it("refuses moving an item out of a Bag of Holding past the drag limit", async () => {
		// 84 lb of gear plus 3 × 55 lb of chain mail is 249 lb; 60 lb more from the bag passes 300 lb.
		seed({
			inventory: [...INVENTORY, entry("chain2", "chain", { quantity: 3 }), entry("bag", "bag"), entry("anvil", "custom", { containerId: "bag", customName: "Anvil", custom: { type: "Gear", weight: 60, costCp: 0, description: "" } })],
		});
		await renderPane();
		fireEvent.press(screen.getByTestId("container-bag-header"));
		fireEvent(screen.getByTestId("item-anvil"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-move"));
		fireEvent.press(await screen.findByTestId("item-action-loose"));
		expect(await screen.findByTestId("too-heavy")).toBeTruthy();
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
		expect(state().inventory.find((e) => e.id === "anvil")!.containerId).toBe("bag");
	});

	it("refuses an edit that makes a custom item too heavy to carry", async () => {
		seed({ inventory: [...INVENTORY, entry("anvil", "custom", { customName: "Anvil", custom: { type: "Gear", weight: 10, costCp: 0, description: "" } })] });
		await renderPane();
		fireEvent(screen.getByTestId("item-anvil"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-edit"));
		fireEvent.changeText(await screen.findByTestId("item-form-weight"), "500");
		fireEvent.press(screen.getByText("Save"));
		expect(await screen.findByTestId("too-heavy")).toBeTruthy();
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("refuses attuning a stored item when taking it out passes the drag limit", async () => {
		// 83 lb of gear, 165 lb of chain mail, a 5 lb bag and a 47 lb load: exactly the 300 lb limit.
		// Attuning takes the 1 lb cloak out of the bag.
		seed({
			inventory: [
				...INVENTORY.filter((e) => e.id !== "cloak"),
				entry("chain2", "chain", { quantity: 3 }),
				entry("bag", "bag"),
				entry("cloak", "cloak", { containerId: "bag" }),
				entry("load", "custom", { customName: "Load", custom: { type: "Gear", weight: 47, costCp: 0, description: "" } }),
			],
		});
		await renderPane();
		fireEvent.press(screen.getByTestId("container-bag-header"));
		fireEvent(screen.getByTestId("item-cloak"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-attune"));
		expect(await screen.findByTestId("too-heavy")).toBeTruthy();
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("shows an item's effects with a switch for each, and turns one off", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("item-cloak"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-effects"));
		expect(await screen.findByTestId("feature-effects")).toBeTruthy();
		expect(screen.getByText("+1 Armor Class")).toBeTruthy();
		expect(screen.getByLabelText("Whole item")).toBeTruthy();
		expect(screen.queryByTestId("feature-effects-note")).toBeNull();
		fireEvent(screen.getByTestId("feature-effect-0"), "valueChange", false);
		await waitFor(() => expect(useCharacterStore.getState().activeSettings.featureOverrides?.["item:cloak"]?.effectsOff).toHaveLength(1));
		expect(useCharacterStore.getState().resolvedEffects!.ac.bonuses).toBe(0);
		expect(useCharacterStore.getState().resolvedEffects!.flatBonuses.savingThrowAll).toBe(1);
	});

	it("says why an item's effects don't count", async () => {
		seed({ inventory: [...INVENTORY.filter((e) => e.id !== "cloak"), entry("cloak", "cloak")] });
		await renderPane();
		fireEvent(screen.getByTestId("item-cloak"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-effects"));
		expect(await screen.findByTestId("feature-effects-note")).toHaveTextContent("This item's effects don't count until it's worn or held and attuned.");
	});

	it("has no Effects for an item that changes nothing", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("item-tor"), "longPress");
		expect(await screen.findByTestId("item-actions")).toBeTruthy();
		expect(screen.queryByTestId("item-action-effects")).toBeNull();
	});

	it("keeps a weapon set's item when moving it next to a spare copy", async () => {
		seed({
			inventory: [...INVENTORY, entry("axe2", "axe", { containerId: "bp" })],
			loadouts: [{ id: "s", name: "Set", equippedItemIds: ["axe"] }],
		});
		await renderPane();
		fireEvent(screen.getByTestId("weapon-set-s-item-axe"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-move"));
		fireEvent.press(await screen.findByTestId("item-action-bp"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "axe")!.containerId).toBe("bp"));
		expect(state().loadouts[0].equippedItemIds).toEqual(["axe"]);
	});

	it("moves an item into a container from its actions", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("item-tor"), "longPress");
		expect(await screen.findByTestId("item-actions")).toBeTruthy();
		fireEvent.press(screen.getByTestId("item-action-move"));
		fireEvent.press(await screen.findByTestId("item-action-bp"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "tor")!.containerId).toBe("bp"));
	});

	it("shows Attune only for attunement items and Split only for stacks", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("item-axe"), "longPress");
		await screen.findByTestId("item-actions");
		expect(screen.queryByTestId("item-action-attune")).toBeNull();
		expect(screen.queryByTestId("item-action-split")).toBeNull();
		expect(screen.getByTestId("item-action-wear")).toHaveTextContent(/Equip/);
	});

	it("sells at half price", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("item-pot"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-sell"));
		expect(await screen.findByTestId("item-sell-count-note")).toHaveTextContent("Sells for 50 gp (half of 100 gp).");
		fireEvent.press(screen.getByText("Sell"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "pot")).toBeUndefined());
		expect(state().money).toEqual({ pp: 6, gp: 7, ep: 0, sp: 3, cp: 8 });
		expect(lastLog()).toMatchObject({ kind: "sell", note: "Sold 2 × Potion of Healing" });
	});

	it("takes a sold item out of its weapon sets", async () => {
		seed({ loadouts: [{ id: "s", name: "Set", equippedItemIds: ["axe", "tor"] }] });
		await renderPane();
		fireEvent(screen.getByTestId("weapon-set-s-item-axe"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-sell"));
		fireEvent.press(await screen.findByText("Sell"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "axe")).toBeUndefined());
		expect(state().loadouts[0].equippedItemIds).toEqual(["tor"]);
	});

	it("refuses selling a Bag of Holding when its contents would pass the drag limit", async () => {
		// 84 lb of gear, 165 lb of chain mail and a 5 lb bag: 254 lb. Selling the bag spills its 60 lb: 309 lb.
		seed({
			inventory: [
				...INVENTORY,
				entry("chain2", "chain", { quantity: 3 }),
				entry("bag", "bag"),
				entry("load", "custom", { containerId: "bag", customName: "Load", custom: { type: "Gear", weight: 60, costCp: 0, description: "" } }),
			],
		});
		await renderPane();
		fireEvent(screen.getByTestId("container-bag-header"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-sell"));
		fireEvent.press(await screen.findByText("Sell"));
		expect(await screen.findByTestId("too-heavy")).toBeTruthy();
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("deletes after asking, and a container's contents stay", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("container-bp-header"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-delete"));
		expect(await screen.findByText(/Its contents stay in the inventory/)).toBeTruthy();
		fireEvent.press(screen.getByText("Delete"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "bp")).toBeUndefined());
		expect(state().inventory.find((e) => e.id === "rat")!.containerId).toBeUndefined();
	});
});

describe("charges", () => {
	it("shows an item's charges and spends one", async () => {
		seed({ inventory: [...INVENTORY, entry("wand", "cloak", { charges: { current: 2, max: 7 } })] });
		await renderPane();
		expect(screen.getByLabelText(/Cloak of Protection, 1, .*2\/7 charges/)).toBeTruthy();
		fireEvent.press(screen.getByTestId("item-wand"));
		expect(await screen.findByText("2 / 7")).toBeTruthy();
		fireEvent.press(screen.getByTestId("item-charge-use"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "wand")!.charges).toEqual({ current: 1, max: 7 }));
		expect(await screen.findByText("1 / 7")).toBeTruthy();
	});
});

describe("editing a custom container", () => {
	it("moves the contents out when it stops being a container", async () => {
		const sack = entry("sack", "custom", {
			containerId: "bp",
			customName: "Sack",
			custom: { type: "Gear", weight: 0.5, costCp: 1, description: "", capacity: 30 },
		});
		seed({ inventory: [...INVENTORY, sack, entry("tor2", "torch", { quantity: 3, containerId: "sack" })] });
		await renderPane();
		fireEvent.press(screen.getByTestId("container-bp-header"));
		fireEvent(screen.getByTestId("container-sack-header"), "longPress");
		fireEvent.press(await screen.findByTestId("item-action-edit"));
		fireEvent(await screen.findByTestId("item-form-container"), "valueChange", false);
		fireEvent.press(screen.getByText("Save"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "sack")!.custom!.capacity).toBeUndefined());
		expect(state().inventory.find((e) => e.id === "tor2")!.containerId).toBe("bp");
	});
});

describe("Add item picker", () => {
	it("buys an item into a container", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "ration");
		expect(await screen.findByTestId("add-item-row-rations")).toBeTruthy();
		expect(screen.queryByTestId("add-item-row-torch")).toBeNull();
		fireEvent.press(screen.getByTestId("add-item-into-bp"));
		fireEvent(screen.getByTestId("add-item-pay"), "valueChange", true);
		fireEvent.press(screen.getByTestId("add-item-qty-plus"));
		fireEvent.press(screen.getByTestId("add-item-row-rations-add"));
		// 17.38 gp − 1 gp for two rations, kept in the fewest coins.
		await waitFor(() => expect(state().money).toEqual({ pp: 1, gp: 6, ep: 0, sp: 3, cp: 8 }));
		expect(state().inventory.find((e) => e.id === "rat")!.quantity).toBe(7);
		expect(screen.getByTestId("add-item-message")).toHaveTextContent("Bought 2 × Rations for 1 gp.");
		expect(lastLog()).toMatchObject({ kind: "buy", note: "Bought 2 × Rations" });
	});

	it("counts the coins spent when checking a purchase against the drag limit", async () => {
		// 1 lb short of the 300 lb drag limit, with 50 coins (1 lb) in the purse and coin weight on.
		seed({ inventory: [...INVENTORY, entry("chain2", "chain", { quantity: 3 }), entry("rope", "custom", { custom: { type: "Gear", weight: 50, costCp: 0, description: "" } })], money: { pp: 0, gp: 50, ep: 0, sp: 0, cp: 0 } });
		useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings!, trackCoinWeight: true } });
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "potion");
		fireEvent(screen.getByTestId("add-item-pay"), "valueChange", true);
		// The 0.5 lb potion costs all 50 gp, so the load drops by half a pound.
		fireEvent.press(await screen.findByTestId("add-item-row-potion-add"));
		expect(await screen.findByTestId("add-item-message")).toHaveTextContent("Bought 1 × Potion of Healing for 50 gp.");
	});

	it("opens an item's card from its name, and adds it from there", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "torch");
		fireEvent.press(await screen.findByTestId("add-item-row-torch-name"));
		expect(await screen.findByTestId("item-card")).toBeTruthy();
		expect(screen.getByTestId("compendium-item-body")).toBeTruthy();
		fireEvent.press(screen.getByText("+ Add"));
		await waitFor(() => expect(state().inventory.find((e) => e.id === "tor")!.quantity).toBe(6));
	});

	it("leaves out items from a source switched off in Settings", async () => {
		const settings = useSettingsStore.getState().settings!;
		useSettingsStore.setState({ settings: { ...settings, contentSources: { srd: false, open5e: false, homebrew: true, legacy2014: false } } });
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "torch");
		expect(await screen.findByTestId("add-item-none")).toBeTruthy();
		useSettingsStore.setState({ settings });
	});

	it("ignores a second Add while the first is still saving", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "torch");
		const add = await screen.findByTestId("add-item-row-torch-add");
		fireEvent.press(add);
		fireEvent.press(add);
		await waitFor(() => expect(screen.getByTestId("add-item-message")).toHaveTextContent("Added 1 × Torch."));
		expect(charDb.saveCharacterState).toHaveBeenCalledTimes(1);
		expect(state().inventory.find((e) => e.id === "tor")!.quantity).toBe(6);
		// Once saved, the next Add builds on it.
		fireEvent.press(add);
		await waitFor(() => expect(state().inventory.find((e) => e.id === "tor")!.quantity).toBe(7));
	});

	it("says when there isn't enough money, and adds nothing", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "cloak");
		fireEvent(screen.getByTestId("add-item-pay"), "valueChange", true);
		fireEvent.press(await screen.findByTestId("add-item-row-cloak-add"));
		expect(await screen.findByTestId("add-item-message")).toHaveTextContent("Not enough money: 1 × Cloak of Protection costs 500 gp.");
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("blocks adding past the drag limit with the rule on", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "chain");
		for (let i = 0; i < 3; i++) fireEvent.press(screen.getByTestId("add-item-qty-plus"));
		fireEvent.press(await screen.findByTestId("add-item-row-chain-add"));
		expect(await screen.findByTestId("add-item-message")).toHaveTextContent(/Too heavy/);
	});

	it("lets items into a Bag of Holding near the drag limit, since they add no weight", async () => {
		seed({ inventory: [...INVENTORY, entry("bag", "bag")] });
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.changeText(await screen.findByTestId("add-item-search"), "chain");
		for (let i = 0; i < 3; i++) fireEvent.press(screen.getByTestId("add-item-qty-plus"));
		fireEvent.press(screen.getByTestId("add-item-into-bag"));
		fireEvent.press(await screen.findByTestId("add-item-row-chain-add"));
		expect(await screen.findByTestId("add-item-message")).toHaveTextContent("Added 4 × Chain Mail.");
		await waitFor(() => expect(state().inventory.at(-1)).toMatchObject({ itemContentId: "chain", quantity: 4, containerId: "bag" }));
	});

	it("refuses a custom item past the drag limit and keeps the form open", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.press(await screen.findByTestId("add-item-custom"));
		fireEvent.changeText(await screen.findByTestId("item-form-name"), "Anvil");
		fireEvent.changeText(screen.getByTestId("item-form-weight"), "301");
		fireEvent.press(screen.getByText("Add"));
		expect(await screen.findByTestId("custom-item-heavy")).toBeTruthy();
		expect(screen.getByText(/Too heavy: that would take you past your 300 lb drag limit/)).toBeTruthy();
		expect(screen.getByTestId("custom-item", hidden)).toBeTruthy();
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("adds a custom item", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("inventory-add"));
		fireEvent.press(await screen.findByTestId("add-item-custom"));
		fireEvent.changeText(await screen.findByTestId("item-form-name"), "Lucky Coin");
		fireEvent.changeText(screen.getByTestId("item-form-weight"), "0.1");
		fireEvent.press(screen.getByText("Add"));
		await waitFor(() => expect(state().inventory.at(-1)).toMatchObject({ itemContentId: "custom", customName: "Lucky Coin", custom: { weight: 0.1 } }));
		expect(screen.getByTestId("inventory-pane", hidden)).toBeTruthy();
	});
});

describe("empty", () => {
	it("shows the empty state with + Add item", async () => {
		seed({ inventory: [] });
		await renderPane();
		expect(screen.getByTestId("inventory-empty")).toBeTruthy();
		expect(screen.getByText("Nothing carried")).toBeTruthy();
	});
});
