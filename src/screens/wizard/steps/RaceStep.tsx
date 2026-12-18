import React, { useEffect, useState } from "react";
import { FlatList, Text, Pressable, StyleSheet } from "react-native";
import { getAll } from "../../../db/contentDb";
import type { ContentRace } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

export function RaceStep({ state, update }: Props) {
	const t = useTheme();
	const [races, setRaces] = useState<ContentRace[]>([]);

	useEffect(() => {
		getAll<ContentRace>("contentRaces").then(setRaces);
	}, []);

	return (
		<FlatList
			data={races}
			keyExtractor={(r) => r.id}
			contentContainerStyle={styles.list}
			renderItem={({ item }) => {
				const selected = state.raceId === item.id;
				return (
					<Pressable onPress={() => update({ raceId: item.id, subraceId: null })}>
						<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
							<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>
								{item.name}
							</Text>
							<Text style={[typography.caption, { color: t.textMuted }]}>
								{item.size} | Speed {item.speed}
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
					Loading races...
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
