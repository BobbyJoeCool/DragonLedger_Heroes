/** The accent rule under section headings: thick in the middle, pointed at both ends. */

import React from "react";
import { View } from "react-native";
import Svg, { Polygon } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";

/**
 * Draws a tapered divider across the full width.
 *
 * @param props.thickness - Height at the middle, in points (default 6).
 * @param props.color - Overrides the accent color.
 * @returns The divider.
 */
export function TaperedDivider({ thickness = 6, color }: { thickness?: number; color?: string }) {
	const t = useTheme();
	return (
		<View style={{ height: thickness, marginVertical: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
			<Svg width="100%" height={thickness} viewBox="0 0 100 2" preserveAspectRatio="none">
				<Polygon points="0,1 6,0 94,0 100,1 94,2 6,2" fill={color ?? t.accent} />
			</Svg>
		</View>
	);
}
