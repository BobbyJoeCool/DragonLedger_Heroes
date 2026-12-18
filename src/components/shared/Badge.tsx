import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";

interface BadgeProps {
	label: string;
	variant?: "buff" | "debuff" | "neutral";
}

export function Badge({ label, variant = "neutral" }: BadgeProps) {
	const t = useTheme();
	const bgMap = {
		buff: t.conditionBuff,
		debuff: t.conditionDebuff,
		neutral: t.conditionNeutral,
	};
	const textColor = variant === "neutral" ? t.text : "#FFFFFF";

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
