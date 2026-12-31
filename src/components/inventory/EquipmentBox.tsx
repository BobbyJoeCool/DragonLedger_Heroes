/**
 * The Inventory pane's Equipment box: worn items with WORN and ✦ ATTUNED
 * chips and the attunement count, then weapon sets as named cards (the
 * equipped one solid, the others dimmed with "tap to equip"). **+** adds a
 * set; long press a set, or tap the equipped one, to edit it. Each set lists
 * its items, which open their details and actions like items elsewhere.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Chip, SubBox, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { newId } from "../../utils/uuid";
import { equipWeaponSet, isShield, isWeapon, weaponSets, type WeaponSet } from "../../engine/sheetStats";
import { attunementCap, attunementCount, DEFAULT_ATTUNEMENT_CAP, itemFor, itemName, unitWeight } from "../../engine/inventory";
import { numberKeys } from "../../engine/byHand";
import { ByHand, HandMark, handWords, type HandNumber } from "../character/numberByHand";
import { PopupText } from "../rolls/RollViews";
import type { InventoryEntry, Loadout } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { currentInventory, formStyles, GroupHeading, ItemRow, saveInventory, weightText } from "./inventoryShared";
import { openItemActions, openItemDetail, saveIfCarryable } from "./itemPopups";
import { itemSubLine } from "./itemText";

/**
 * Renders the Equipment box.
 *
 * Side effects: equipping and editing sets save the character's state.
 *
 * @param props.worn - Worn and attuned entries.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size (for item details).
 * @returns The box.
 */
export function EquipmentBox({ worn, items, size }: { worn: InventoryEntry[]; items: Record<string, ContentItem>; size: string | null }) {
	const t = useTheme();
	const popup = usePopup();
	const inventory = useCharacterStore((s) => s.activeState?.inventory ?? []);
	const byHand = useCharacterStore((s) => s.activeState?.numberOverrides);
	const cap: HandNumber = {
		key: numberKeys.attunement,
		name: "Attunement limit",
		value: attunementCap(byHand ?? {}),
		worked: byHand && numberKeys.attunement in byHand ? DEFAULT_ATTUNEMENT_CAP : undefined,
	};
	const loadouts = useCharacterStore((s) => s.activeState?.loadouts ?? []);
	const sets = loadouts.length ? weaponSets(loadouts, inventory) : [];
	// Show sets in the order they were made, not equipped-first.
	const ordered = loadouts.map((l) => sets.find((s) => s.id === l.id)!).filter(Boolean);
	return (
		<SubBox label="Equipment" testID="equipment-box">
			<GroupHeading title="Worn" />
			{worn.length === 0 ? <Text style={[formStyles.note, { color: t.muted }]}>Nothing worn.</Text> : null}
			{worn.map((e) => {
				const item = itemFor(e, items);
				const chips = [e.equipped ? "WORN" : null, e.attuned ? "✦ ATTUNED" : null].filter((c): c is string => !!c);
				return (
					<ItemRow
						key={e.id}
						name={itemName(e, item)}
						quantity={e.quantity}
						sub={itemSubLine(e, item)}
						chips={chips}
						weight={unitWeight(e, item) * e.quantity}
						onPress={() => openItemDetail(popup, e.id, items, size)}
						onLongPress={() => openItemActions(popup, e.id, items, size)}
						testID={`item-${e.id}`}
					/>
				);
			})}
			<Touchable
				onLongPress={() => openAttunement(popup, attunementCount(inventory), cap)}
				longPressLabel="Show the attunement limit"
				accessibilityLabel={`Attunement ${attunementCount(inventory)} of ${cap.value}${handWords(cap.worked)}`}
				testID="attunement"
			>
				<Text style={[styles.attune, { color: t.muted }]} testID="attunement-count">
					Attunement{" "}
					<Text style={{ color: t.ink, fontFamily: FONTS.bodyBold }}>
						{attunementCount(inventory)} / {cap.value}
						<HandMark worked={cap.worked} />
					</Text>
				</Text>
			</Touchable>
			<GroupHeading
				title="Weapon sets"
				right={
					<Touchable onPress={() => openEditSet(popup, null, items)} accessibilityLabel="Add weapon set" style={styles.plus} testID="weapon-set-add">
						<Text style={[styles.plusText, { color: t.accent }]}>+</Text>
					</Touchable>
				}
			/>
			{ordered.length === 0 ? <Text style={[formStyles.note, { color: t.muted }]}>No weapon sets yet. + makes one.</Text> : null}
			{ordered.map((set) => (
				<SetCard key={set.id} set={set} inventory={inventory} items={items} size={size} popup={popup} allSets={sets} />
			))}
		</SubBox>
	);
}

/**
 * Opens the attunement limit, where it can be set by hand.
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param used - How many items are attuned.
 * @param cap - The limit.
 */
function openAttunement(popup: PopupController, used: number, cap: HandNumber): void {
	popup.open({
		title: "Attunement",
		subtitle: `${used} of ${cap.value} used`,
		testID: "attunement-explain",
		children: (
			<View>
				<PopupText>{`Some magic items only work once you attune to them. The rules allow ${DEFAULT_ATTUNEMENT_CAP} at a time.`}</PopupText>
				<ByHand popup={popup} number={cap} />
			</View>
		),
	});
}

/**
 * One weapon set card: a header that equips the set (tap) or edits it (long
 * press, or tap when equipped), then a row for each of its items with their
 * details (tap) and actions (long press).
 *
 * @param props.set - The set.
 * @param props.inventory - The inventory.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size (for item details).
 * @param props.popup - The popup controller.
 * @param props.allSets - Every set (equipping one unequips the others).
 * @returns The card.
 */
function SetCard({
	set,
	inventory,
	items,
	size,
	popup,
	allSets,
}: {
	set: WeaponSet;
	inventory: InventoryEntry[];
	items: Record<string, ContentItem>;
	size: string | null;
	popup: PopupController;
	allSets: WeaponSet[];
}) {
	const t = useTheme();
	const entries = set.entryIds.map((id) => inventory.find((e) => e.id === id)).filter((e): e is InventoryEntry => !!e);
	const names = entries.map((e) => `${itemName(e, itemFor(e, items))}${e.quantity > 1 ? ` ×${e.quantity}` : ""}`);
	const weight = entries.reduce((n, e) => n + unitWeight(e, itemFor(e, items)) * e.quantity, 0);
	const summary = `${names.length ? names.join(" + ") : "Empty"}${weight ? ` · ${weightText(weight)}` : ""}`;
	/**
	 * Asks to equip this set.
	 *
	 * Side effects: opens a popup; Equip saves the inventory.
	 */
	const equip = () =>
		popup.open({
			title: `Equip ${set.name}?`,
			subtitle: "Weapon set",
			testID: "weapon-set-equip",
			children: <Text style={[formStyles.previewText, { color: t.ink }]}>{summary}</Text>,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{ label: "Equip", onPress: () => saveIfCarryable(popup, equipWeaponSet(currentInventory(), allSets, set.id), items, size) },
			],
		});
	return (
		<View style={[styles.card, { borderColor: t.accent, backgroundColor: t.surface, opacity: set.equipped ? 1 : 0.6 }]}>
			<Touchable
				onPress={() => (set.equipped ? openEditSet(popup, set.id, items) : equip())}
				onLongPress={() => openEditSet(popup, set.id, items)}
				longPressLabel="Edit set"
				accessibilityLabel={`${set.name}, ${summary}, ${set.equipped ? "equipped" : "not equipped"}`}
				testID={`weapon-set-${set.id}`}
			>
				<View style={styles.cardTop}>
					<Text style={[styles.cardName, { color: t.accent, fontFamily: t.fontDisplay }]}>{set.name}</Text>
					{set.equipped ? <Chip label="EQUIPPED" variant="filled" /> : <Text style={[styles.tap, { color: t.muted }]}>tap to equip</Text>}
				</View>
				<Text style={[styles.cardSub, { color: t.ink }]}>{summary}</Text>
			</Touchable>
			{/* The set's items, with the usual details (tap) and actions (long press). */}
			{entries.map((e) => {
				const it = itemFor(e, items);
				return (
					<ItemRow
						key={e.id}
						name={itemName(e, it)}
						quantity={e.quantity}
						sub={itemSubLine(e, it)}
						weight={unitWeight(e, it) * e.quantity}
						onPress={() => openItemDetail(popup, e.id, items, size)}
						onLongPress={() => openItemActions(popup, e.id, items, size)}
						testID={`weapon-set-${set.id}-item-${e.id}`}
					/>
				);
			})}
		</View>
	);
}

/** The set editor's values. */
interface SetValues {
	name: string;
	main: string | null;
	off: string | null;
}

/**
 * Opens the weapon set editor: name, main hand, off hand, and Delete set for an existing one.
 *
 * Side effects: opens a popup; Save and Delete save the character's state.
 *
 * @param popup - The popup controller.
 * @param setId - The set to edit, or null for a new one.
 * @param items - Content rows by id.
 */
export function openEditSet(popup: PopupController, setId: string | null, items: Record<string, ContentItem>): void {
	const state = useCharacterStore.getState().activeState;
	if (!state) return;
	const existing = setId ? state.loadouts.find((l) => l.id === setId) ?? null : null;
	let values: SetValues = {
		name: existing?.name ?? `Set ${state.loadouts.length + 1}`,
		main: existing?.equippedItemIds[0] ?? null,
		off: existing?.equippedItemIds[1] ?? null,
	};
	/**
	 * Saves new weapon sets on the latest state.
	 *
	 * Side effect: saves the character's state.
	 * @param loadouts - The sets.
	 */
	const saveSets = (loadouts: Loadout[]) => {
		const s = useCharacterStore.getState().activeState;
		if (s) void saveInventory(s.inventory, loadouts);
	};
	popup.open({
		title: existing ? "Edit weapon set" : "New weapon set",
		subtitle: "Equipment",
		testID: "weapon-set-edit",
		children: <SetForm initial={values} items={items} onChange={(v) => (values = v)} />,
		actions: [
			...(existing
				? [
						{
							label: "Delete set",
							variant: "secondary" as const,
							onPress: () => saveSets((useCharacterStore.getState().activeState?.loadouts ?? []).filter((l) => l.id !== existing.id)),
						},
					]
				: [{ label: "Cancel", variant: "secondary" as const }]),
			{
				label: "Save",
				onPress: () => {
					const ids = [values.main, values.off].filter((id): id is string => !!id && id !== "");
					const set: Loadout = { id: existing?.id ?? newId(), name: values.name.trim() || "Weapon set", equippedItemIds: [...new Set(ids)] };
					const current = useCharacterStore.getState().activeState?.loadouts ?? [];
					saveSets(existing ? current.map((l) => (l.id === existing.id ? set : l)) : [...current, set]);
				},
			},
		],
	});
}

/**
 * The set editor's body: name, then main hand and off hand as chip choices.
 *
 * @param props.initial - Starting values.
 * @param props.items - Content rows by id.
 * @param props.onChange - Called with every change.
 * @returns The form.
 */
function SetForm({ initial, items, onChange }: { initial: SetValues; items: Record<string, ContentItem>; onChange: (v: SetValues) => void }) {
	const t = useTheme();
	const [v, setV] = useState(initial);
	const inventory = currentInventory();
	/**
	 * Changes the form's values and reports them.
	 *
	 * @param next - Values to change.
	 */
	const update = (next: Partial<SetValues>) => {
		const merged = { ...v, ...next };
		setV(merged);
		onChange(merged);
	};
	const weapons = inventory.filter((e) => {
		const item = itemFor(e, items);
		return !!item && isWeapon(item);
	});
	const offHand = inventory.filter((e) => {
		const item = itemFor(e, items);
		return !!item && (isWeapon(item) || isShield(item));
	});
	/**
	 * A choice's label (shields show their AC).
	 *
	 * @param e - The entry.
	 * @returns The label.
	 */
	const label = (e: InventoryEntry) => {
		const item = itemFor(e, items);
		return `${itemName(e, item)}${item && isShield(item) ? ` (+${item.baseAc ?? 2} AC)` : ""}`;
	};
	/**
	 * One hand's chip choices.
	 *
	 * @param list - Entries to choose from.
	 * @param value - The chosen entry id, or null.
	 * @param key - Which hand.
	 * @returns The chips.
	 */
	const choices = (list: InventoryEntry[], value: string | null, key: "main" | "off") => (
		<View style={styles.choices}>
			<Chip label="None" variant={value === null ? "filled" : "outline"} onPress={() => update({ [key]: null })} testID={`weapon-set-${key}-none`} />
			{list.map((e) => (
				<Chip key={e.id} label={label(e)} variant={value === e.id ? "filled" : "outline"} onPress={() => update({ [key]: e.id })} testID={`weapon-set-${key}-${e.id}`} />
			))}
		</View>
	);
	return (
		<View testID="weapon-set-form">
			<Text style={[formStyles.label, { color: t.accent }]}>Set name</Text>
			<TextInput
				value={v.name}
				onChangeText={(name) => update({ name })}
				accessibilityLabel="Set name"
				style={[formStyles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				testID="weapon-set-name"
			/>
			<Text style={[formStyles.label, { color: t.accent }]}>Main hand</Text>
			{weapons.length ? choices(weapons, v.main, "main") : <Text style={[formStyles.note, { color: t.muted }]}>No weapons in the inventory.</Text>}
			<Text style={[formStyles.label, { color: t.accent }]}>Off hand</Text>
			{choices(offHand, v.off, "off")}
			<Text style={[formStyles.note, { color: t.muted }]}>Equipping a set unequips the others. Shield AC and weapon bonuses apply only while it&apos;s equipped.</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	attune: { fontFamily: FONTS.body, fontSize: 16, textAlign: "right", marginTop: 6 },
	plus: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
	plusText: { fontSize: 28, lineHeight: 32 },
	card: { borderWidth: 1.5, borderRadius: radii.sm, padding: 12, marginTop: 8 },
	cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	cardName: { fontSize: 19 },
	tap: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	cardSub: { fontFamily: FONTS.body, fontSize: 16, marginTop: 4 },
	choices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
});
