import React from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Icon } from "../icons/Icon";

const PIN_TYPE_ICONS: Record<string, string> = {
	spell: "spells",
	item: "inventory",
	feature: "features",
	action: "action",
	custom: "_none",
};

export function QuickAccess() {
	const t = useTheme();
	const pins = useCharacterStore((s) => s.activeState?.quickAccessPins ?? []);
	const removePin = useCharacterStore((s) => s.removeQuickAccessPin);

	if (pins.length === 0) return null;

	return (
		<View style={styles.container}>
			<Text style={[styles.header, { color: t.textMuted }]}>QUICK ACCESS</Text>
			<View style={styles.grid}>
				{pins.map((pin) => (
					<Pressable
						key={pin.id}
						style={[styles.pin, { backgroundColor: t.bgCard, borderColor: t.border }]}
						onLongPress={() =>
							Alert.alert("Remove Pin", `Remove "${pin.label}" from Quick Access?`, [
								{ text: "Cancel", style: "cancel" },
								{
									text: "Remove",
									style: "destructive",
									onPress: () => removePin(pin.id),
								},
							])
						}
					>
						<Icon
							category="menu"
							name={PIN_TYPE_ICONS[pin.pinType] ?? "_none"}
							size={18}
							color={t.accent}
						/>
						<Text
							style={[typography.bodySmall, { color: t.text }]}
							numberOfLines={1}
						>
							{pin.label}
						</Text>
						{pin.subtitle && (
							<Text
								style={[styles.subtitle, { color: t.textMuted }]}
								numberOfLines={1}
							>
								{pin.subtitle}
							</Text>
						)}
					</Pressable>
				))}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		marginBottom: spacing.lg,
	},
	header: {
		fontSize: 11,
		fontWeight: "500",
		letterSpacing: 0.5,
		textTransform: "uppercase",
		marginBottom: spacing.sm,
	},
	grid: {
		flexDirection: "row",
		flexWrap: "wrap",
		gap: spacing.sm,
	},
	pin: {
		flexDirection: "row",
		alignItems: "center",
		gap: spacing.xs,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
	},
	subtitle: {
		fontSize: 11,
	},
});
