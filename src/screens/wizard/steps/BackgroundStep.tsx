import React, { useEffect, useState } from "react";
import { FlatList, Text, Pressable, StyleSheet } from "react-native";
import { getAllShownWithTotal } from "../../../data/shownContent";
import { stepEmptyText } from "./stepEmptyText";
import type { ContentBackground } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

/**
 * The builder's Background step: a list of backgrounds to pick from (sources switched off in Settings are left out).
 *
 * Side effects: reads contentBackgrounds; picking calls `update`.
 *
 * @param props.state - The builder's state so far.
 * @param props.update - Saves changes to the builder's state.
 * @returns The step.
 */
export function BackgroundStep({ state, update }: Props) {
	const t = useTheme();
	const [backgrounds, setBackgrounds] = useState<ContentBackground[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [total, setTotal] = useState(0);

	useEffect(() => {
		getAllShownWithTotal<ContentBackground>("contentBackgrounds").then(({ rows, total }) => {
			setBackgrounds(rows);
			setTotal(total);
			setLoaded(true);
		});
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
							<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>
								{item.name}
							</Text>
							<Text style={[typography.caption, { color: t.muted }]}>
								Skills: {item.skillProficiencies || "—"}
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
					{stepEmptyText(loaded, "backgrounds", total)}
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
