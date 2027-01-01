/**
 * One skill, tool or custom skill row on the Stats pane (docs/UI_DESIGN.md,
 * "Skill row anatomy"): the bonus in a d20 outline, the name on a parchment
 * banner with a scroll curl, the ability badge and the proficiency pip.
 *
 * Bonus — tap: fast roll; long press: breakdown and the three ways to roll.
 * Name — tap: what it's used for; long press: skill settings.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { signed } from "../../engine/rolls";
import { ABILITY_NAMES } from "../../engine/sheetStats";
import { numberKeys } from "../../engine/byHand";
import { handWords } from "../character/numberByHand";
import type { SkillRow } from "../../engine/skills";
import type { D20Request } from "../rolls/useRoller";
import { AbilityBadge, D20Outline, PROFICIENCY_WORDS, ProficiencyPip } from "./StatsGlyphs";

/**
 * The roll request for a row's check.
 *
 * @param row - The row.
 * @returns The request.
 */
export function skillRequest(row: SkillRow): D20Request {
	const kindLabel = row.kind === "tool" ? "Tool check" : "Skill check";
	return {
		title: row.name,
		kindLabel: `${kindLabel} · ${ABILITY_NAMES[row.ability]}`,
		bonusLabel: row.kind === "tool" ? "Tool bonus" : "Skill bonus",
		kind: "check",
		ability: row.ability,
		parts: row.breakdown.parts,
		number: { key: numberKeys.skill(row.id), name: row.name, value: row.breakdown.total, worked: row.breakdown.worked, signed: true },
		...(row.kind === "skill" && row.baseKey ? { skillKey: row.baseKey } : {}),
		rollType: "skillCheck",
		testID: `skill-${row.id}`,
	};
}

/**
 * Draws one row.
 *
 * @param props.row - The row.
 * @param props.onRoll - Fast roll (tap the bonus).
 * @param props.onRollOptions - Breakdown and roll options (long press the bonus).
 * @param props.onInfo - What it's used for (tap the name).
 * @param props.onSettings - Skill settings (long press the name).
 * @returns The row.
 */
export function SkillRowView({
	row,
	onRoll,
	onRollOptions,
	onInfo,
	onSettings,
}: {
	row: SkillRow;
	onRoll: () => void;
	onRollOptions: () => void;
	onInfo: () => void;
	onSettings: () => void;
}) {
	const t = useTheme();
	const bonus = signed(row.breakdown.total);
	return (
		<View style={styles.row} testID={`skill-row-${row.id}`}>
			<Touchable
				testID={`skill-${row.id}-bonus`}
				accessibilityLabel={`${row.name} (${row.ability}) ${bonus}${handWords(row.breakdown.worked)}, roll`}
				longPressLabel="Show the breakdown and ways to roll"
				onPress={onRoll}
				onLongPress={onRollOptions}
				style={styles.d20}
			>
				<D20Outline label={row.breakdown.worked === undefined ? bonus : `${bonus}✎`} />
			</Touchable>
			<Touchable
				testID={`skill-${row.id}-name`}
				accessibilityLabel={`${row.name}, ${ABILITY_NAMES[row.ability]}${row.abilityChanged ? " (changed)" : ""}, ${PROFICIENCY_WORDS[row.proficiency]}`}
				accessibilityHint="Shows what it's used for"
				longPressLabel="Skill settings"
				onPress={onInfo}
				onLongPress={onSettings}
				style={[styles.banner, { backgroundColor: t.card, borderColor: t.border }]}
			>
				<Text style={[styles.name, { color: t.ink }]} numberOfLines={1}>
					{row.name}
				</Text>
				<AbilityBadge ability={row.ability} filled={row.abilityChanged} />
				<View style={styles.pip}>
					<ProficiencyPip level={row.proficiency} />
				</View>
				<View style={[styles.curl, { borderColor: t.border, backgroundColor: t.surface }]} />
			</Touchable>
		</View>
	);
}

/**
 * The key under the lists: what each pip and a filled badge mean.
 *
 * @returns The legend.
 */
export function PipLegend() {
	const t = useTheme();
	/**
	 * One pip with its meaning.
	 *
	 * @param node - The pip.
	 * @param label - What it means.
	 * @returns The pair.
	 */
	const item = (node: React.ReactNode, label: string) => (
		<View style={styles.legendItem}>
			{node}
			<Text style={[styles.legendText, { color: t.muted }]}>{label}</Text>
		</View>
	);
	return (
		<View style={styles.legend} testID="pip-legend">
			{item(<ProficiencyPip level="half" size={14} />, "half")}
			{item(<ProficiencyPip level="full" size={14} />, "proficient")}
			{item(<ProficiencyPip level="expertise" size={14} />, "expertise")}
			{item(<AbilityBadge ability="STR" filled />, "changed ability")}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", marginVertical: 3 },
	d20: { zIndex: 1, marginRight: -6 },
	banner: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		minHeight: 36,
		paddingLeft: 14,
		paddingRight: 14,
		borderWidth: 1,
		borderRadius: radii.sm,
	},
	name: { flex: 1, fontFamily: FONTS.body, fontSize: 17 },
	pip: { width: 20, alignItems: "center" },
	curl: { position: "absolute", right: -3, top: 3, bottom: 3, width: 8, borderWidth: 1, borderRadius: 4 },
	legend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, marginTop: 12 },
	legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
	legendText: { fontFamily: FONTS.body, fontSize: 14 },
});
