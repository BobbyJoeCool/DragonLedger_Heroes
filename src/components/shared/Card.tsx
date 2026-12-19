/** Plain content card in the theme's card color. */

import React from "react";
import { View, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/tokens";

interface CardProps {
	/** Card content. */
	children: React.ReactNode;
	/** Extra style, e.g. a selected border color. */
	style?: StyleProp<ViewStyle>;
}

/**
 * Renders content on a card: card background, thin border, small radius.
 *
 * @param props - See CardProps.
 * @returns The card.
 */
export function Card({ children, style }: CardProps) {
	const t = useTheme();
	return (
		<View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }, style]}>
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderRadius: radii.sm,
		borderWidth: 1,
		padding: spacing.lg,
		marginBottom: spacing.md,
	},
});
