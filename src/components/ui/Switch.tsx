/** On/off switch drawn in the theme accent (the designs' own switch, not the platform one). */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";

/**
 * Renders a switch. On: accent track, knob on the right. Off: surface track
 * with an accent outline, knob on the left.
 *
 * @param props.value - Whether the switch is on.
 * @param props.onValueChange - Called with the new value on tap.
 * @param props.disabled - Dims the switch and ignores taps.
 * @param props.accessibilityLabel - What the switch controls, for screen readers.
 * @param props.testID - Test id for tests and E2E.
 * @returns The switch.
 */
export function Switch({
	value,
	onValueChange,
	disabled = false,
	accessibilityLabel,
	testID,
}: {
	value: boolean;
	onValueChange: (next: boolean) => void;
	disabled?: boolean;
	accessibilityLabel?: string;
	testID?: string;
}) {
	const t = useTheme();
	return (
		<Pressable
			accessibilityRole="switch"
			accessibilityState={{ checked: value, disabled }}
			accessibilityLabel={accessibilityLabel}
			disabled={disabled}
			onPress={() => onValueChange(!value)}
			hitSlop={8}
			testID={testID}
			style={[
				styles.track,
				{
					backgroundColor: value ? t.accent : t.surface,
					borderColor: t.accent,
					opacity: disabled ? 0.45 : 1,
					justifyContent: value ? "flex-end" : "flex-start",
				},
			]}
		>
			<View style={[styles.knob, { backgroundColor: value ? t.surface : t.accent }]} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	track: {
		width: 52,
		height: 30,
		borderRadius: 15,
		borderWidth: 2,
		padding: 3,
		flexDirection: "row",
		alignItems: "center",
	},
	knob: { width: 20, height: 20, borderRadius: 10 },
});
