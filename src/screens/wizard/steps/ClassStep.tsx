import React, { useEffect, useState } from "react";
import { FlatList, Text, Pressable, StyleSheet } from "react-native";
import { getAllShownWithTotal } from "../../../data/shownContent";
import { stepEmptyText } from "./stepEmptyText";
import type { ContentClass } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

/**
 * The builder's Class step: a list of classes to pick from (sources switched off in Settings are left out).
 *
 * Side effects: reads contentClasses; picking calls `update`.
 *
 * @param props.state - The builder's state so far.
 * @param props.update - Saves changes to the builder's state.
 * @returns The step.
 */
export function ClassStep({ state, update }: Props) {
	const t = useTheme();
	const [classes, setClasses] = useState<ContentClass[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [total, setTotal] = useState(0);

	useEffect(() => {
		getAllShownWithTotal<ContentClass>("contentClasses").then(({ rows, total }) => {
			setClasses(rows);
			setTotal(total);
			setLoaded(true);
		});
	}, []);

	return (
		<FlatList
			data={classes}
			keyExtractor={(c) => c.id}
			contentContainerStyle={styles.list}
			renderItem={({ item }) => {
				const selected = state.classId === item.id;
				return (
					<Pressable onPress={() => update({ classId: item.id, subclassId: null })}>
						<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
							<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>
								{item.name}
							</Text>
							<Text style={[typography.caption, { color: t.muted }]}>
								Hit Die: d{item.hitDie} | Primary: {item.primaryAbility}
								{item.casterType && item.casterType !== "NONE" ? ` | ${item.casterType} Caster` : ""}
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
					{stepEmptyText(loaded, "classes", total)}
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
