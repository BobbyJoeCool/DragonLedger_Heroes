/**
 * The Stats pane's Abilities section (docs/UI_DESIGN.md, "Stats pane"): six
 * colorable ability frames, 3 across, each with the score and a split
 * capsule — ability check on the left, saving throw on the right. A
 * proficient save fills its half with the accent.
 *
 * Tap a half: fast roll. Long press: breakdown and Roll / Advantage / Disadvantage.
 */

import React from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ColorFrame, type AbilityFrameKind } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { ABILITY_KEYS, type AbilityScores } from "../../types/character";
import type { AbilityKey } from "../../types/mechanicalEffects";
import type { ResolvedEffects } from "../../engine/mechanicalEffects";
import { ABILITY_NAMES, type Breakdown } from "../../engine/sheetStats";
import { abilityCheckBreakdown, saveBreakdown } from "../../engine/skills";
import { signed } from "../../engine/rolls";
import type { D20Request, Roller } from "../rolls/useRoller";

/**
 * The roll request for an ability check or saving throw.
 *
 * @param ability - The ability.
 * @param kind - "check" or "save".
 * @param b - The bonus breakdown.
 * @returns The request.
 */
export function abilityRequest(ability: AbilityKey, kind: "check" | "save", b: Breakdown): D20Request {
	const name = ABILITY_NAMES[ability];
	return {
		title: name,
		kindLabel: kind === "check" ? "Ability check" : "Saving throw",
		bonusLabel: kind === "check" ? `${name} check` : `${name} save`,
		kind,
		parts: b.parts,
		saveAbility: kind === "save" ? ability : undefined,
		rollType: kind === "check" ? "abilityCheck" : "savingThrow",
		testID: `${kind}-${ability}`,
	};
}

/**
 * The six ability frames with their MOD | SAV capsules, and the key under them.
 *
 * @param props.scores - Effective ability scores.
 * @param props.level - Character level.
 * @param props.resolved - Resolved feature effects.
 * @param props.roller - Rolls checks and saves.
 * @returns The grid.
 */
export function AbilityGrid({
	scores,
	level,
	resolved,
	roller,
}: {
	scores: AbilityScores;
	level: number;
	resolved: ResolvedEffects;
	roller: Roller;
}) {
	const t = useTheme();
	const { width } = useWindowDimensions();
	const frame = Math.min(116, Math.max(84, (Math.min(width, 520) - 72) / 3));

	return (
		<View>
			<View style={styles.grid}>
				{ABILITY_KEYS.map((ability) => {
					const check = abilityCheckBreakdown(ability, scores);
					const save = saveBreakdown(ability, scores, level, resolved);
					const name = ABILITY_NAMES[ability];
					return (
						<View key={ability} style={styles.cell} testID={`ability-${ability}`}>
							<Text style={[styles.name, { color: t.accent, fontFamily: t.fontDisplay }]}>{name}</Text>
							<ColorFrame kind={ability.toLowerCase() as AbilityFrameKind} width={frame}>
								<Text testID={`ability-${ability}-score`} style={[styles.score, { color: t.ink, fontSize: frame / 3.6 }]}>
									{scores[ability]}
								</Text>
							</ColorFrame>
							<View style={[styles.capsule, { borderColor: t.accent, backgroundColor: t.surface, marginTop: -frame / 5.5 }]}>
								<Touchable
									testID={`check-${ability}`}
									accessibilityLabel={`${name} check ${signed(check.total)}`}
									longPressLabel="Show the breakdown and ways to roll"
									onPress={() => roller.fastRoll(abilityRequest(ability, "check", check))}
									onLongPress={() => roller.rollOptions(abilityRequest(ability, "check", check))}
									style={styles.half}
								>
									<Text style={[styles.bonus, { color: t.ink }]}>{signed(check.total)}</Text>
								</Touchable>
								<View style={[styles.split, { backgroundColor: t.accent }]} />
								<Touchable
									testID={`save-${ability}`}
									accessibilityLabel={`${name} save ${signed(save.total)}${save.proficient ? ", proficient" : ""}`}
									longPressLabel="Show the breakdown and ways to roll"
									onPress={() => roller.fastRoll(abilityRequest(ability, "save", save))}
									onLongPress={() => roller.rollOptions(abilityRequest(ability, "save", save))}
									style={[styles.half, save.proficient && { backgroundColor: t.accent }]}
								>
									<Text style={[styles.bonus, { color: save.proficient ? t.surface : t.ink }]}>{signed(save.total)}</Text>
								</Touchable>
							</View>
						</View>
					);
				})}
			</View>
			<View style={styles.keyRow} accessible accessibilityLabel="Left side: ability check. Right side: saving throw. Tap a side to roll.">
				<View style={[styles.keyCapsule, { borderColor: t.accent }]}>
					<Text style={[styles.keyText, { color: t.ink }]}>MOD</Text>
					<View style={[styles.split, { backgroundColor: t.accent }]} />
					<Text style={[styles.keyText, { color: t.ink }]}>SAV</Text>
				</View>
				<Text style={[styles.keyHint, { color: t.muted }]}>tap a side to roll</Text>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: 14 },
	cell: { width: "33%", alignItems: "center" },
	name: { fontSize: 13, marginBottom: 2, textAlign: "center" },
	score: { fontFamily: FONTS.bodyBold, textAlign: "center", marginTop: -8 },
	capsule: { flexDirection: "row", borderWidth: 1.5, borderRadius: 999, overflow: "hidden", minWidth: 84 },
	half: { flex: 1, minHeight: 30, minWidth: 40, alignItems: "center", justifyContent: "center" },
	split: { width: 1.5, alignSelf: "stretch" },
	bonus: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
	keyRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 12 },
	keyCapsule: { flexDirection: "row", borderWidth: 1.5, borderRadius: 999, overflow: "hidden" },
	keyText: { fontFamily: FONTS.bodyBold, fontSize: 13, paddingHorizontal: 10, paddingVertical: 3 },
	keyHint: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
});
