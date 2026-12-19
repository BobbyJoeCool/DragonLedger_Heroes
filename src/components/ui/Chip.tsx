/** Small rounded labels: ability, source, Oath, Resource, Worn, Attuned, conditions. */

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";

/** How a chip is filled. */
export type ChipVariant = "outline" | "filled" | "success" | "muted";

export interface ChipProps {
	/** Chip text. */
	label: string;
	/**
	 * "outline": accent border and text (default).
	 * "filled": accent background (active conditions, a changed ability badge).
	 * "success": success color background.
	 * "muted": border-colored background with ink text.
	 */
	variant?: ChipVariant;
	/** "sm" for badges inside rows, "md" for tappable chips such as conditions. */
	size?: "sm" | "md";
	/** Makes the chip tappable. */
	onPress?: () => void;
	/** Called on long press (e.g. a condition's rules card). */
	onLongPress?: () => void;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Renders a chip. Tappable when onPress or onLongPress is given.
 *
 * @param props - See {@link ChipProps}.
 * @returns The chip.
 */
export function Chip({ label, variant = "outline", size = "sm", onPress, onLongPress, testID }: ChipProps) {
	const t = useTheme();
	const colors = {
		outline: { bg: "transparent", border: t.accent, ink: t.accent },
		filled: { bg: t.accent, border: t.accent, ink: t.surface },
		success: { bg: t.success, border: t.success, ink: t.surface },
		muted: { bg: t.border, border: t.border, ink: t.ink },
	}[variant];
	const body = (
		<View
			testID={onPress || onLongPress ? undefined : testID}
			style={[
				size === "md" ? styles.md : styles.sm,
				{ backgroundColor: colors.bg, borderColor: colors.border },
			]}
		>
			<Text style={[size === "md" ? styles.labelMd : styles.labelSm, { color: colors.ink }]}>{label}</Text>
		</View>
	);
	if (!onPress && !onLongPress) return body;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			onLongPress={onLongPress}
			testID={testID}
			style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
		>
			{body}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	sm: {
		borderWidth: 1.2,
		borderRadius: radii.full,
		paddingHorizontal: 6,
		paddingVertical: 2,
		alignSelf: "flex-start",
	},
	md: {
		borderWidth: 1,
		borderRadius: radii.full,
		paddingHorizontal: 12,
		minHeight: 30,
		justifyContent: "center",
		alignSelf: "flex-start",
	},
	labelSm: { fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.5 },
	labelMd: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
});
