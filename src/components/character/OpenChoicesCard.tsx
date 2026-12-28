/**
 * The card at the top of the Character pane while choices are left for later
 * ("2 choices to make"). It opens the window where they're made.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { openChoiceText } from "../../data/choiceOptions";
import { openChoicesFor, type OpenChoice } from "../../engine/openChoices";
import type { RootStackParamList } from "../../navigation/types";
import { useCharacterStore } from "../../store/characterStore";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { Button } from "../ui";

/**
 * Renders the card for the active character.
 *
 * @returns The card, or null when nothing is open.
 */
export function OpenChoicesCard() {
	const saved = useCharacterStore((s) => s.activeSettings.openChoices);
	const classes = useCharacterStore((s) => s.activeClasses);
	const characterId = useCharacterStore((s) => s.activeCharacterId);
	const { open } = openChoicesFor(saved, classes);
	return open.length && characterId ? <Card open={open} characterId={characterId} /> : null;
}

/**
 * The card itself, apart so the navigation is only needed when it shows.
 *
 * Side effect: Choose opens the choices window.
 *
 * @param props.open - The open choices.
 * @param props.characterId - The character.
 * @returns The card.
 */
function Card({ open, characterId }: { open: OpenChoice[]; characterId: string }) {
	const t = useTheme();
	const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
	return (
		<View style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent }]} testID="open-choices-card">
			<View style={styles.grow}>
				<Text style={[styles.title, { color: t.ink }]}>{open.length === 1 ? "1 choice to make" : `${open.length} choices to make`}</Text>
				<Text style={[styles.text, { color: t.muted }]} numberOfLines={2}>
					{open.map((c) => openChoiceText(c.slot)).join(", ")}
				</Text>
			</View>
			<Button label="Choose" size="sm" onPress={() => navigation.navigate("OpenChoices", { characterId })} testID="open-choices-open" />
		</View>
	);
}

const styles = StyleSheet.create({
	card: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 2, borderRadius: radii.md, padding: 12 },
	grow: { flex: 1 },
	title: { fontFamily: FONTS.bodyBold, fontSize: 18 },
	text: { fontFamily: FONTS.body, fontSize: 15 },
});
