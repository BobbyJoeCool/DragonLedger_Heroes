/**
 * The Notes pane's Proficiencies & Languages box: armor, weapons, tools and languages.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import type { ProficiencyLists } from "../../engine/proficiencyLists";

const LINES: { key: keyof ProficiencyLists; label: string }[] = [
	{ key: "armor", label: "Armor" },
	{ key: "weapons", label: "Weapons" },
	{ key: "tools", label: "Tools" },
	{ key: "languages", label: "Languages" },
];

/**
 * Renders the box.
 *
 * @param props.lists - The four lines (from proficiencyLists).
 * @returns The box.
 */
export function ProficienciesBox({ lists }: { lists: ProficiencyLists }) {
	const t = useTheme();
	return (
		<SubBox label="Proficiencies & Languages" testID="proficiencies-box" style={styles.box}>
			{LINES.map(({ key, label }) => (
				<View key={key} style={styles.line} testID={`proficiency-${key}`} accessible accessibilityLabel={`${label}: ${lists[key]}`}>
					<Text style={[styles.label, { color: t.muted, fontFamily: t.fontDisplay }]}>{label}</Text>
					<Text style={[styles.value, { color: t.ink }]}>{lists[key]}</Text>
				</View>
			))}
		</SubBox>
	);
}

const styles = StyleSheet.create({
	box: { gap: 4 },
	line: { flexDirection: "row", gap: 12, paddingVertical: 2 },
	label: { width: 96, fontSize: 15 },
	value: { flex: 1, fontFamily: FONTS.body, fontSize: 17 },
});
