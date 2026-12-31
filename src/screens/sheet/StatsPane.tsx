/**
 * The Stats pane (docs/UI_DESIGN.md, "Stats pane"): proficiency bonus, the
 * six abilities with their checks and saves, every skill, the tools in the
 * inventory, and custom skills.
 */

import React from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { DoubleFrame, SegmentedControl, TaperedDivider, usePopup, type SegmentOption } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useCharacterContent, useSheetEffects } from "../../components/character/useCharacterContent";
import { useRoller } from "../../components/rolls/useRoller";
import { BreakdownTable, PopupText } from "../../components/rolls/RollViews";
import { AbilityGrid } from "../../components/stats/AbilityGrid";
import { PipLegend, SkillRowView, skillRequest } from "../../components/stats/SkillRowView";
import { openNewCustomSkill, openSkillInfo, openSkillSettings } from "../../components/stats/skillPopups";
import {
	contentSkillId,
	customRows,
	isTool,
	orderSkillRows,
	proficiencyBreakdown,
	skillRows,
	toolRows,
	type SkillContext,
	type SkillRow,
} from "../../engine/skills";
import { numberKeys, withoutLostSkills } from "../../engine/byHand";
import { ByHand, HandMark, handWords } from "../../components/character/numberByHand";
import { ABILITY_NAMES } from "../../engine/sheetStats";
import { signed } from "../../engine/rolls";
import type { SkillEntry, SkillOrder } from "../../types/character";
import type { ContentItem } from "../../types/content";

/** The Skills header switch. */
const ORDER_OPTIONS: SegmentOption<SkillOrder>[] = [
	{ value: "alphabetical", label: "A–Z" },
	{ value: "byAbility", label: "By ability" },
];

/**
 * A section title in the display font over a tapered rule, with an optional element on the right.
 *
 * @param props.title - Title text.
 * @param props.right - Element on the right (a switch or a note).
 * @returns The title.
 */
function SectionTitle({ title, right }: { title: string; right?: React.ReactNode }) {
	const t = useTheme();
	return (
		<View style={styles.section}>
			<View style={styles.sectionRow}>
				<Text accessibilityRole="header" style={[styles.sectionTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>
					{title}
				</Text>
				{right}
			</View>
			<TaperedDivider />
		</View>
	);
}

/**
 * Renders the Stats pane for the active character.
 *
 * Side effects: loads content rows; changing skill settings saves the
 * character's skill entries; the order switch saves an app setting; rolls
 * are written to Roll history.
 *
 * @returns The pane, or a spinner until the character and its content load.
 */
export function StatsPane() {
	const t = useTheme();
	const popup = usePopup();
	const roller = useRoller();
	const content = useCharacterContent();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const baseScores = useCharacterStore((s) => s.activeCharacter?.baseAbilityScores ?? null);
	const resolved = useSheetEffects(content.classes, content.background);
	const level = useCharacterStore((s) => s.characterLevel);
	const saveState = useCharacterStore((s) => s.saveState);
	const order = useSettingsStore((s) => s.settings?.skillOrder ?? "alphabetical");
	const setSkillOrderSetting = useSettingsStore((s) => s.setSkillOrder);
	const setSkillOrder = (o: SkillOrder) =>
		setSkillOrderSetting(o).catch((e: unknown) => console.warn("Saving the skill order failed:", e instanceof Error ? e.message : e));

	if (!state || !scores || !resolved || !content.loaded) {
		return (
			<View style={styles.center}>
				<ActivityIndicator color={t.accent} testID="stats-pane-loading" />
			</View>
		);
	}

	const ctx: SkillContext = { scores, level, resolved, entries: state.skillEntries };
	const tools = state.inventory.map((e) => content.items[e.itemContentId]).filter((i): i is ContentItem => !!i && isTool(i));
	const prof = proficiencyBreakdown(level, resolved.byHand);

	const saveEntries = (next: SkillEntry[]) => {
		const now = useCharacterStore.getState().activeState;
		if (now) void saveState({ ...now, skillEntries: next, numberOverrides: withoutLostSkills(now.numberOverrides, now.skillEntries, next) });
	};
	const describe = (row: SkillRow): string | null => {
		if (row.kind === "custom") return row.description;
		if (row.kind === "tool") return content.items[row.baseKey ?? ""]?.description ?? null;
		return content.skills[contentSkillId(row.baseKey ?? row.id)]?.description ?? null;
	};
	const renderRow = (row: SkillRow) => (
		<SkillRowView
			key={row.id}
			row={row}
			onRoll={() => roller.fastRoll(skillRequest(row))}
			onRollOptions={() => roller.rollOptions(skillRequest(row))}
			onInfo={() => openSkillInfo(popup, row, describe(row))}
			onSettings={() => openSkillSettings(popup, row, useCharacterStore.getState().activeState?.skillEntries ?? [], saveEntries)}
		/>
	);
	const groups = orderSkillRows(skillRows(ctx), order);
	const toolList = orderSkillRows(toolRows(ctx, tools), "alphabetical")[0].rows;
	const customList = orderSkillRows(customRows(ctx), "alphabetical")[0].rows;

	return (
		<ScrollView testID="stats-pane" contentContainerStyle={styles.content}>
			<Touchable
				testID="proficiency-bonus"
				accessibilityLabel={`Proficiency bonus ${signed(prof.total)}${handWords(prof.worked)}`}
				longPressLabel="Show how it's figured"
				onLongPress={() =>
					popup.open({
						title: "Proficiency Bonus",
						subtitle: signed(prof.total),
						testID: "proficiency-explain",
						children: (
							<View>
								<PopupText>
									Added to everything you're proficient in: attacks with your weapons, saves, skills and tools. It starts at
									+2 and goes up by 1 at character levels 5, 9, 13 and 17.
								</PopupText>
								<BreakdownTable parts={prof.parts} totalLabel="Proficiency bonus" testID="proficiency-breakdown" />
								<ByHand popup={popup} number={{ key: numberKeys.proficiencyBonus, name: "Proficiency bonus", value: prof.total, worked: prof.worked, signed: true }} />
							</View>
						),
					})
				}
			>
				<DoubleFrame>
					<View style={styles.profRow}>
						<Text style={[styles.profLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>Proficiency Bonus</Text>
						<Text style={[styles.profValue, { color: t.ink }]}>
							{signed(prof.total)}
							<HandMark worked={prof.worked} size={18} />
						</Text>
					</View>
				</DoubleFrame>
			</Touchable>

			<SectionTitle title="Abilities" />
			<AbilityGrid baseScores={baseScores} scores={scores} level={level} resolved={resolved} roller={roller} />

			<SectionTitle
				title="Skills"
				right={<SegmentedControl options={ORDER_OPTIONS} value={order} onChange={(o) => void setSkillOrder(o)} testID="skill-order" />}
			/>
			{groups.map((g) => (
				<View key={g.ability ?? "all"} testID={`skill-group-${g.ability ?? "all"}`}>
					{g.ability ? (
						<Text testID={`skill-group-${g.ability}-title`} style={[styles.group, { color: t.muted, fontFamily: t.fontDisplay }]}>
							{ABILITY_NAMES[g.ability]}
						</Text>
					) : null}
					{g.rows.map(renderRow)}
				</View>
			))}

			<SectionTitle title="Tools" right={<Text style={[styles.note, { color: t.muted }]}>from inventory</Text>} />
			{toolList.length ? (
				toolList.map(renderRow)
			) : (
				<Text testID="tools-none" style={[styles.none, { color: t.muted }]}>
					No tools in your inventory.
				</Text>
			)}

			<SectionTitle title="Custom Skills" />
			{customList.map(renderRow)}
			<Touchable
				testID="add-custom-skill"
				accessibilityLabel="Add custom skill"
				onPress={() => openNewCustomSkill(popup, useCharacterStore.getState().activeState?.skillEntries ?? [], saveEntries)}
				style={[styles.add, { borderColor: t.accent }]}
			>
				<Text style={[styles.addLabel, { color: t.accent }]}>+ Add custom skill</Text>
			</Touchable>

			<PipLegend />
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	// Room at the end so the last row can scroll clear of the floating dice button.
	content: { padding: 12, paddingBottom: 96 },
	profRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6 },
	profLabel: { fontSize: 20 },
	profValue: { fontFamily: FONTS.bodyBold, fontSize: 30 },
	section: { marginTop: 18, marginBottom: 6 },
	sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	sectionTitle: { fontSize: 22 },
	group: { fontSize: 14, marginTop: 8, marginBottom: 2 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	none: { fontFamily: FONTS.body, fontSize: 15, paddingVertical: 6 },
	add: { borderWidth: 1.5, borderStyle: "dashed", borderRadius: radii.sm, paddingVertical: 12, alignItems: "center", marginTop: 8 },
	addLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
});
