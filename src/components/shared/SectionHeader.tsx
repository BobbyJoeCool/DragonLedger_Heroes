/** Section heading in the theme's display font and accent color. */

import React from "react";
import { Text, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing } from "../../theme/tokens";

/**
 * Renders a section heading.
 *
 * @param props.title - Heading text (shown in caps).
 * @returns The heading.
 */
export function SectionHeader({ title }: { title: string }) {
	const t = useTheme();
	return (
		<Text style={[styles.header, typography.caption, { color: t.accent, fontFamily: t.fontDisplay }]}>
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
