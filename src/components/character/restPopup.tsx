/**
 * The ☰ menu's Short rest and Long rest popups: what the rest will reset, then
 * Rest to apply it. An interim version until the full rest screens (hit dice
 * stepper, before → after, Interrupted rest) arrive in Phase 9.7.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { PopupController } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { effectiveMaxHp } from "../../engine/hp";
import { takeRest } from "../../engine/rest";
import { RestType } from "../../types/character";
import { PopupText } from "../rolls/RollViews";

/**
 * Opens a rest popup for the active character.
 *
 * Side effects (on Rest): saves character state and adds a Roll history entry
 * holding the state before the rest (for undo later).
 *
 * @param popup - The popup controller.
 * @param restType - RestType.Short or RestType.Long.
 */
export function openRestPopup(popup: PopupController, restType: RestType.Short | RestType.Long) {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const resolved = store.resolvedEffects;
	if (!state || !resolved) return;
	const maxHp = effectiveMaxHp(store.computedMaxHp, state.maxHpOverride);
	const outcome = takeRest(state, restType, resolved, maxHp);
	const short = restType === RestType.Short;

	popup.open({
		title: short ? "Short Rest" : "Long Rest",
		subtitle: short ? "1 hour" : "8 hours",
		testID: "rest",
		children: (
			<View>
				{outcome.changes.length === 0 ? (
					<PopupText testID="rest-nothing">Nothing to recover.</PopupText>
				) : (
					outcome.changes.map((c) => <RestLine key={c} text={c} />)
				)}
				{short ? <PopupText>Spend hit dice to heal from the Hit Points box.</PopupText> : null}
			</View>
		),
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Rest",
				onPress: () => {
					const s = useCharacterStore.getState();
					void s.saveState(outcome.state);
					void s.recordRoll({
						rollType: "rest",
						label: short ? "Short rest" : "Long rest",
						components: [],
						grandTotal: null,
						advantageState: null,
						rawD20Rolls: null,
						modifiers: null,
						context: { restType, changes: outcome.changes, before: state },
					});
				},
			},
		],
	});
}

/**
 * One line of what a rest resets, with a bullet.
 *
 * @param props.text - The line.
 * @returns The row.
 */
function RestLine({ text }: { text: string }) {
	const t = useTheme();
	return (
		<Text style={[styles.line, { color: t.ink }]}>
			<Text style={{ color: t.accent }}>• </Text>
			{text}
		</Text>
	);
}

const styles = StyleSheet.create({
	line: { fontFamily: FONTS.body, fontSize: 17, marginBottom: 6 },
});
