/** Hit point bar with current / max and temp HP. */

import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii, FIXED_COLORS } from "../../theme/tokens";

interface HpBarProps {
	current: number;
	max: number;
	temp: number;
	onPress?: () => void;
}

/**
 * Shows hit points as a bar: HP green above half, warning at half or less,
 * danger at a quarter or less.
 *
 * @param props.current - Current HP.
 * @param props.max - Maximum HP; 0 shows an empty bar.
 * @param props.temp - Temporary HP, shown when above 0.
 * @param props.onPress - Called when the bar is tapped; omit for a static bar.
 * @returns The bar, pressable when onPress is given.
 */
export function HpBar({ current, max, temp, onPress }: HpBarProps) {
	const t = useTheme();
	const pct = max > 0 ? Math.min(current / max, 1) : 0;
	const barColor =
		pct > 0.5 ? FIXED_COLORS.hp : pct > 0.25 ? t.warning : t.danger;

	const content = (
		<View style={styles.container}>
			<View style={styles.labelRow}>
				<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>
					HP
				</Text>
				<Text style={[typography.mono, { color: t.ink }]}>
					{current}/{max}
					{temp > 0 ? ` (+${temp})` : ""}
				</Text>
			</View>
			<View style={[styles.track, { backgroundColor: t.border }]}>
				<View
					style={[
						styles.fill,
						{ width: `${pct * 100}%`, backgroundColor: barColor },
					]}
				/>
			</View>
		</View>
	);

	if (onPress) {
		return <Pressable onPress={onPress}>{content}</Pressable>;
	}
	return content;
}

const styles = StyleSheet.create({
	container: { marginBottom: spacing.md },
	labelRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		marginBottom: spacing.xs,
	},
	track: {
		height: 12,
		borderRadius: radii.full,
		overflow: "hidden",
	},
	fill: {
		height: "100%",
		borderRadius: radii.full,
	},
});
