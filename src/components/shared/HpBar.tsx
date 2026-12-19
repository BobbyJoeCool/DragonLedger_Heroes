/** Hit point capsule: textured green bar with "current / max" on it. */

import React from "react";
import { Image, View, Text, StyleSheet } from "react-native";
import { Touchable } from "../gestures/Touchable";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS } from "../../theme/tokens";
import { PAPER_GRAIN } from "../../theme/textures";

interface HpBarProps {
	/** Current HP. */
	current: number;
	/** Maximum HP; 0 shows an empty bar. */
	max: number;
	/** Temporary HP, shown after the numbers when above 0. */
	temp: number;
	/** Called when the capsule is tapped; omit for a static bar. */
	onPress?: () => void;
	/** Called on long press (max HP breakdown). */
	onLongPress?: () => void;
}

/**
 * Returns how full the bar is, from 0 to 1.
 *
 * @param current - Current HP.
 * @param max - Maximum HP.
 * @returns current / max limited to 0..1; 0 when max is 0 or less.
 */
export function hpFraction(current: number, max: number): number {
	if (max <= 0) return 0;
	return Math.max(0, Math.min(current / max, 1));
}

/**
 * Renders the HP capsule. The green fill shrinks with HP over a dark track;
 * the color never changes with theme or HP (docs/UI_DESIGN.md).
 *
 * @param props - See HpBarProps.
 * @returns The capsule, pressable when onPress or onLongPress is given.
 */
export function HpBar({ current, max, temp, onPress, onLongPress }: HpBarProps) {
	const t = useTheme();
	const pct = hpFraction(current, max);
	const label = `${current} / ${max}${temp > 0 ? `  +${temp} temp` : ""}`;

	const content = (
		<View style={[styles.capsule, { borderColor: FIXED_COLORS.hpEdge, backgroundColor: FIXED_COLORS.hpEdge }]}>
			<View testID="hp-fill" style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: FIXED_COLORS.hp }]} />
			<Image source={PAPER_GRAIN} resizeMode="repeat" style={styles.grain} />
			<Text style={styles.text}>{label}</Text>
		</View>
	);

	if (onPress || onLongPress) {
		return (
			<Touchable
				accessibilityLabel={`Hit points ${current} of ${max}${temp > 0 ? `, ${temp} temporary` : ""}`}
				longPressLabel="Show hit point maximum"
				onPress={onPress}
				onLongPress={onLongPress}
				style={styles.wrap}
			>
				{content}
			</Touchable>
		);
	}
	return <View style={styles.wrap} accessibilityLabel={`Hit points ${current} of ${max}`}>{content}</View>;
}

const styles = StyleSheet.create({
	wrap: { marginBottom: 12 },
	capsule: {
		height: 38,
		borderRadius: 19,
		borderWidth: 2,
		overflow: "hidden",
		justifyContent: "center",
		alignItems: "center",
	},
	fill: { position: "absolute", left: 0, top: 0, bottom: 0 },
	grain: { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%", opacity: 0.6 },
	text: {
		fontFamily: FONTS.bodyBold,
		fontSize: 22,
		color: "#FFFFFF",
		textShadowColor: "rgba(0,0,0,0.5)",
		textShadowOffset: { width: 0, height: 1 },
		textShadowRadius: 2,
	},
});
