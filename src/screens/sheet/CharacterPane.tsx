/**
 * The Character pane (docs/UI_DESIGN.md, "Character pane"): everything used
 * turn to turn, in five boxes — Hit Points, Conditions, Core Stats, Resources
 * and Attacks. Choices left for later show above them.
 */

import React from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { useCharacterStore } from "../../store/characterStore";
import { useCharacterContent } from "../../components/character/useCharacterContent";
import { OpenChoicesCard } from "../../components/character/OpenChoicesCard";
import { HitPointsBox } from "../../components/character/HitPointsBox";
import { ConditionsBox } from "../../components/character/ConditionsBox";
import { CoreStatsBox } from "../../components/character/CoreStatsBox";
import { ResourcesBox } from "../../components/character/ResourcesBox";
import { AttacksBox } from "../../components/character/AttacksBox";

/**
 * Renders the Character pane for the active character.
 *
 * Side effect: loads the content rows the boxes need.
 *
 * @returns The pane, or a spinner until the character and its content load.
 */
export function CharacterPane() {
	const t = useTheme();
	const loaded = useCharacterStore((s) => s.activeState !== null && s.resolvedEffects !== null);
	const content = useCharacterContent();

	if (!loaded || !content.loaded) {
		return (
			<View style={styles.center}>
				<ActivityIndicator color={t.accent} testID="character-pane-loading" />
			</View>
		);
	}

	return (
		<ScrollView testID="character-pane" contentContainerStyle={styles.content}>
			<OpenChoicesCard />
			<HitPointsBox classes={content.classes} />
			<ConditionsBox conditions={content.conditions} />
			<CoreStatsBox items={content.items} race={content.race} classes={content.classes} background={content.background} />
			<ResourcesBox />
			<AttacksBox items={content.items} classes={content.classes} size={content.race?.size ?? "Medium"} />
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	// Room at the end so the last row can scroll clear of the floating dice button.
	content: { padding: 12, paddingBottom: 96, gap: 8 },
});
