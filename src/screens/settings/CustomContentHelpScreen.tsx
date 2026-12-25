/**
 * How to write starting equipment for a class or background of your own, opened
 * from Settings → Content sources. The same rules, longer, are in docs/CUSTOM_CONTENT.md;
 * its examples are tested against the reader (engine/startingEquipment).
 */

import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";

/** One rule: what it's for, how it works, and text to copy. */
export interface EquipmentHelp {
	title: string;
	text: string;
	example: string;
}

/** The rules, in the order shown. */
export const EQUIPMENT_HELP: readonly EquipmentHelp[] = [
	{
		title: "Whole packages",
		text: "Put a letter in brackets before each package, and commas between its items. End with gold if it gives any. Add (C), (D) and so on for more packages.",
		example: "Choose A or B: (A) Spear, 2 Daggers, Explorer's Pack, and 28 GP; or (B) 50 GP",
	},
	{
		title: "Several separate choices",
		text: "Write one choice per line, each starting with a bullet. A line without letters is always given.",
		example: "• (a) a greataxe or (b) any martial melee weapon\n• (a) two handaxes or (b) any simple weapon\n• An explorer's pack and four javelins",
	},
	{
		title: "How many",
		text: "Use a number or a word in front of the item. For ammunition, the number can also go in brackets after it.",
		example: "• Two daggers, 6 Javelins, and arrows (20)",
	},
	{
		title: "Let the player pick a weapon",
		text: "Write “any” and the kind: simple or martial, melee or ranged, or both. “Two martial weapons” asks twice.",
		example: "• (a) a martial weapon and a shield or (b) two martial weapons",
	},
	{
		title: "Let the player pick a kind",
		text: "Name the group and the player is asked which: Holy Symbol, Druidic Focus, Musical Instrument, Gaming Set or Artisan's Tools. Put the kind in brackets to choose it for them.",
		example: "• A holy symbol, Druidic Focus (Yew Wand), and a musical instrument of your choice",
	},
	{
		title: "A tool with its proficiency",
		text: "Write “Choose one kind of Gaming Set” as the tool proficiency, and “(same as above)” after the item. The player picks once and gets both. If they take the gold, they still pick the proficiency.",
		example: "Choose A or B: (A) Spear, Gaming Set (same as above), and 14 GP; or (B) 50 GP",
	},
];

/**
 * The help page.
 *
 * @returns The screen.
 */
export function CustomContentHelpScreen() {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const body = [styles.body, { color: t.ink }];
	return (
		<ScrollView
			style={{ backgroundColor: t.background }}
			contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + spacing.xl, paddingLeft: insets.left + spacing.lg, paddingRight: insets.right + spacing.lg }]}
			testID="custom-content-help"
		>
			<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>Starting equipment</Text>
			<Text style={body}>
				The builder reads a class's or background's starting equipment from its text. Write yours in one of these ways and the player gets the same buttons as for the built-in ones.
			</Text>
			<Text style={body}>An editor for your own classes and backgrounds is planned for a later update.</Text>
			{EQUIPMENT_HELP.map((h) => (
				<View key={h.title} style={styles.rule}>
					<Text accessibilityRole="header" style={[styles.heading, { color: t.ink }]}>
						{h.title}
					</Text>
					<Text style={body}>{h.text}</Text>
					<View style={[styles.example, { borderColor: t.border, backgroundColor: t.surface }]}>
						<Text selectable style={body}>
							{h.example}
						</Text>
					</View>
				</View>
			))}
			<Text style={body}>An item the app doesn't know is added as a custom item with the name you wrote.</Text>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	page: { paddingTop: spacing.lg, gap: spacing.md, maxWidth: 760, width: "100%", alignSelf: "center" },
	title: { fontSize: 24 },
	rule: { gap: spacing.xs },
	heading: { fontFamily: FONTS.bodyBold, fontSize: 18 },
	body: { fontFamily: FONTS.body, fontSize: 17 },
	example: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.md },
});
