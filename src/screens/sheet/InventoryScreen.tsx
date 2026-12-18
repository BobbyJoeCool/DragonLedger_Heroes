import React, { useCallback } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet, Alert } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { Badge } from "../../components/shared/Badge";
import {
	toggleEquip,
	toggleAttune,
	useCharge,
	removeItem,
	attunementCount,
	DEFAULT_ATTUNEMENT_CAP,
} from "../../engine/inventory";
import type { InventoryEntry } from "../../types/character";

export function InventoryScreen() {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const updateInventory = useCharacterStore((s) => s.updateInventory);

	if (!state) return null;

	const { inventory } = state;
	const attuned = attunementCount(inventory);

	const equipped = inventory.filter((e) => e.equipped);
	const unequipped = inventory.filter((e) => !e.equipped);

	const handleToggleEquip = useCallback(
		(id: string) => {
			updateInventory(toggleEquip(inventory, id));
		},
		[inventory, updateInventory],
	);

	const handleToggleAttune = useCallback(
		(id: string) => {
			updateInventory(toggleAttune(inventory, id));
		},
		[inventory, updateInventory],
	);

	const handleUseCharge = useCallback(
		(id: string) => {
			updateInventory(useCharge(inventory, id));
		},
		[inventory, updateInventory],
	);

	const handleRemove = useCallback(
		(item: InventoryEntry) => {
			Alert.alert("Remove Item", `Remove ${item.customName ?? item.itemContentId}?`, [
				{ text: "Cancel", style: "cancel" },
				{ text: "Remove", style: "destructive", onPress: () => updateInventory(removeItem(inventory, item.id)) },
			]);
		},
		[inventory, updateInventory],
	);

	const renderItem = (item: InventoryEntry) => (
		<Card key={item.id} style={styles.itemCard}>
			<View style={styles.itemHeader}>
				<View style={{ flex: 1 }}>
					<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>
						{item.customName ?? item.itemContentId}
					</Text>
					<Text style={[typography.caption, { color: t.textMuted }]}>
						Qty: {item.quantity}
						{item.charges ? ` | Charges: ${item.charges.current}/${item.charges.max}` : ""}
					</Text>
				</View>
				<View style={styles.badges}>
					{item.equipped && <Badge label="EQ" variant="buff" />}
					{item.attuned && <Badge label="ATT" variant="buff" />}
				</View>
			</View>
			<View style={styles.actions}>
				<Pressable style={[styles.actionBtn, { borderColor: t.border }]} onPress={() => handleToggleEquip(item.id)}>
					<Text style={[typography.caption, { color: t.accent }]}>{item.equipped ? "Unequip" : "Equip"}</Text>
				</Pressable>
				<Pressable style={[styles.actionBtn, { borderColor: t.border }]} onPress={() => handleToggleAttune(item.id)}>
					<Text style={[typography.caption, { color: t.accent }]}>{item.attuned ? "Unattune" : "Attune"}</Text>
				</Pressable>
				{item.charges && (
					<Pressable style={[styles.actionBtn, { borderColor: t.border }]} onPress={() => handleUseCharge(item.id)}>
						<Text style={[typography.caption, { color: t.warning }]}>Use Charge</Text>
					</Pressable>
				)}
				<Pressable style={[styles.actionBtn, { borderColor: t.danger }]} onPress={() => handleRemove(item)}>
					<Text style={[typography.caption, { color: t.danger }]}>Drop</Text>
				</Pressable>
			</View>
		</Card>
	);

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			<View style={styles.summaryRow}>
				<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
					Attunement: {attuned}/{DEFAULT_ATTUNEMENT_CAP}
				</Text>
				<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
					Items: {inventory.length}
				</Text>
			</View>

			{equipped.length > 0 && (
				<>
					<SectionHeader title="EQUIPPED" />
					{equipped.map(renderItem)}
				</>
			)}

			{unequipped.length > 0 && (
				<>
					<SectionHeader title="PACK" />
					{unequipped.map(renderItem)}
				</>
			)}

			{inventory.length === 0 && (
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					No items. Add equipment during character creation or level up.
				</Text>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	summaryRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: spacing.md },
	itemCard: { marginBottom: spacing.sm },
	itemHeader: { flexDirection: "row", alignItems: "center", marginBottom: spacing.sm },
	badges: { flexDirection: "row", gap: 4 },
	actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
	actionBtn: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.sm, borderWidth: StyleSheet.hairlineWidth },
	empty: { textAlign: "center", marginTop: 64 },
});
