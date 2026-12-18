import React, { useEffect, useState } from "react";
import { FlatList, Text, Pressable, StyleSheet } from "react-native";
import { getAll } from "../../../db/contentDb";
import type { ContentBackground } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

export function BackgroundStep({ state, update }: Props) {
	const t = useTheme();
	const [backgrounds, setBackgrounds] = useState<ContentBackground[]>([]);

	useEffect(() => {
		getAll<ContentBackground>("contentBackgrounds").then(setBackgrounds);
	}, []);

	return (
		<FlatList
			data={backgrounds}
			keyExtractor={(b) => b.id}
			contentContainerStyle={styles.list}
			renderItem={({ item }) => {
				const selected = state.backgroundId === item.id;
				return (
					<Pressable onPress={() => update({ backgroundId: item.id })}>
						<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
							<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>
								{item.name}
							</Text>
							<Text style={[typography.caption, { color: t.textMuted }]}>
								Skills: {item.skillProficiencies || "—"}
							</Text>
							{item.description && (
								<Text style={[typography.bodySmall, { color: t.textSecondary, marginTop: spacing.xs }]} numberOfLines={2}>
									{item.description}
								</Text>
							)}
						</Card>
					</Pressable>
				);
			}}
			ListEmptyComponent={
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					Loading backgrounds...
				</Text>
			}
		/>
	);
}

const styles = StyleSheet.create({
	list: { padding: spacing.lg },
	card: { marginBottom: spacing.sm },
	empty: { textAlign: "center", marginTop: 32 },
});
