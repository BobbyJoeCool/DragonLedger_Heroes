/**
 * The lines at the bottom of Core Stats (docs/UI_DESIGN.md, "Character pane"):
 * resistances, immunities, vulnerabilities, senses and what others have on
 * attacks against the character, each kind on a line of its own and only when there is any. Tap a line to see what gives each one.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import type { ResolvedEffects } from "../../engine/mechanicalEffects";
import { sourceLabel, traitLines, type TraitLine } from "../../engine/sheetStats";
import { openSource } from "../notes/sourcePopups";
import { PopupText } from "../rolls/RollViews";

/** What each kind means, for its popup. */
const MEANING: Record<TraitLine["kind"], string> = {
	resistance: "You take half damage of these types. The Hit Points popup works it out when you pick the damage type.",
	immunity: "You take no damage of these types. The Hit Points popup works it out when you pick the damage type.",
	vulnerability: "You take double damage of these types. The Hit Points popup works it out when you pick the damage type.",
	sense: "What you can sense besides normal sight, and how far.",
	attacksAgainst: "What others have on attack rolls against you. Tell whoever rolls them. Advantage and Disadvantage that count at the same time cancel out.",
};

/**
 * The trait lines.
 *
 * @param props.resolved - Resolved effects.
 * @param props.size - The character's size, for an item's actions.
 * @returns The lines, or nothing when the character has none.
 */
export function TraitLines({ resolved, size }: { resolved: ResolvedEffects; size: string | null }) {
	const t = useTheme();
	const popup = usePopup();
	const lines = traitLines(resolved);
	if (!lines.length) return null;
	return (
		<View style={[styles.lines, { borderTopColor: t.border }]} testID="trait-lines">
			{lines.map((line) => {
				// Who causes it matters right away for attacks: "Disadvantage (Blur)".
				const text = line.entries.map((e) => (line.kind === "attacksAgainst" && e.sources.length ? `${e.label} (${e.sources.map((s) => s.name).join(", ")})` : e.label)).join(", ");
				return (
					<Touchable
						key={line.kind}
						onPress={() => openTraits(popup, line, size)}
						accessibilityLabel={`${line.title}: ${text}`}
						accessibilityHint="Shows where they come from"
						style={styles.line}
						testID={`trait-${line.kind}`}
					>
						<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>{line.title}</Text>
						<Text style={[styles.text, { color: t.ink }]}>{text}</Text>
					</Touchable>
				);
			})}
		</View>
	);
}

/**
 * Opens what gives each resistance or sense of a line.
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param line - The line.
 * @param size - The character's size.
 */
function openTraits(popup: PopupController, line: TraitLine, size: string | null): void {
	popup.open({ title: line.title, subtitle: "Where they come from", testID: "trait-sources", children: <TraitSources popup={popup} line={line} size={size} /> });
}

/**
 * The popup's rows: a resistance, a sense or a kind of attack, and each feature, item, spell or condition that gives it.
 *
 * Side effect: tapping a source closes the popup and opens it.
 *
 * @param props.popup - The popup controller.
 * @param props.line - The line.
 * @param props.size - The character's size.
 * @returns The rows.
 */
function TraitSources({ popup, line, size }: { popup: PopupController; line: TraitLine; size: string | null }) {
	const t = useTheme();
	return (
		<View>
			<PopupText>{MEANING[line.kind]}</PopupText>
			{line.entries.map((entry, i) => (
				<View key={entry.label} style={[styles.entry, { borderBottomColor: t.border }]}>
					<Text style={[styles.text, styles.bold, { color: t.ink }]}>{entry.label}</Text>
					<View style={styles.sources}>
						{entry.sources.map((source, n) => (
							<Touchable
								key={`${source.key}-${n}`}
								onPress={() => openSource(popup, source, { size })}
								accessibilityLabel={`${entry.label}, ${sourceLabel(source)}`}
								accessibilityHint="Opens where it comes from"
								style={styles.source}
								testID={`trait-source-${i}-${n}`}
							>
								<Text style={[styles.text, { color: t.accent }]}>{sourceLabel(source)} ›</Text>
							</Touchable>
						))}
					</View>
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	lines: { marginTop: 12, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth },
	line: { flexDirection: "row", alignItems: "baseline", gap: 10, minHeight: 44, paddingVertical: 10 },
	title: { fontSize: 13, width: 104 },
	text: { fontFamily: FONTS.body, fontSize: 16, flexShrink: 1 },
	bold: { fontFamily: FONTS.bodyBold },
	entry: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
	sources: { alignItems: "flex-end", flexShrink: 1 },
	source: { minHeight: 44, justifyContent: "center" },
});
