import React, { useEffect, useState } from "react";
import { FlatList, Text, Pressable, StyleSheet } from "react-native";
import { getAllShownWithTotal } from "../../../data/shownContent";
import { stepEmptyText } from "./stepEmptyText";
import type { ContentRace } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

/**
 * The builder's Species step: a list of species to pick from (sources switched off in Settings are left out).
 *
 * Side effects: reads contentRaces; picking calls `update`.
 *
 * @param props.state - The builder's state so far.
 * @param props.update - Saves changes to the builder's state.
 * @returns The step.
 */
export function RaceStep({ state, update }: Props) {
	const t = useTheme();
	const [races, setRaces] = useState<ContentRace[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [total, setTotal] = useState(0);

	useEffect(() => {
		getAllShownWithTotal<ContentRace>("contentRaces").then(({ rows, total }) => {
			setRaces(rows);
			setTotal(total);
			setLoaded(true);
		});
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
							<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>
								{item.name}
							</Text>
							<Text style={[typography.caption, { color: t.muted }]}>
								{item.size} | Speed {item.speed}
							</Text>
							{item.description && (
								<Text style={[typography.bodySmall, { color: t.muted, marginTop: spacing.xs }]} numberOfLines={2}>
									{item.description}
								</Text>
							)}
						</Card>
					</Pressable>
				);
			}}
			ListEmptyComponent={
				<Text style={[typography.body, styles.empty, { color: t.muted }]}>
					{stepEmptyText(loaded, "species", total)}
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
