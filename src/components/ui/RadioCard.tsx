/** Radio option card: one choice of a list where exactly one is selected (crit rule, coin handling). */

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";

/**
 * Renders one radio option as a card with a title and optional description.
 *
 * @param props.label - Option title.
 * @param props.description - Second line, e.g. "Critical: 2d12 + 4".
 * @param props.selected - Whether this option is the chosen one.
 * @param props.onPress - Called on tap.
 * @param props.testID - Test id for tests and E2E.
 * @returns The option card.
 */
export function RadioCard({
	label,
	description,
	selected,
	onPress,
	testID,
}: {
	label: string;
	description?: string;
	selected: boolean;
	onPress: () => void;
	testID?: string;
}) {
	const t = useTheme();
	return (
		<Pressable
			accessibilityRole="radio"
			accessibilityState={{ checked: selected }}
			accessibilityLabel={description ? `${label}, ${description}` : label}
			onPress={onPress}
			testID={testID}
			style={[
				styles.card,
				{ backgroundColor: t.surface, borderColor: selected ? t.accent : t.border, borderWidth: selected ? 2 : 1 },
			]}
		>
			<View style={[styles.radio, { borderColor: t.accent }]}>
				{selected ? <View style={[styles.dot, { backgroundColor: t.accent }]} /> : null}
			</View>
			<View style={styles.text}>
				<Text style={[styles.label, { color: t.ink }]}>{label}</Text>
				{description ? <Text style={[styles.description, { color: t.muted }]}>{description}</Text> : null}
			</View>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 12, borderRadius: radii.sm, marginVertical: 4 },
	radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
	dot: { width: 22, height: 22, borderRadius: 11 },
	text: { flex: 1 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	description: { fontFamily: FONTS.body, fontSize: 14, marginTop: 2 },
});
