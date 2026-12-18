import React, { useCallback } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { useResource, canUseResource } from "../../../engine/resources";

export function ResourcesScreen() {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const updateResources = useCharacterStore((s) => s.updateResources);

	if (!state) return null;

	const entries = Object.entries(state.classResources);

	const handleUse = useCallback(
		(key: string) => {
			if (canUseResource(state.classResources, key)) {
				updateResources(useResource(state.classResources, key));
			}
		},
		[state.classResources, updateResources],
	);

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			<SectionHeader title="CLASS RESOURCES" />
			{entries.length === 0 && (
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					No class resources tracked.
				</Text>
			)}
			{entries.map(([key, pool]) => (
				<Card key={key} style={styles.card}>
					<View style={styles.row}>
						<View style={{ flex: 1 }}>
							<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>{key}</Text>
							<Text style={[typography.mono, { color: pool.current > 0 ? t.accent : t.danger }]}>
								{pool.current} / {pool.max}
							</Text>
						</View>
						<Pressable
							style={[styles.useBtn, { borderColor: pool.current > 0 ? t.accent : t.textMuted }]}
							onPress={() => handleUse(key)}
							disabled={pool.current <= 0}
						>
							<Text style={[typography.bodySmall, { color: pool.current > 0 ? t.accent : t.textMuted }]}>
								Use
							</Text>
						</Pressable>
					</View>
					<View style={styles.pips}>
						{Array.from({ length: pool.max }, (_, i) => (
							<View
								key={i}
								style={[
									styles.pip,
									{ backgroundColor: i < pool.current ? t.accent : t.bgCard, borderColor: t.border },
								]}
							/>
						))}
					</View>
				</Card>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	card: { marginBottom: spacing.md },
	row: { flexDirection: "row", alignItems: "center" },
	useBtn: {
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
	},
	pips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: spacing.sm },
	pip: { width: 12, height: 12, borderRadius: 6, borderWidth: 1 },
	empty: { textAlign: "center", marginTop: 32 },
});
