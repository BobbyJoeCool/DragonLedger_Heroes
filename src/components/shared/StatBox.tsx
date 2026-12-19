/** Labeled stat tile, styled like the HIT and DAMAGE tiles on weapon cards. */

import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, spacing } from "../../theme/tokens";

interface StatBoxProps {
	/** Label above the value, in the display font. */
	label: string;
	/** The value shown large. */
	value: string | number;
	/** Makes the tile tappable (e.g. roll initiative). */
	onPress?: () => void;
}

/**
 * Renders a stat tile: accent outline on the surface color, label above value.
 *
 * @param props - See StatBoxProps.
 * @returns The tile, pressable when onPress is given.
 */
export function StatBox({ label, value, onPress }: StatBoxProps) {
	const t = useTheme();
	const content = (
		<View style={[styles.box, { backgroundColor: t.surface, borderColor: t.accent }]}>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>{label}</Text>
			<Text style={[styles.value, { color: t.ink }]}>{value}</Text>
		</View>
	);
	if (onPress) {
		return (
			<Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}`} onPress={onPress}>
				{content}
			</Pressable>
		);
	}
	return content;
}

const styles = StyleSheet.create({
	box: {
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 4,
		borderWidth: 1.5,
		paddingVertical: spacing.xs,
		paddingHorizontal: spacing.md,
		minWidth: 72,
	},
	label: { fontSize: 12 },
	value: { fontFamily: FONTS.bodyBold, fontSize: 22, lineHeight: 26, fontVariant: ["tabular-nums"] },
});
