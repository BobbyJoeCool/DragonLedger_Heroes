import React from "react";
import { View, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/tokens";

interface CardProps {
	children: React.ReactNode;
	style?: StyleProp<ViewStyle>;
}

export function Card({ children, style }: CardProps) {
	const t = useTheme();
	return (
		<View
			style={[
				styles.card,
				{ backgroundColor: t.bgCard, borderColor: t.border },
				style,
			]}
		>
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
		padding: spacing.lg,
		marginBottom: spacing.md,
	},
});
