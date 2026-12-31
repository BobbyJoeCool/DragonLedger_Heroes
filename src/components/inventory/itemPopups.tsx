/**
 * The Inventory pane's item popups: item detail (text, weight, value,
 * location, a quantity stepper and a Drink/Use button for healing items),
 * the long-press actions list, and the popups those actions open: Move to…,
 * Split stack, Edit, Sell (half price) and Delete.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Stepper, Switch, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { DieFace } from "../rolls/RollViews";
import { rollDice } from "../../engine/dice";
import { effectiveMaxHp } from "../../engine/hp";
import { isDead } from "../../engine/vitals";
import { recordStateChange } from "../character/stateHistory";
import { openFeatureEffects } from "../notes/featurePopups";
import { addCoins, priceCoins, priceText } from "../../engine/money";
import { isWeapon } from "../../engine/sheetStats";
import {
	attunementCount,
	containerInfo,
	attunementCap,
	deleteItem,
	healingRoll,
	itemFor,
	pruneLoadouts,
	spendCharge,
	itemName,
	itemValueCp,
	moveItem,
	moveTargets,
	setQuantity,
	splitStack,
	toggleAttune,
	toggleWear,
	typeName,
	unitWeight,
	actionVerb,
	wearReplaces,
} from "../../engine/inventory";
import { itemEffectList } from "../../engine/itemEffects";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { currentInventory, dragLimitBlock, formStyles, saveInventory, weightText } from "./inventoryShared";

/** Content rows by id. */
type Items = Record<string, ContentItem>;

/**
 * Finds an entry in the latest inventory.
 *
 * @param entryId - The entry id.
 * @returns The entry, or null when it's gone.
 */
function liveEntry(entryId: string): InventoryEntry | null {
	return currentInventory().find((e) => e.id === entryId) ?? null;
}

/**
 * Where an entry is, in words.
 *
 * @param entry - The entry.
 * @param items - Content rows by id.
 * @returns "Worn", "Backpack" or "Inventory (loose)".
 */
export function locationText(entry: InventoryEntry, items: Items): string {
	if (entry.equipped) return entry.attuned ? "Worn, attuned" : "Worn";
	const container = entry.containerId ? currentInventory().find((e) => e.id === entry.containerId) : null;
	if (container) return itemName(container, itemFor(container, items));
	return "Inventory (loose)";
}

/**
 * The ids of every entry in a weapon set, from the latest state.
 *
 * @returns The ids.
 */
function setItemIds(): Set<string> {
	const loadouts = useCharacterStore.getState().activeState?.loadouts ?? [];
	return new Set(loadouts.flatMap((l) => l.equippedItemIds));
}

/**
 * Saves a new inventory unless it would pass the drag limit (with the
 * over-capacity rule on), in which case it opens a "Too heavy" notice.
 * Moving an item out of a Bag of Holding, or wearing it, can raise the load.
 *
 * Side effects: saves the character's state, or opens a popup.
 *
 * @param popup - The popup controller.
 * @param inventory - The inventory after the change.
 * @param items - Content rows by id.
 * @param size - The character's size.
 */
export function saveIfCarryable(popup: PopupController, inventory: InventoryEntry[], items: Items, size: string | null): void {
	const heavy = dragLimitBlock(inventory, items, size);
	if (!heavy) {
		void saveInventory(inventory);
		return;
	}
	showTooHeavy(popup, heavy);
}

/**
 * Opens the "Too heavy" notice.
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param text - Why the change is refused.
 */
function showTooHeavy(popup: PopupController, text: string): void {
	popup.open({
		title: "Too heavy",
		subtitle: "Carrying",
		testID: "too-heavy",
		children: <TooHeavyNote text={text} />,
		actions: [{ label: "OK", variant: "secondary" }],
	});
}

/**
 * The "Too heavy" notice's text.
 *
 * @param props.text - Why it's refused.
 * @returns The text.
 */
function TooHeavyNote({ text }: { text: string }) {
	const t = useTheme();
	return <Text style={[formStyles.note, { color: t.ink }]}>{text}</Text>;
}

// ─── Detail ─────────────────────────────────────────────────────────────────

/**
 * Opens an item's detail card. Healing items get a Drink/Use button that
 * rolls, heals and lowers the count.
 *
 * Side effects: opens a popup; the stepper and the Drink button save the character's state.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit when raising the quantity).
 */
export function openItemDetail(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const item = itemFor(entry, items);
	const heal = healingRoll(item);
	popup.open({
		title: itemName(entry, item),
		subtitle: [item ? typeName(item.type) : "Item", item?.rarity ? typeName(item.rarity) : null].filter(Boolean).join(" · "),
		testID: "item-detail",
		children: <ItemDetailPanel entryId={entryId} items={items} size={size} />,
		actions: [
			{ label: "Close", variant: "secondary" },
			...(heal && item ? [{ label: `${actionVerb(item)}: roll ${heal.label}`, onPress: () => applyHealingItem(popup, entryId, items) }] : []),
		],
	});
}

/**
 * The detail card's body: text, stat lines (charges included), a Use a
 * charge button for charged items, and a quantity stepper. Follows the live entry.
 *
 * Side effect: the stepper and Use a charge save the inventory. Raising the
 * quantity past the drag limit is refused, with a note.
 *
 * @param props.entryId - The entry.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size.
 * @returns The body, or a note once the item is gone.
 */
function ItemDetailPanel({ entryId, items, size }: { entryId: string; items: Items; size: string | null }) {
	const t = useTheme();
	const [heavy, setHeavy] = useState<string | null>(null);
	const entry = useCharacterStore((s) => s.activeState?.inventory.find((e) => e.id === entryId) ?? null);
	if (!entry) return <Text style={[formStyles.note, { color: t.muted }]}>This item is no longer in the inventory.</Text>;
	const item = itemFor(entry, items);
	const info = containerInfo(entry, item);
	/**
	 * One stat line.
	 *
	 * @param label - The label.
	 * @param value - The value.
	 * @returns The line.
	 */
	const line = (label: string, value: string) => (
		<View key={label} style={[formStyles.line, { borderBottomColor: t.border }]}>
			<Text style={[formStyles.lineLabel, { color: t.ink }]}>{label}</Text>
			<Text style={[formStyles.lineValue, { color: t.ink }]}>{value}</Text>
		</View>
	);
	return (
		<View testID="item-detail-body">
			{item?.description ? <Text style={[styles.text, { color: t.ink }]}>{item.description}</Text> : null}
			<View style={[styles.lines, { backgroundColor: t.surface }]}>
				{line("Weight", `${weightText(unitWeight(entry, item))}${entry.quantity > 1 ? " each" : ""}`)}
				{line("Value", priceText(itemValueCp(entry, item)))}
				{info ? line("Holds", `${info.capacity} lb${info.contentsWeightless ? ", contents weightless" : ""}`) : null}
				{entry.charges ? line("Charges", `${entry.charges.current} / ${entry.charges.max}`) : null}
				{line("Location", locationText(entry, items))}
			</View>
			{entry.charges ? (
				<View style={styles.stepper}>
					<Button
						label="Use a charge"
						variant="secondary"
						disabled={entry.charges.current <= 0}
						onPress={() => void saveInventory(spendCharge(currentInventory(), entryId))}
						testID="item-charge-use"
					/>
				</View>
			) : null}
			<View style={styles.stepper}>
				<Stepper
					value={entry.quantity}
					min={1}
					max={9999}
					size="lg"
					onChange={(q) => {
						const inventory = setQuantity(currentInventory(), entryId, q);
						const blocked = q > entry.quantity ? dragLimitBlock(inventory, items, size) : null;
						setHeavy(blocked);
						if (!blocked) void saveInventory(inventory);
					}}
					accessibilityLabel="Quantity"
					testID="item-qty"
				/>
			</View>
			{heavy ? (
				<Text style={[formStyles.note, { color: t.danger }]} testID="item-qty-heavy">
					{heavy}
				</Text>
			) : null}
		</View>
	);
}

/**
 * Uses a healing item: rolls its dice, heals (up to max HP), logs the roll,
 * lowers the count, and shows the result.
 *
 * Side effects: saves the character's state, inserts a Roll history row, opens a popup.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 */
function applyHealingItem(popup: PopupController, entryId: string, items: Items): void {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const entry = liveEntry(entryId);
	if (!state || !entry) return;
	const item = itemFor(entry, items);
	const heal = healingRoll(item);
	if (!item || !heal) return;
	if (isDead(state)) {
		popup.open({
			title: item.name,
			subtitle: "Can't heal",
			testID: "item-heal-dead",
			children: <TooHeavyNote text="The character is dead. Use Revive in the Hit Points box for a raise-dead ruling." />,
			actions: [{ label: "OK", variant: "secondary" }],
		});
		return;
	}
	const [count, sides] = heal.dice.split("d").map(Number);
	const rolls = rollDice(count, sides);
	const total = rolls.reduce((a, b) => a + b, 0) + heal.bonus;
	const maxHp = effectiveMaxHp(store.computedMaxHp, state.maxHpOverride);
	const currentHp = Math.max(state.currentHp, Math.min(maxHp, state.currentHp + total));
	const inventory = setQuantity(state.inventory, entryId, entry.quantity - 1);
	const next = { ...state, currentHp, inventory };
	void store.saveState(next);
	void recordStateChange(
		{
			rollType: "healing",
			label: `${actionVerb(item)}: ${item.name}`,
			components: [{ label: item.name, formula: heal.dice, rolls, subtotal: rolls.reduce((a, b) => a + b, 0) }],
			grandTotal: total,
			advantageState: null,
			rawD20Rolls: null,
			modifiers: heal.bonus ? [{ label: "Bonus", amount: heal.bonus }] : null,
			context: { before: { currentHp: state.currentHp }, after: { currentHp } },
		},
		state,
		next,
	);
	popup.open({
		title: item.name,
		subtitle: "Healed",
		testID: "item-heal-result",
		children: <HealResult rolls={rolls} bonus={heal.bonus} total={total} currentHp={currentHp} maxHp={maxHp} left={entry.quantity - 1} />,
		actions: [{ label: "Done", variant: "secondary" }],
	});
}

/**
 * The healing result card: the dice, the total and HP after.
 *
 * @param props.rolls - Dice rolled.
 * @param props.bonus - Flat bonus.
 * @param props.total - HP regained (before the max HP cap).
 * @param props.currentHp - HP after.
 * @param props.maxHp - Max HP.
 * @param props.left - Items left in the stack.
 * @returns The card.
 */
function HealResult({ rolls, bonus, total, currentHp, maxHp, left }: { rolls: number[]; bonus: number; total: number; currentHp: number; maxHp: number; left: number }) {
	const t = useTheme();
	return (
		<View style={styles.result}>
			<View style={styles.dice}>
				{rolls.map((r, i) => (
					<DieFace key={i} value={r} />
				))}
			</View>
			<Text style={[styles.total, { color: t.accent, fontFamily: t.fontDisplay }]} testID="item-heal-total">
				+{total}
			</Text>
			<Text style={[formStyles.previewText, { color: t.ink }]} testID="item-heal-summary">
				({rolls.join(" + ")}){bonus ? ` + ${bonus}` : ""} → HP {currentHp} / {maxHp}, {left} left
			</Text>
		</View>
	);
}

// ─── Actions ────────────────────────────────────────────────────────────────

/** One row of the actions list. */
interface ActionRow {
	key: string;
	icon: string;
	label: string;
	hint?: string;
	danger?: boolean;
	run: () => void;
}

/**
 * Opens an item's long-press actions. Which actions show depends on the item:
 * Wear/equip for things you wear or wield, Attune for attunement items, Split
 * for stacks, Move to… when there's somewhere to go, Effects when it changes numbers.
 *
 * Side effects: opens a popup; each action saves the character's state or opens another popup.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit).
 */
export function openItemActions(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const inventory = currentInventory();
	const item = itemFor(entry, items);
	const name = itemName(entry, item);
	const isContainer = !!containerInfo(entry, item);
	const targets = moveTargets(inventory, entryId, items);
	const rows: ActionRow[] = [];
	if (!isContainer) {
		const replaces = wearReplaces(inventory, entryId, items);
		const wearWord = item && isWeapon(item) ? "Equip" : "Wear / equip";
		rows.push({
			key: "wear",
			icon: "⚔",
			label: entry.equipped ? (item && isWeapon(item) ? "Unequip" : "Take off") : wearWord,
			hint: replaces.length ? `replaces ${replaces.join(", ")}` : undefined,
			run: () => saveIfCarryable(popup, toggleWear(currentInventory(), entryId, items).inventory, items, size),
		});
	}
	if (targets.length || entry.containerId) {
		const names = targets.map((c) => itemName(c, itemFor(c, items)));
		rows.push({
			key: "move",
			icon: "↳",
			label: "Move to…",
			hint: [entry.containerId ? "Loose" : null, ...names].filter(Boolean).join(" · "),
			run: () => openMoveTo(popup, entryId, items, size),
		});
	}
	if (entry.quantity > 1) rows.push({ key: "split", icon: "✂", label: "Split stack", run: () => openSplit(popup, entryId, items) });
	if (item?.requiresAttunement) {
		const used = attunementCount(inventory);
		/**
		 * The attunement limit now.
		 *
		 * @returns How many items.
		 */
		const cap = () => attunementCap(useCharacterStore.getState().activeState?.numberOverrides ?? {});
		rows.push({
			key: "attune",
			icon: "✦",
			label: entry.attuned ? "End attunement" : "Attune",
			hint: `${used} / ${cap()} used`,
			run: () => {
				if (!entry.attuned && attunementCount(currentInventory()) >= cap()) {
					popup.open({
						title: "Attunement full",
						subtitle: name,
						testID: "item-attune-full",
						children: <Text style={[formStyles.previewText]}>{`You can be attuned to ${cap()} ${cap() === 1 ? "item" : "items"}, and you already are. End attunement to one first.`}</Text>,
						actions: [{ label: "OK" }],
					});
					return;
				}
				saveIfCarryable(popup, toggleAttune(currentInventory(), entryId, cap()), items, size);
			},
		});
	}
	const effect = itemEffectList([entry], items, useCharacterStore.getState().activeClasses)[0];
	if (effect) rows.push({ key: "effects", icon: "±", label: "Effects", hint: "switch off or on", run: () => openFeatureEffects(popup, effect.source) });
	rows.push({ key: "edit", icon: "✎", label: "Edit", run: () => openEditItem(popup, entryId, items, size) });
	rows.push({ key: "sell", icon: "◎", label: "Sell", hint: "half price", run: () => openSell(popup, entryId, items, size) });
	rows.push({ key: "delete", icon: "✕", label: "Delete", danger: true, run: () => openDelete(popup, entryId, items, size) });

	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: name,
		subtitle: "Item actions",
		testID: "item-actions",
		children: <ActionList rows={rows} onPick={(r) => { close(); r.run(); }} />,
	});
}

/**
 * The actions list.
 *
 * @param props.rows - The actions.
 * @param props.onPick - Called with the action tapped.
 * @returns The list.
 */
function ActionList({ rows, onPick }: { rows: ActionRow[]; onPick: (r: ActionRow) => void }) {
	const t = useTheme();
	return (
		<View style={[styles.actions, { backgroundColor: t.surface }]}>
			{rows.map((r) => (
				<Touchable
					key={r.key}
					onPress={() => onPick(r)}
					accessibilityLabel={r.hint ? `${r.label}, ${r.hint}` : r.label}
					style={[styles.actionRow, { borderBottomColor: t.border }]}
					testID={`item-action-${r.key}`}
				>
					<Text style={[styles.actionIcon, { color: r.danger ? t.danger : t.accent }]}>{r.icon}</Text>
					<Text style={[styles.actionLabel, { color: r.danger ? t.danger : t.ink }]}>{r.label}</Text>
					{r.hint ? (
						<Text style={[styles.actionHint, { color: t.muted }]} numberOfLines={1}>
							{r.hint}
						</Text>
					) : null}
				</Touchable>
			))}
		</View>
	);
}

/**
 * Opens Move to…: loose, or any container the item can go into.
 *
 * Side effects: opens a popup; picking a place saves the inventory.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit).
 */
export function openMoveTo(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const targets = moveTargets(currentInventory(), entryId, items);
	const rows: ActionRow[] = [
		...(entry.containerId || entry.equipped
			? [{ key: "loose", icon: "↳", label: "Inventory (loose)", run: () => saveIfCarryable(popup, moveItem(currentInventory(), entryId, null, setItemIds()), items, size) }]
			: []),
		...targets.map((c) => ({
			key: c.id,
			icon: "↳",
			label: itemName(c, itemFor(c, items)),
			run: () => saveIfCarryable(popup, moveItem(currentInventory(), entryId, c.id, setItemIds()), items, size),
		})),
	];
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: "Move to…",
		subtitle: itemName(entry, itemFor(entry, items)),
		testID: "item-move",
		children: <ActionList rows={rows} onPick={(r) => { close(); r.run(); }} />,
	});
}

/**
 * Opens Split stack: how many to split off.
 *
 * Side effects: opens a popup; Split saves the inventory.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 */
function openSplit(popup: PopupController, entryId: string, items: Items): void {
	const entry = liveEntry(entryId);
	if (!entry || entry.quantity < 2) return;
	let count = Math.floor(entry.quantity / 2);
	popup.open({
		title: "Split stack",
		subtitle: itemName(entry, itemFor(entry, items)),
		testID: "item-split",
		children: <CountPanel initial={count} max={entry.quantity - 1} label="Split off" onChange={(n) => (count = n)} testID="item-split-count" />,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{ label: "Split", onPress: () => void saveInventory(splitStack(currentInventory(), entryId, count)) },
		],
	});
}

/**
 * A count stepper with a label.
 *
 * @param props.initial - Starting count.
 * @param props.max - Highest count.
 * @param props.label - Text before the stepper.
 * @param props.onChange - Called with every change.
 * @param props.note - Text under the stepper for the current count, or omitted.
 * @param props.testID - Stepper test id.
 * @returns The panel.
 */
function CountPanel({
	initial,
	max,
	label,
	onChange,
	note,
	testID,
}: {
	initial: number;
	max: number;
	label: string;
	onChange: (n: number) => void;
	note?: (n: number) => string;
	testID: string;
}) {
	const t = useTheme();
	const [n, setN] = useState(initial);
	return (
		<View style={styles.countPanel}>
			<Text style={[formStyles.lineLabel, { color: t.ink }]}>{label}</Text>
			<Stepper
				value={n}
				min={1}
				max={max}
				size="lg"
				onChange={(v) => {
					setN(v);
					onChange(v);
				}}
				accessibilityLabel={label}
				testID={testID}
			/>
			{note ? (
				<Text style={[formStyles.previewText, { color: t.ink }]} testID={`${testID}-note`}>
					{note(n)}
				</Text>
			) : null}
		</View>
	);
}

/**
 * Opens Sell: how many, for half the item's value.
 *
 * Side effects: opens a popup; Sell saves the inventory and purse and writes the money log.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit).
 */
function openSell(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const item = itemFor(entry, items);
	const name = itemName(entry, item);
	const each = Math.floor(itemValueCp(entry, item) / 2);
	let count = entry.quantity;
	popup.open({
		title: `Sell ${name}`,
		subtitle: "Half price",
		testID: "item-sell",
		children: (
			<CountPanel
				initial={count}
				max={entry.quantity}
				label="How many"
				onChange={(n) => (count = n)}
				note={(n) => (each > 0 ? `Sells for ${priceText(each * n)} (half of ${priceText(each * 2 * n)}).` : "It has no listed value.")}
				testID="item-sell-count"
			/>
		),
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{ label: "Sell", onPress: () => sellItem(popup, entryId, count, each * count, `Sold ${count} × ${name}`, items, size) },
		],
	});
}

/**
 * Sells items: removes them and adds the coins.
 *
 * Side effects: saves the character's state and writes the money log; or,
 * when the result would pass the drag limit (a sold Bag of Holding's contents
 * spill out, or the coins weigh too much), opens a "Too heavy" notice instead.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param count - How many.
 * @param cp - Coins received, in copper.
 * @param note - Log note.
 * @param items - Content rows by id.
 * @param size - The character's size.
 */
function sellItem(popup: PopupController, entryId: string, count: number, cp: number, note: string, items: Items, size: string | null): void {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const entry = liveEntry(entryId);
	if (!state || !entry) return;
	const settings = useSettingsStore.getState().settings;
	const money = { coinHandling: settings?.coinHandling ?? "lowest", usePlatinum: settings?.usePlatinum ?? true, useElectrum: settings?.useElectrum ?? false } as const;
	const coins = priceCoins(cp, money);
	const inventory = setQuantity(state.inventory, entryId, entry.quantity - count);
	const after = addCoins(state.money, coins, money).after;
	const heavy = dragLimitBlock(inventory, items, size, after);
	if (heavy) {
		showTooHeavy(popup, heavy);
		return;
	}
	void store.saveMoneyChange(
		{ ...state, inventory, loadouts: pruneLoadouts(state.loadouts, inventory), money: after },
		{ kind: "sell", coins, note },
	);
}

/**
 * Opens Delete, asking first. A container's contents move out.
 *
 * Side effects: opens a popup; Delete saves the inventory, unless contents
 * spilling out of a Bag of Holding would pass the drag limit.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit).
 */
function openDelete(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const item = itemFor(entry, items);
	const isContainer = !!containerInfo(entry, item);
	popup.open({
		title: `Delete ${itemName(entry, item)}?`,
		subtitle: "Item",
		testID: "item-delete",
		children: (
			<Text style={formStyles.previewText}>
				{isContainer ? "Its contents stay in the inventory, where the container was." : `All ${entry.quantity} go.`}
			</Text>
		),
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{ label: "Delete", onPress: () => saveIfCarryable(popup, deleteItem(currentInventory(), entryId), items, size) },
		],
	});
}

// ─── Edit ───────────────────────────────────────────────────────────────────

/** The Edit form's values. */
interface EditValues {
	name: string;
	type: string;
	weight: string;
	value: string;
	description: string;
	capacity: string;
	weightless: boolean;
}

/**
 * Opens Edit: the name for any item; type, weight, value, text and container
 * details for a custom item.
 *
 * Side effects: opens a popup; Save saves the inventory. A custom container
 * saved without a capacity stops being a container, and its contents move to
 * where it sits. An edit that would pass the drag limit isn't saved.
 *
 * @param popup - The popup controller.
 * @param entryId - The entry.
 * @param items - Content rows by id.
 * @param size - The character's size (for the drag limit).
 */
function openEditItem(popup: PopupController, entryId: string, items: Items, size: string | null): void {
	const entry = liveEntry(entryId);
	if (!entry) return;
	const item = itemFor(entry, items);
	const c = entry.custom;
	let values: EditValues = {
		name: entry.customName ?? item?.name ?? "",
		type: c?.type ?? "",
		weight: c ? String(c.weight) : "",
		value: c ? String(c.costCp / 100) : "",
		description: c?.description ?? "",
		capacity: c?.capacity ? String(c.capacity) : "",
		weightless: !!c?.contentsWeightless,
	};
	popup.open({
		title: "Edit item",
		subtitle: itemName(entry, item),
		testID: "item-edit",
		children: <CustomItemForm initial={values} nameOnly={!c} onChange={(v) => (values = v)} />,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Save",
				onPress: () => {
					let inv = currentInventory().map((e) => {
						if (e.id !== entryId) return e;
						const name = values.name.trim();
						const keepName = !e.custom && (name === "" || name === item?.name);
						return {
							...e,
							customName: keepName ? undefined : name || e.customName,
							custom: e.custom ? customFromValues(values) : undefined,
						};
					});
					// No longer a container: its contents move to where it sits.
					const edited = inv.find((e) => e.id === entryId);
					if (edited && !containerInfo(edited, itemFor(edited, items))) {
						inv = inv.map((e) => (e.containerId === entryId ? { ...e, containerId: edited.containerId } : e));
					}
					saveIfCarryable(popup, inv, items, size);
				},
			},
		],
	});
}

/**
 * A custom item from the form's values.
 *
 * @param v - The form values.
 * @returns The custom item details.
 */
export function customFromValues(v: EditValues): NonNullable<InventoryEntry["custom"]> {
	/**
	 * Reads a number field.
	 *
	 * @param s - The text.
	 * @returns The number, 0 when blank or negative.
	 */
	const num = (s: string) => Math.max(0, Number.parseFloat(s) || 0);
	const capacity = num(v.capacity);
	return {
		type: v.type.trim() || (capacity ? "Container" : "Gear"),
		weight: num(v.weight),
		costCp: Math.round(num(v.value) * 100),
		description: v.description.trim() || null,
		...(capacity ? { capacity, contentsWeightless: v.weightless } : {}),
	};
}

/** An empty custom item form. */
export const EMPTY_EDIT_VALUES: EditValues = { name: "", type: "", weight: "", value: "", description: "", capacity: "", weightless: false };

/**
 * The custom item form (also the Edit form; only the name for content items).
 *
 * @param props.initial - Starting values.
 * @param props.nameOnly - Show only the name.
 * @param props.onChange - Called with every change.
 * @param props.container - Start with the container fields shown.
 * @returns The form.
 */
export function CustomItemForm({
	initial,
	nameOnly = false,
	onChange,
	container = false,
}: {
	initial: EditValues;
	nameOnly?: boolean;
	onChange: (v: EditValues) => void;
	container?: boolean;
}) {
	const t = useTheme();
	const [v, setV] = useState(initial);
	const [isContainer, setIsContainer] = useState(container || !!initial.capacity);
	/**
	 * Changes the form's values and reports them.
	 *
	 * @param next - Values to change.
	 */
	const update = (next: Partial<EditValues>) => {
		const merged = { ...v, ...next };
		setV(merged);
		onChange(merged);
	};
	const input = [formStyles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }];
	/**
	 * One labeled text field.
	 *
	 * @param key - The value it edits.
	 * @param label - Its label.
	 * @param numeric - Numbers only.
	 * @returns The field.
	 */
	const field = (key: keyof EditValues, label: string, numeric = false) => (
		<View key={key}>
			<Text style={[formStyles.label, { color: t.accent }]}>{label}</Text>
			<TextInput
				value={String(v[key])}
				onChangeText={(s) => update({ [key]: numeric ? s.replace(/[^0-9.]/g, "") : s } as Partial<EditValues>)}
				keyboardType={numeric ? "decimal-pad" : "default"}
				accessibilityLabel={label}
				style={input}
				testID={`item-form-${key}`}
			/>
		</View>
	);
	return (
		<View testID="item-form">
			{field("name", "Name")}
			{nameOnly ? null : (
				<>
					{field("type", "Type")}
					<View style={styles.pair}>
						<View style={styles.flex}>{field("weight", "Weight (lb)", true)}</View>
						<View style={styles.flex}>{field("value", "Value (gp)", true)}</View>
					</View>
					{field("description", "Description")}
					<View style={styles.switchRow}>
						<Text style={[formStyles.lineLabel, { color: t.ink }]}>It&apos;s a container</Text>
						<Switch
							value={isContainer}
							onValueChange={(on) => {
								setIsContainer(on);
								if (!on) update({ capacity: "", weightless: false });
							}}
							accessibilityLabel="It's a container"
							testID="item-form-container"
						/>
					</View>
					{isContainer ? (
						<>
							{field("capacity", "Holds (lb)", true)}
							<View style={styles.switchRow}>
								<Text style={[formStyles.lineLabel, { color: t.ink }]}>Contents don&apos;t count</Text>
								<Switch
									value={v.weightless}
									onValueChange={(on) => update({ weightless: on })}
									accessibilityLabel="Contents don't count toward the load"
									testID="item-form-weightless"
								/>
							</View>
						</>
					) : null}
				</>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	text: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 23, marginBottom: 10 },
	lines: { borderRadius: radii.sm, paddingHorizontal: 12 },
	stepper: { alignItems: "center", marginTop: 12 },
	result: { alignItems: "center", gap: 8 },
	dice: { flexDirection: "row", gap: 8 },
	total: { fontSize: 44 },
	actions: { borderRadius: radii.sm },
	actionRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
	actionIcon: { fontSize: 18, width: 22, textAlign: "center" },
	actionLabel: { fontFamily: FONTS.body, fontSize: 18 },
	actionHint: { flex: 1, textAlign: "right", fontFamily: FONTS.body, fontSize: 14 },
	countPanel: { alignItems: "center", gap: 10 },
	pair: { flexDirection: "row", gap: 10 },
	flex: { flex: 1 },
	switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
});
