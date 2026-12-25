/** Pill buttons: one filled primary style and one outlined secondary style. */

import React from "react";
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";

/** Visual weight of a button. */
export type ButtonVariant = "primary" | "secondary";

export interface ButtonProps {
	/** Button text. */
	label: string;
	/** Called on tap. Not called while disabled. */
	onPress: () => void;
	/** "primary" fills with the accent; "secondary" is outlined on the surface color. */
	variant?: ButtonVariant;
	/** Dims the button and ignores taps. */
	disabled?: boolean;
	/** "md" for popups and forms, "sm" for empty states and inline actions. */
	size?: "sm" | "md";
	/** Stretches to fill its row (flex: 1). */
	grow?: boolean;
	/** Draws a glow ring, e.g. Roll crit after a natural 20. */
	highlighted?: boolean;
	/** Extra layout style for the outer pressable. */
	style?: StyleProp<ViewStyle>;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Renders a pill button in the theme's accent.
 *
 * @param props - See {@link ButtonProps}.
 * @returns The button.
 */
export function Button({
	label,
	onPress,
	variant = "primary",
	disabled = false,
	size = "md",
	grow = false,
	highlighted = false,
	style,
	testID,
}: ButtonProps) {
	const t = useTheme();
	const primary = variant === "primary";
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			accessibilityLabel={label}
			disabled={disabled}
			onPress={onPress}
			testID={testID}
			style={({ pressed }) => [
				size === "sm" ? styles.sm : styles.md,
				{
					backgroundColor: primary ? t.accent : t.surface,
					borderColor: t.accent,
					opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
				},
				highlighted && { shadowColor: t.accent, shadowOpacity: 0.8, shadowRadius: 8, elevation: 6 },
				grow && styles.grow,
				style,
			]}
		>
			<Text
				style={[
					size === "sm" ? styles.labelSm : styles.labelMd,
					{ color: primary ? t.surface : t.accent },
				]}
			>
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	md: {
		minHeight: 48,
		borderRadius: radii.full,
		borderWidth: 2,
		paddingHorizontal: spacing.xl,
		alignItems: "center",
		justifyContent: "center",
	},
	sm: {
		minHeight: 34,
		borderRadius: radii.full,
		borderWidth: 1.5,
		paddingHorizontal: spacing.md,
		alignItems: "center",
		justifyContent: "center",
	},
	// Its width comes from the row, so the padding only keeps the label off the rounded ends: with the
	// usual padding, "Remove" broke over two lines when three buttons shared a phone's width.
	grow: { flex: 1, paddingHorizontal: spacing.sm },
	labelMd: { fontFamily: FONTS.bodySemiBold, fontSize: 18, textAlign: "center" },
	labelSm: { fontFamily: FONTS.bodySemiBold, fontSize: 14, textAlign: "center" },
});
