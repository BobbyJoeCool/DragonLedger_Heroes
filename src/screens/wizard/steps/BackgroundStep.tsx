/**
 * The Character Builder's Background step (docs/UI_DESIGN.md, "Builder, Level
 * up and Import"): a card grid and a detail panel with the background's
 * skills, tool, origin feat and the abilities its bonus can raise.
 */

import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, spacing } from "../../../theme/tokens";
import { jsonList } from "../../../engine/compendium";
import { ABILITY_FULL, backgroundAbilities, defaultBonus } from "../../../engine/builder";
import { stepEmptyText } from "./stepEmptyText";
import { DetailRows, Hint, SelectTile, StepTitle, useWide, type StepProps } from "../builderUi";
import type { BuilderContent } from "../../../data/builder";
import type { ContentBackground, ContentFeature } from "../../../types/content";

/**
 * A background's feature rows.
 *
 * @param bg - The background.
 * @param content - The builder content.
 * @returns Its features, in order.
 */
export function backgroundFeatures(bg: ContentBackground, content: BuilderContent): ContentFeature[] {
	return jsonList(bg.featureIds)
		.map((id) => content.features[id])
		.filter((f): f is ContentFeature => !!f);
}

/**
 * The origin feat a background grants (its "Feat" feature names it).
 *
 * @param bg - The background.
 * @param content - The builder content.
 * @returns The feat's name, or null.
 */
export function originFeat(bg: ContentBackground, content: BuilderContent): string | null {
	const row = backgroundFeatures(bg, content).find((f) => /^feat$/i.test(f.name));
	return row?.description?.trim() || null;
}

/**
 * The builder's Background step.
 *
 * Side effect: picking calls `update` (which also resets the bonus to the new background's default).
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function BackgroundStep({ state, update, content }: StepProps) {
	const t = useTheme();
	const wide = useWide();
	const picked = content.backgrounds.find((b) => b.id === state.backgroundId) ?? null;
	const sorted = [...content.backgrounds].sort((a, b) => a.name.localeCompare(b.name));

	/**
	 * Picks a background and suggests a bonus from its abilities.
	 *
	 * @param bg - The background.
	 */
	const pick = (bg: ContentBackground) => {
		if (bg.id === state.backgroundId) return;
		const allowed = backgroundAbilities(backgroundFeatures(bg, content));
		update({ backgroundId: bg.id, bonus: defaultBonus(state.bonusSplit, allowed), backgroundEquipment: null });
	};

	const grid = (
		<View style={styles.grid}>
			{sorted.length === 0 ? (
				<Hint testID="builder-background-empty">{stepEmptyText(true, "backgrounds", content.totals.backgrounds)}</Hint>
			) : (
				sorted.map((bg) => (
					<SelectTile
						key={bg.id}
						title={bg.name}
						subtitle={originFeat(bg, content) ?? undefined}
						selected={bg.id === state.backgroundId}
						onPress={() => pick(bg)}
						style={[wide ? styles.tileWide : styles.tileNarrow, styles.tile]}
						testID={`builder-background-${bg.id}`}
					/>
				))
			)}
		</View>
	);

	const allowed = picked ? backgroundAbilities(backgroundFeatures(picked, content)) : [];
	const panel = picked ? (
		<View style={[styles.panel, wide && { borderLeftColor: t.border, borderLeftWidth: 1 }]} testID="builder-background-panel">
			<Text style={[styles.panelTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{picked.name}</Text>
			<DetailRows
				rows={[
					["Skills", jsonList(picked.skillProficiencies).join(", ")],
					["Tool", jsonList(picked.toolProficiencies).join(", ")],
					["Origin feat", originFeat(picked, content)],
					["Ability bonus", allowed.map((a) => ABILITY_FULL[a]).join(", ")],
				]}
				testID="builder-background-details"
			/>
			<Hint>The ability bonus is split on the Abilities step: +2 / +1, or +1 to all three.</Hint>
		</View>
	) : null;

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-background">
			<StepTitle title="Choose a background" />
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
	desc: { fontFamily: FONTS.body, fontSize: 15 },
});
