/** Section heading in the theme's display font and accent, with a tapered rule under it. */

import React from "react";
import { Text, View, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";
import { TaperedDivider } from "../ui/TaperedDivider";

/**
 * Renders a section heading followed by a tapered divider.
 *
 * @param props.title - Heading text.
 * @returns The heading.
 */
export function SectionHeader({ title }: { title: string }) {
	const t = useTheme();
	return (
		<View style={styles.wrap}>
			<Text accessibilityRole="header" style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{title}
			</Text>
			<TaperedDivider />
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { marginTop: spacing.lg, marginBottom: spacing.xs, paddingHorizontal: spacing.xs },
	title: { fontSize: 20, letterSpacing: 0.3 },
});
