/** Double accent frame used by weapon cards and the proficiency bar. */

import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";

/**
 * Wraps content in a thick accent border with a thin accent line 3 points
 * outside it.
 *
 * @param props.children - Content inside the frame.
 * @param props.background - Fill inside the frame; defaults to the card color.
 * @param props.style - Extra style for the inner frame (padding, layout).
 * @param props.dimmed - Draws at reduced opacity (e.g. a weapon set that isn't equipped).
 * @returns The framed content.
 */
export function DoubleFrame({
	children,
	background,
	style,
	dimmed = false,
}: {
	children: React.ReactNode;
	background?: string;
	style?: StyleProp<ViewStyle>;
	dimmed?: boolean;
}) {
	const t = useTheme();
	return (
		<View style={[styles.outer, { borderColor: t.accent, opacity: dimmed ? 0.45 : 1 }]}>
			<View style={[styles.inner, { borderColor: t.accent, backgroundColor: background ?? t.card }, style]}>
				{children}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	outer: { borderWidth: 1, padding: 3 },
	inner: { borderWidth: 2.5, padding: 8 },
});
