/**
 * The body of the "Open <tab> in…" popup shown on a long press of a tab:
 * one card per pane, with a pane diagram and what the tab would replace.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Touchable } from "../gestures/Touchable";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";
import { PaneMarkers } from "./PaneMarkers";
import { TAB_LABELS, paneNames, type TabId } from "./paneLayout";

export interface PanePickerProps {
	/** The tab being placed. */
	tab: TabId;
	/** The tab in each pane, left to right. */
	tabs: TabId[];
	/** Called with the chosen pane index. */
	onPick: (paneIndex: number) => void;
}

/**
 * Draws the pane choices.
 *
 * @param props - See {@link PanePickerProps}.
 * @returns The choices.
 */
export function PanePicker({ tab, tabs, onPick }: PanePickerProps) {
	const t = useTheme();
	const names = paneNames(tabs.length);
	return (
		<View style={styles.row}>
			{tabs.map((current, i) => {
				const note = current === tab ? "open here now" : `replaces ${TAB_LABELS[current]}`;
				return (
					<Touchable
						key={i}
						onPress={() => onPick(i)}
						accessibilityLabel={`${names[i]}, ${note}`}
						testID={`pane-picker-${i}`}
						style={({ pressed }) => [
							styles.card,
							{ borderColor: t.border, backgroundColor: pressed ? t.card : t.surface },
						]}
					>
						<PaneMarkers count={tabs.length} filled={i} color={t.accent} size="lg" />
						<Text style={[styles.name, { color: t.ink }]}>{names[i]}</Text>
						<Text style={[styles.note, { color: t.muted }]}>{note}</Text>
					</Touchable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", gap: spacing.sm },
	card: { flex: 1, alignItems: "center", gap: spacing.xs, borderWidth: 1, borderRadius: 6, padding: spacing.md },
	name: { fontSize: 17 },
	note: { fontSize: 13, textAlign: "center" },
});
