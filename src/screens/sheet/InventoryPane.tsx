/**
 * The Inventory pane (docs/UI_DESIGN.md, "Inventory pane"): money, load,
 * equipment, containers and loose items, in that order.
 */

import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, EmptyState, SubBox, usePopup } from "../../components/ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useCharacterContent } from "../../components/character/useCharacterContent";
import { MoneyBox } from "../../components/inventory/MoneyBox";
import { CarryingBox } from "../../components/inventory/CarryingBox";
import { EquipmentBox } from "../../components/inventory/EquipmentBox";
import { ContainersBox } from "../../components/inventory/ContainersBox";
import { openAddItemPicker } from "../../components/inventory/addItemPicker";
import { openItemActions, openItemDetail } from "../../components/inventory/itemPopups";
import { itemSubLine } from "../../components/inventory/itemText";
import { formStyles, ItemRow } from "../../components/inventory/inventoryShared";
import { carriedWeight, carryingLimits, carryingStatus, inventorySections, itemFor, itemName, unitWeight } from "../../engine/inventory";

/**
 * Renders the Inventory pane for the active character.
 *
 * Side effects: loads content rows; the boxes and popups save the character's state.
 *
 * @returns The pane, or a spinner until the character and its content load.
 */
export function InventoryPane() {
	const t = useTheme();
	const popup = usePopup();
	const content = useCharacterContent();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const trackCoins = useSettingsStore((s) => s.settings?.trackCoinWeight ?? false);
	const [query, setQuery] = useState("");

	if (!state || !scores || !content.loaded) {
		return (
			<View style={styles.center}>
				<ActivityIndicator color={t.accent} testID="inventory-pane-loading" />
			</View>
		);
	}

	const items = content.items;
	const size = content.race?.size ?? "Medium";
	const weight = carriedWeight(state.inventory, items, trackCoins ? state.money : undefined);
	const limits = carryingLimits(scores.STR, size, state.numberOverrides);
	const sections = inventorySections(state.inventory, items, state.loadouts);
	const q = query.trim().toLowerCase();
	const loose = sections.loose.filter((e) => !q || itemName(e, itemFor(e, items)).toLowerCase().includes(q));

	return (
		<ScrollView testID="inventory-pane" contentContainerStyle={styles.content}>
			<MoneyBox items={items} size={size} />
			<CarryingBox weight={weight} limits={limits} status={carryingStatus(weight, limits)} strength={scores.STR} size={size} byHand={state.numberOverrides} />
			<EquipmentBox worn={sections.worn} items={items} size={size} />
			<ContainersBox containers={sections.containers} items={items} size={size} />
			<SubBox label="Inventory" testID="inventory-box">
				{state.inventory.length === 0 ? (
					<EmptyState
						title="Nothing carried"
						message="Add weapons, armor and gear, or a whole pack."
						actions={[{ label: "+ Add item", onPress: () => openAddItemPicker(popup, "all", size) }]}
						testID="inventory-empty"
					/>
				) : (
					<>
						<View style={styles.searchRow}>
							<TextInput
								value={query}
								onChangeText={setQuery}
								placeholder="Search items"
								placeholderTextColor={t.muted}
								accessibilityLabel="Search items"
								style={[formStyles.input, styles.search, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
								testID="inventory-search"
							/>
							<Button label="+ Add item" size="sm" onPress={() => openAddItemPicker(popup, "all", size)} testID="inventory-add" />
						</View>
						{loose.length === 0 ? (
							<Text style={[formStyles.note, { color: t.muted }]} testID="inventory-none">
								{q ? `No loose item matches “${query.trim()}”.` : "Everything is worn, in a set or in a container."}
							</Text>
						) : null}
						{loose.map((e) => {
							const item = itemFor(e, items);
							return (
								<ItemRow
									key={e.id}
									name={itemName(e, item)}
									quantity={e.quantity}
									sub={itemSubLine(e, item)}
									weight={unitWeight(e, item) * e.quantity}
									onPress={() => openItemDetail(popup, e.id, items, size)}
									onLongPress={() => openItemActions(popup, e.id, items, size)}
									testID={`item-${e.id}`}
								/>
							);
						})}
						<Text style={[styles.hint, { color: t.muted }]}>Long press an item to equip, move it into a container, split, sell or delete.</Text>
					</>
				)}
			</SubBox>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	// Room at the end so the last row can scroll clear of the floating dice button.
	content: { padding: 12, paddingBottom: 96, gap: 18 },
	searchRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
	search: { flex: 1 },
	hint: { fontFamily: FONTS.bodyItalic, fontSize: 14, marginTop: 10 },
});
