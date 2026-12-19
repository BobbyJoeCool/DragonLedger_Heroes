import React from "react";
import { View, Text, Pressable, StyleSheet, FlatList } from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Badge } from "../../../components/shared/Badge";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { MoreStackParamList } from "../../../navigation/types";

type Props = NativeStackScreenProps<MoreStackParamList, "Companions">;

export function CompanionsScreen({ navigation }: Props) {
	const t = useTheme();
	const companions = useCharacterStore((s) => s.activeCompanions);

	if (companions.length === 0) {
		return (
			<View style={[styles.empty, { backgroundColor: t.background }]}>
				<Text style={[typography.body, { color: t.muted }]}>
					No companions yet.
				</Text>
			</View>
		);
	}

	return (
		<FlatList
			data={companions}
			keyExtractor={(c) => c.id}
			style={{ backgroundColor: t.background }}
			contentContainerStyle={styles.list}
			renderItem={({ item }) => (
				<Pressable
					style={[styles.row, { borderBottomColor: t.border }]}
					onPress={() =>
						navigation.navigate("CompanionDetail", {
							companionId: item.id,
						})
					}
				>
					<View style={styles.rowContent}>
						<Text style={[typography.body, { color: t.ink }]}>
							{item.customName ?? item.contentMonsterId}
						</Text>
						<Text style={[typography.bodySmall, { color: t.muted }]}>
							via {item.source}
						</Text>
					</View>
					<View style={styles.rowRight}>
						{!item.isActive && <Badge label="Dismissed" variant="neutral" />}
						<Text style={[typography.body, { color: t.muted }]}>{">"}</Text>
					</View>
				</Pressable>
			)}
		/>
	);
}

const styles = StyleSheet.create({
	empty: { flex: 1, alignItems: "center", justifyContent: "center" },
	list: { paddingTop: spacing.md },
	row: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		paddingHorizontal: spacing.lg,
		paddingVertical: spacing.lg,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	rowContent: { flex: 1 },
	rowRight: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
