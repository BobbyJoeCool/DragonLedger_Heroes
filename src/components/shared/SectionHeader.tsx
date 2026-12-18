import React from "react";
import { Text, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing } from "../../theme/tokens";

export function SectionHeader({ title }: { title: string }) {
	const t = useTheme();
	return (
		<Text style={[styles.header, typography.caption, { color: t.textMuted }]}>
			{title}
		</Text>
	);
}

const styles = StyleSheet.create({
	header: {
		marginTop: spacing.lg,
		marginBottom: spacing.sm,
		paddingHorizontal: spacing.xs,
	},
});
