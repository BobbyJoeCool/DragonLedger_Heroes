/** The small boxes under a tab (and in the pane picker) that show pane positions. */

import React from "react";
import { StyleSheet, View } from "react-native";

/**
 * Draws one small box per pane, filling the one at `filled`.
 *
 * @param props.count - Number of panes.
 * @param props.filled - Index of the filled box, or -1 for none.
 * @param props.color - Fill and outline color.
 * @param props.size - "sm" under tabs, "lg" in the pane picker.
 * @returns The markers.
 */
export function PaneMarkers({
	count,
	filled,
	color,
	size = "sm",
}: {
	count: number;
	filled: number;
	color: string;
	size?: "sm" | "lg";
}) {
	const box = size === "sm" ? styles.sm : styles.lg;
	return (
		<View style={[styles.row, size === "lg" && styles.rowLg]}>
			{Array.from({ length: count }, (_, i) => (
				<View key={i} style={[box, { borderColor: color, backgroundColor: i === filled ? color : "transparent" }]} />
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", gap: 3 },
	rowLg: { gap: 5 },
	sm: { width: 14, height: 8, borderWidth: 1, borderRadius: 2 },
	lg: { width: 22, height: 30, borderWidth: 1.5, borderRadius: 3 },
});
