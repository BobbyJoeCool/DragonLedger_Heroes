import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";

interface StatBoxProps {
	label: string;
	value: string | number;
	onPress?: () => void;
}

export function StatBox({ label, value, onPress }: StatBoxProps) {
	const t = useTheme();
	const content = (
		<View style={[styles.box, { backgroundColor: t.bgCard, borderColor: t.border }]}>
			<Text style={[typography.stat, { color: t.text }]}>{value}</Text>
			<Text style={[typography.caption, { color: t.textMuted }]}>{label}</Text>
		</View>
	);
	if (onPress) {
		return <Pressable onPress={onPress}>{content}</Pressable>;
	}
	return content;
}

const styles = StyleSheet.create({
	box: {
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
		paddingVertical: spacing.md,
		paddingHorizontal: spacing.lg,
		minWidth: 80,
	},
});
