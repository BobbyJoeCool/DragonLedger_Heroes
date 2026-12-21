/**
 * The Character Builder's Species step (docs/UI_DESIGN.md, "Builder, Level
 * up and Import"): a card grid and a detail panel with the species' size,
 * speed and traits. (The file keeps its old name; the data calls species races.)
 */

import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, spacing } from "../../../theme/tokens";
import { firstSentence, speciesTraitIds } from "../../../engine/features";
import { stepEmptyText } from "./stepEmptyText";
import { DetailRows, Hint, SelectTile, StepTitle, useWide, type StepProps } from "../builderUi";
import type { ContentRace } from "../../../types/content";

/**
 * A size in title case ("medium" → "Medium").
 *
 * @param size - The size.
 * @returns The size for display.
 */
function sizeName(size: string): string {
	return size ? size[0].toUpperCase() + size.slice(1) : "";
}

/**
 * The builder's Species step.
 *
 * Side effect: picking calls `update`.
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function RaceStep({ state, update, content }: StepProps) {
	const t = useTheme();
	const wide = useWide();
	const picked = content.races.find((r) => r.id === state.raceId) ?? null;
	const sorted = [...content.races].sort((a, b) => a.name.localeCompare(b.name));

	const grid = (
		<View style={styles.grid}>
			{sorted.length === 0 ? (
				<Hint testID="builder-species-empty">{stepEmptyText(true, "species", content.totals.races)}</Hint>
			) : (
				sorted.map((r: ContentRace) => (
					<SelectTile
						key={r.id}
						title={r.name}
						subtitle={`${sizeName(r.size)} · ${r.speed} ft`}
						selected={r.id === state.raceId}
						onPress={() => update({ raceId: r.id })}
						style={[wide ? styles.tileWide : styles.tileNarrow, styles.tile]}
						testID={`builder-species-${r.id}`}
					/>
				))
			)}
		</View>
	);

	const traits = picked ? speciesTraitIds(picked.featureIds, content.features).map((id) => content.features[id]) : [];
	const panel = picked ? (
		<View style={[styles.panel, wide && { borderLeftColor: t.border, borderLeftWidth: 1 }]} testID="builder-species-panel">
			<Text style={[styles.panelTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{picked.name}</Text>
			<DetailRows
				rows={[
					["Size", sizeName(picked.size)],
					["Speed", `${picked.speed} ft`],
				]}
			/>
			{traits.map((f) => (
				<View key={f.id} style={styles.trait}>
					<Text style={[styles.traitName, { color: t.ink }]}>{f.name}</Text>
					<Text style={[styles.traitText, { color: t.muted }]}>{firstSentence(f.description, 160)}</Text>
				</View>
			))}
		</View>
	) : null;

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-species">
			<StepTitle title="Choose a species" />
			{wide ? (
				<View style={styles.split}>
					<View style={styles.main}>{grid}</View>
					{panel}
				</View>
			) : (
				<>
					{grid}
					{panel}
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
	split: { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
	main: { flex: 3 },
	grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	tile: { minHeight: 80 },
	tileWide: { width: "31.5%" },
	tileNarrow: { width: "48%" },
	panel: { flex: 2, paddingLeft: spacing.lg, gap: 6, marginTop: spacing.md },
	panelTitle: { fontSize: 24 },
	trait: { gap: 2, marginTop: 4 },
	traitName: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	traitText: { fontFamily: FONTS.body, fontSize: 14 },
});
