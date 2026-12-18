import React, { useCallback, useEffect, useState } from "react";
import { newId } from "../../../utils/uuid";
import { FlatList, View, Text, Pressable, StyleSheet } from "react-native";
import { getAll } from "../../../db/contentDb";
import type { ContentItem } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { Badge } from "../../../components/shared/Badge";
import type { WizardState } from "../WizardState";
import type { InventoryEntry } from "../../../types/character";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

export function EquipmentStep({ state, update }: Props) {
	const t = useTheme();
	const [items, setItems] = useState<ContentItem[]>([]);

	useEffect(() => {
		getAll<ContentItem>("contentItems").then((all) => {
			const starter = all.filter(
				(i) => i.type === "weapon" || i.type === "armor" || i.type === "adventuringGear",
			);
			setItems(starter.slice(0, 50));
		});
	}, []);

	const selectedIds = new Set(state.equipment.map((e) => e.itemContentId));

	const handleToggle = useCallback(
		(item: ContentItem) => {
			if (selectedIds.has(item.id)) {
				update({ equipment: state.equipment.filter((e) => e.itemContentId !== item.id) });
			} else {
				const entry: InventoryEntry = {
					id: newId(),
					itemContentId: item.id,
					quantity: 1,
					equipped: false,
					attuned: false,
				};
				update({ equipment: [...state.equipment, entry] });
			}
		},
		[state.equipment, selectedIds, update],
	);

	return (
		<FlatList
			data={items}
			keyExtractor={(i) => i.id}
			contentContainerStyle={styles.list}
			ListHeaderComponent={
				<Text style={[typography.bodySmall, { color: t.textSecondary, marginBottom: spacing.md }]}>
					Select starting equipment ({state.equipment.length} selected)
				</Text>
			}
			renderItem={({ item }) => {
				const selected = selectedIds.has(item.id);
				return (
					<Pressable onPress={() => handleToggle(item)}>
						<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
							<View style={styles.row}>
								<View style={{ flex: 1 }}>
									<Text style={[typography.body, { color: t.text }]}>{item.name}</Text>
									<Text style={[typography.caption, { color: t.textMuted }]}>
										{item.type}{item.cost ? ` | ${item.cost}` : ""}
									</Text>
								</View>
								{selected && <Badge label="Added" variant="buff" />}
							</View>
						</Card>
					</Pressable>
				);
			}}
			ListEmptyComponent={
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					Loading items...
				</Text>
			}
		/>
	);
}

const styles = StyleSheet.create({
	list: { padding: spacing.lg },
	card: { marginBottom: spacing.xs },
	row: { flexDirection: "row", alignItems: "center" },
	empty: { textAlign: "center", marginTop: 32 },
});
