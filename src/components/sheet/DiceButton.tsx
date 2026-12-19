/** The floating crimson dice button, bottom right above the tab bar, on every sheet screen. */

import React from "react";
import { StyleSheet, Text } from "react-native";
import { Touchable } from "../gestures/Touchable";
import { useTheme } from "../../theme/ThemeContext";

/**
 * Draws the dice button.
 *
 * @param props.onPress - Opens the dice roller.
 * @returns The button.
 */
export function DiceButton({ onPress }: { onPress: () => void }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityLabel="Dice roller"
			testID="sheet-dice-button"
			style={({ pressed }) => [
				styles.button,
				{ backgroundColor: t.accent, borderColor: t.surface, opacity: pressed ? 0.85 : 1, shadowColor: "#000" },
			]}
		>
			<Text style={[styles.die, { color: t.surface }]}>⚂</Text>
		</Touchable>
	);
}

const styles = StyleSheet.create({
	button: {
		position: "absolute",
		right: 18,
		bottom: 18,
		width: 58,
		height: 58,
		borderRadius: 29,
		borderWidth: 2,
		alignItems: "center",
		justifyContent: "center",
		shadowOpacity: 0.3,
		shadowRadius: 6,
		shadowOffset: { width: 0, height: 3 },
		elevation: 6,
	},
	die: { fontSize: 32, lineHeight: 36 },
});
