/** Sub-box: accent-bordered group with a filled label tab on its top edge. */

import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radii } from "../../theme/tokens";

export interface SubBoxProps {
	/** Label shown in the tab (Hit Points, Conditions, Money…). */
	label: string;
	/** Content of the box. */
	children: React.ReactNode;
	/** Optional element on the right of the top edge, e.g. "Temp 0". */
	topRight?: React.ReactNode;
	/** Color behind the top-right element, so the border line is hidden under it; defaults to the page background. */
	backdrop?: string;
	/** Extra style for the box body (padding, gap, layout). */
	style?: StyleProp<ViewStyle>;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Renders a sub-box.
 *
 * @param props - See {@link SubBoxProps}.
 * @returns The box.
 */
export function SubBox({ label, children, topRight, backdrop, style, testID }: SubBoxProps) {
	const t = useTheme();
	return (
		<View
			testID={testID}
			accessibilityLabel={label}
			style={[styles.box, { borderColor: t.accent }, style]}
		>
			<Text
				accessibilityRole="header"
				style={[styles.tab, { backgroundColor: t.accent, color: t.background, fontFamily: t.fontDisplay }]}
			>
				{label}
			</Text>
			{topRight ? (
				<View style={[styles.topRight, { backgroundColor: backdrop ?? t.background }]}>{topRight}</View>
			) : null}
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	box: {
		borderWidth: 1.5,
		marginTop: 12,
		paddingTop: 18,
		paddingHorizontal: 10,
		paddingBottom: 10,
	},
	tab: {
		position: "absolute",
		top: -11,
		left: 10,
		paddingHorizontal: 8,
		paddingVertical: 1,
		fontSize: 14,
		letterSpacing: 0.5,
		borderRadius: radii.sm / 3,
		overflow: "hidden",
	},
	topRight: { position: "absolute", top: -10, right: 10, paddingHorizontal: 6 },
});
