/**
 * The Add item picker (docs/UI_DESIGN.md, "Pickers"): search, category chips
 * (Weapons, Armor, Gear, Tools, Magic, Packs, Containers), rows with weight
 * and cost, Into (a container or loose), Qty, a Pay for it switch, and
 * + Custom item. Packs unpack into their items. With the over-capacity rule
 * on, adding past the drag limit is blocked.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Chip, Stepper, Switch, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { getAll } from "../../db/contentDb";
import { costToCp, priceCoins, priceText, spendCoins, type MoneySettings } from "../../engine/money";
import { isWeapon } from "../../engine/sheetStats";
import {
	addCustomItem,
	addItem,
	canCarry,
	carriedWeight,
	carryingLimits,
	containerInfo,
	isPack,
	itemFor,
	itemName,
	typeName,
	unpackPack,
} from "../../engine/inventory";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { CustomItemForm, customFromValues, EMPTY_EDIT_VALUES } from "./itemPopups";
import { currentInventory, formStyles, saveInventory, weightText } from "./inventoryShared";

/** Most rows the picker lists at once. */
export const ITEM_PICKER_LIMIT = 50;

/** The picker's category chips. */
export type ItemCategory = "all" | "weapons" | "armor" | "gear" | "tools" | "magic" | "packs" | "containers";

/** Chip labels, in order. */
const CATEGORIES: { value: ItemCategory; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "weapons", label: "Weapons" },
	{ value: "armor", label: "Armor" },
	{ value: "gear", label: "Gear" },
	{ value: "tools", label: "Tools" },
	{ value: "magic", label: "Magic" },
	{ value: "packs", label: "Packs" },
	{ value: "containers", label: "Containers" },
];

/** Item types that are magic even without a rarity. */
const MAGIC_TYPES = new Set(["wondrous-item", "ring", "rod", "staff", "wand"]);

/** Item types that aren't carried (mounts and vehicles). */
const NOT_CARRIED = new Set(["mount", "land-vehicle", "waterborne-vehicle"]);

/**
 * Whether an item is a container, by its text.
 *
 * @param item - The item.
 * @returns True when it holds a weight of things.
 */
function isContainerItem(item: ContentItem): boolean {
	return !!containerInfo({ id: "", itemContentId: item.id, quantity: 1, equipped: false, attuned: false }, item);
}

/**
 * Whether an item belongs to a category.
 *
 * @param item - The item.
 * @param category - The chip.
 * @returns True when it matches.
 */
export function inCategory(item: ContentItem, category: ItemCategory): boolean {
	const magic = !!item.rarity || MAGIC_TYPES.has(item.type);
	switch (category) {
		case "all":
			return true;
		case "weapons":
			return isWeapon(item) && !magic;
		case "armor":
			return item.baseAc !== null && !magic;
		case "tools":
			return item.type === "tools";
		case "magic":
			return magic;
		case "packs":
			return isPack(item);
		case "containers":
			return isContainerItem(item);
		case "gear":
			return !magic && !isWeapon(item) && item.baseAc === null && item.type !== "tools" && !isPack(item);
	}
}

/**
 * Opens the Add item picker.
 *
 * Side effects: opens a popup; adding saves the inventory (and the purse and money log when paying).
 *
 * @param popup - The popup controller.
 * @param category - The chip to start on.
 * @param size - The character's size, for the drag limit.
 */
export function openAddItemPicker(popup: PopupController, category: ItemCategory = "all", size: string | null = null): void {
	popup.open({
		title: category === "containers" ? "Add container" : "Add item",
		subtitle: "Inventory",
		testID: "add-item",
		children: <AddItemPanel initialCategory={category} size={size} popup={popup} />,
		actions: [{ label: "Done" }],
	});
}

/**
 * The picker's body. Loads every item when it opens.
 *
 * Side effect: reads contentItems; adding saves the character's state.
 *
 * @param props.initialCategory - The chip to start on.
 * @param props.size - The character's size.
 * @param props.popup - The popup controller (for + Custom item).
 * @returns The panel.
 */
function AddItemPanel({ initialCategory, size, popup }: { initialCategory: ItemCategory; size: string | null; popup: PopupController }) {
	const t = useTheme();
	const inventory = useCharacterStore((s) => s.activeState?.inventory ?? []);
	const [all, setAll] = useState<ContentItem[] | null>(null);
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState<ItemCategory>(initialCategory);
	const [into, setInto] = useState<string | null>(null);
	const [qty, setQty] = useState(1);
	const [pay, setPay] = useState(false);
	const [message, setMessage] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		getAll<ContentItem>("contentItems")
			.then((rows) => !cancelled && setAll(rows.filter((r) => !NOT_CARRIED.has(r.type)).sort((a, b) => a.name.localeCompare(b.name))))
			.catch(() => !cancelled && setAll([]));
		return () => {
			cancelled = true;
		};
	}, []);

	const byId: Record<string, ContentItem> = {};
	for (const i of all ?? []) byId[i.id] = i;
	const containers = inventory.filter((e) => containerInfo(e, itemFor(e, byId)));
	const q = query.trim().toLowerCase();
	const matches = (all ?? []).filter((i) => inCategory(i, category) && (!q || i.name.toLowerCase().includes(q)));
	const shown = matches.slice(0, ITEM_PICKER_LIMIT);

	/**
	 * Adds an item with the picker's settings and shows the result.
	 *
	 * Side effect: saves the character's state.
	 * @param item - The item.
	 */
	const add = (item: ContentItem) => setMessage(addToInventory(item, qty, category === "containers" ? null : into, pay, byId, all ?? [], size));

	return (
		<View testID="add-item-panel">
			<TextInput
				value={query}
				onChangeText={setQuery}
				placeholder="Search items"
				placeholderTextColor={t.muted}
				accessibilityLabel="Search items"
				style={[formStyles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				testID="add-item-search"
			/>
			<View style={styles.chips}>
				{CATEGORIES.map((c) => (
					<Chip
						key={c.value}
						label={c.label}
						variant={category === c.value ? "filled" : "outline"}
						onPress={() => setCategory(c.value)}
						testID={`add-item-cat-${c.value}`}
					/>
				))}
			</View>
			{category !== "containers" && containers.length ? (
				<>
					<Text style={[formStyles.label, { color: t.accent }]}>Into</Text>
					<View style={styles.chips}>
						<Chip label="Loose" variant={into === null ? "filled" : "outline"} onPress={() => setInto(null)} testID="add-item-into-loose" />
						{containers.map((c) => (
							<Chip
								key={c.id}
								label={itemName(c, itemFor(c, byId))}
								variant={into === c.id ? "filled" : "outline"}
								onPress={() => setInto(c.id)}
								testID={`add-item-into-${c.id}`}
							/>
						))}
					</View>
				</>
			) : null}
			<View style={styles.controls}>
				<View style={styles.control}>
					<Text style={[formStyles.lineLabel, { color: t.ink }]}>Qty</Text>
					<Stepper value={qty} min={1} max={999} onChange={setQty} accessibilityLabel="Quantity" testID="add-item-qty" />
				</View>
				<View style={styles.control}>
					<Text style={[formStyles.lineLabel, { color: t.ink }]}>Pay for it</Text>
					<Switch value={pay} onValueChange={setPay} accessibilityLabel="Pay for it" testID="add-item-pay" />
				</View>
			</View>
			{message ? (
				<Text style={[formStyles.note, { color: t.accent }]} testID="add-item-message">
					{message}
				</Text>
			) : null}
			{all === null ? (
				<Text style={[formStyles.note, { color: t.muted }]}>Loading items…</Text>
			) : shown.length === 0 ? (
				<Text style={[formStyles.note, { color: t.muted }]} testID="add-item-none">
					{q ? `No match for “${query.trim()}”.` : "No items in this category."}
				</Text>
			) : (
				shown.map((item) => (
					<View key={item.id} style={[styles.row, { borderBottomColor: t.border }]} testID={`add-item-row-${item.id}`}>
						<View style={styles.rowText}>
							<Text style={[styles.name, { color: t.ink }]}>{item.name}</Text>
							<Text style={[styles.sub, { color: t.muted }]}>
								{[typeName(item.type), weightText(item.weight), priceText(costToCp(item.cost))].join(" · ")}
							</Text>
						</View>
						<Chip label="+ Add" size="md" onPress={() => add(item)} testID={`add-item-row-${item.id}-add`} />
					</View>
				))
			)}
			{matches.length > ITEM_PICKER_LIMIT ? (
				<Text style={[formStyles.note, { color: t.muted }]} testID="add-item-more">
					{matches.length - ITEM_PICKER_LIMIT} more; search to narrow the list.
				</Text>
			) : null}
			<Touchable
				onPress={() => openCustomItem(popup, category === "containers", category === "containers" ? null : into, byId, size)}
				accessibilityLabel="Custom item"
				style={[styles.custom, { borderColor: t.accent }]}
				testID="add-item-custom"
			>
				<Text style={[styles.customText, { color: t.accent }]}>+ Custom item</Text>
			</Touchable>
		</View>
	);
}

/**
 * The money settings in effect, read from the store.
 *
 * @returns The settings.
 */
function moneySettings(): MoneySettings {
	const s = useSettingsStore.getState().settings;
	return { coinHandling: s?.coinHandling ?? "lowest", usePlatinum: s?.usePlatinum ?? true, useElectrum: s?.useElectrum ?? false };
}

/**
 * Checks a new inventory against the drag limit, when the over-capacity rule
 * is on. Compares the load before and after, so items going into a Bag of
 * Holding add nothing.
 *
 * @param inventory - The inventory after the change.
 * @param byId - Every item by id.
 * @param size - The character's size.
 * @returns Why it's refused ("Too heavy: …"), or null when it's allowed.
 */
function tooHeavy(inventory: InventoryEntry[], byId: Record<string, ContentItem>, size: string | null): string | null {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const scores = store.effectiveScores;
	if (!state || !scores) return null;
	const settings = useSettingsStore.getState().settings;
	const purse = settings?.trackCoinWeight ? state.money : undefined;
	const limits = carryingLimits(scores.STR, size);
	const now = carriedWeight(state.inventory, byId, purse);
	const adding = carriedWeight(inventory, byId, purse) - now;
	if (canCarry(now, adding, limits, settings?.overCapacityRule ?? true)) return null;
	return `Too heavy: that would take you past your ${limits.drag} lb drag limit.`;
}

/**
 * Adds an item (or unpacks a pack), paying for it when asked.
 *
 * Side effects: saves the character's state; when paying, writes the money log.
 *
 * @param item - The item.
 * @param qty - How many.
 * @param into - The container's entry id, or null for loose.
 * @param pay - Spend the price from the purse.
 * @param byId - Every item by id.
 * @param all - Every item (to unpack packs).
 * @param size - The character's size.
 * @returns A message for the picker: what was added, or why not.
 */
export function addToInventory(
	item: ContentItem,
	qty: number,
	into: string | null,
	pay: boolean,
	byId: Record<string, ContentItem>,
	all: ContentItem[],
	size: string | null,
): string {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const scores = store.effectiveScores;
	if (!state || !scores) return "No character is open.";
	let inventory: InventoryEntry[] = state.inventory;
	const missing: string[] = [];
	for (let i = 0; i < (isPack(item) ? qty : 1); i++) {
		if (isPack(item)) {
			const r = unpackPack(inventory, item, all, into);
			inventory = r.inventory;
			missing.push(...r.missing);
		} else inventory = addItem(inventory, item.id, qty, into);
	}
	const heavy = tooHeavy(inventory, byId, size);
	if (heavy) return heavy;
	const label = `${qty} × ${item.name}`;
	const missingNote = missing.length ? ` Not found: ${[...new Set(missing)].join(", ")}.` : "";
	if (!pay) {
		void saveInventory(inventory);
		return `Added ${label}.${missingNote}`;
	}
	const cost = costToCp(item.cost) * qty;
	const money = moneySettings();
	const coins = priceCoins(cost, money);
	const spent = spendCoins(state.money, coins, money);
	if (!spent.ok) return `Not enough money: ${label} costs ${priceText(cost)}.`;
	void store.saveMoneyChange({ ...state, inventory, money: spent.after }, { kind: "buy", coins, note: `Bought ${label}` });
	return `Bought ${label} for ${priceText(cost)}.${missingNote}`;
}

/**
 * Opens + Custom item (or a custom container).
 *
 * Side effects: opens a popup; Add saves the inventory, or, past the drag
 * limit, opens a "Too heavy" notice and leaves the form open.
 *
 * @param popup - The popup controller.
 * @param container - Start with the container fields on.
 * @param into - Where to put it, or null for loose.
 * @param byId - Every item by id (for the load).
 * @param size - The character's size (for the drag limit).
 */
export function openCustomItem(
	popup: PopupController,
	container: boolean,
	into: string | null,
	byId: Record<string, ContentItem>,
	size: string | null,
): void {
	let values = { ...EMPTY_EDIT_VALUES };
	const close = popup.open({
		title: container ? "Custom container" : "Custom item",
		subtitle: "Inventory",
		testID: "custom-item",
		children: <CustomItemForm initial={values} container={container} onChange={(v) => (values = v)} />,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Add",
				closes: false,
				onPress: () => {
					const name = values.name.trim() || (container ? "Container" : "Custom item");
					const inventory = addCustomItem(currentInventory(), name, customFromValues(values), 1, into);
					const heavy = tooHeavy(inventory, byId, size);
					if (heavy) {
						popup.open({
							title: "Too heavy",
							subtitle: name,
							testID: "custom-item-heavy",
							children: <Notice text={heavy} />,
							actions: [{ label: "OK", variant: "secondary" }],
						});
						return;
					}
					void saveInventory(inventory);
					close();
				},
			},
		],
	});
}

/**
 * A one-line notice in the theme's ink.
 *
 * @param props.text - The text.
 * @returns The notice.
 */
function Notice({ text }: { text: string }) {
	const t = useTheme();
	return <Text style={[formStyles.note, { color: t.ink }]}>{text}</Text>;
}

const styles = StyleSheet.create({
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
	controls: { flexDirection: "row", justifyContent: "space-between", marginTop: 10, flexWrap: "wrap", gap: 10 },
	control: { flexDirection: "row", alignItems: "center", gap: 8 },
	row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
	rowText: { flex: 1 },
	name: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	sub: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	custom: { borderWidth: 1.5, borderStyle: "dashed", borderRadius: 999, paddingVertical: 12, alignItems: "center", marginTop: 12 },
	customText: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
});
