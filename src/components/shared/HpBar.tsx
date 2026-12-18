import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";

interface HpBarProps {
	current: number;
	max: number;
	temp: number;
	onPress?: () => void;
}

export function HpBar({ current, max, temp, onPress }: HpBarProps) {
	const t = useTheme();
	const pct = max > 0 ? Math.min(current / max, 1) : 0;
	const barColor =
		pct > 0.5 ? t.hpBar : pct > 0.25 ? t.warning : t.danger;

	const content = (
		<View style={styles.container}>
			<View style={styles.labelRow}>
				<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>
					HP
				</Text>
				<Text style={[typography.mono, { color: t.text }]}>
					{current}/{max}
					{temp > 0 ? ` (+${temp})` : ""}
				</Text>
			</View>
			<View style={[styles.track, { backgroundColor: t.hpBarBg }]}>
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
