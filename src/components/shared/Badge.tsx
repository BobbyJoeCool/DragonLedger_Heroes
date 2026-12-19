/** Small rounded label for conditions and tags. */

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";

interface BadgeProps {
	label: string;
	variant?: "buff" | "debuff" | "neutral";
}

/**
 * Shows a short label in a rounded chip, colored by variant.
 *
 * @param props.label - Text inside the chip.
 * @param props.variant - "buff" (success color), "debuff" (accent, used for conditions) or "neutral" (border color).
 * @returns The chip.
 */
export function Badge({ label, variant = "neutral" }: BadgeProps) {
	const t = useTheme();
	const bgMap = {
		buff: t.success,
		debuff: t.accent,
		neutral: t.border,
	};
	const textColor = variant === "neutral" ? t.ink : t.surface;

	return (
		<View style={[styles.badge, { backgroundColor: bgMap[variant] }]}>
			<Text style={[typography.caption, { color: textColor }]}>{label}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	badge: {
		paddingHorizontal: spacing.sm,
		paddingVertical: spacing.xs,
		borderRadius: radii.full,
		marginRight: spacing.xs,
		marginBottom: spacing.xs,
	},
});
