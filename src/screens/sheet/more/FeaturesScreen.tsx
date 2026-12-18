import React from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { Badge } from "../../../components/shared/Badge";

const SOURCE_LABELS: Record<string, string> = {
	race: "Race",
	class: "Class",
	background: "Background",
	feat: "Feat",
	manual: "Manual",
};

export function FeaturesScreen() {
	const t = useTheme();
	const features = useCharacterStore((s) => s.activeFeatures);

	const grouped = new Map<string, typeof features>();
	for (const f of features) {
		const key = f.grantSource;
		const list = grouped.get(key) ?? [];
		list.push(f);
		grouped.set(key, list);
	}

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			{features.length === 0 && (
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					No features yet.
				</Text>
			)}
			{Array.from(grouped.entries()).map(([source, list]) => (
				<View key={source}>
					<SectionHeader title={SOURCE_LABELS[source] ?? source} />
					{list.map((f) => (
						<Card key={f.id} style={styles.card}>
							<View style={styles.row}>
								<Text style={[typography.body, { color: t.text, fontWeight: "600", flex: 1 }]}>
									{f.name}
								</Text>
								{f.grantedAtLevel != null && (
									<Badge label={`Lv${f.grantedAtLevel}`} variant="neutral" />
								)}
							</View>
							{f.description && (
								<Text style={[typography.bodySmall, { color: t.textSecondary, marginTop: spacing.xs }]}>
									{f.description}
								</Text>
							)}
						</Card>
					))}
				</View>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	card: { marginBottom: spacing.sm },
	row: { flexDirection: "row", alignItems: "center" },
	empty: { textAlign: "center", marginTop: 64 },
});
