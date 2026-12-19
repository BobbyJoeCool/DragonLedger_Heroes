/**
 * The Stats pane's skill popups (docs/UI_DESIGN.md, "Stats pane"; board
 * "Popups skills"):
 *
 * - Skill info (tap the name): what the skill is used for.
 * - Skill settings (long press the name): proficiency, ability, and — when
 *   the ability changes — Add a copy or Move it. Copies and custom skills can
 *   be deleted here.
 * - New custom skill: name, ability, proficiency and description.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { RadioCard, SegmentedControl, type PopupController, type SegmentOption } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { ABILITY_KEYS, type ProficiencyChoice, type SkillEntry } from "../../types/character";
import type { AbilityKey } from "../../types/mechanicalEffects";
import { ABILITY_NAMES } from "../../engine/sheetStats";
import {
	addCustomSkill,
	applySkillSettings,
	removeSkillEntry,
	type NewCustomSkill,
	type SkillRow,
	type SkillSettingsChange,
} from "../../engine/skills";
import { PopupText } from "../rolls/RollViews";
import { newId } from "../../utils/uuid";

/** Proficiency segments, None to Expertise. */
const PROFICIENCY_OPTIONS: SegmentOption<ProficiencyChoice>[] = [
	{ value: "none", label: "None" },
	{ value: "half", label: "Half" },
	{ value: "full", label: "Proficient" },
	{ value: "expertise", label: "Expertise" },
];

/** Ability segments, STR to CHA. */
const ABILITY_OPTIONS: SegmentOption<AbilityKey>[] = ABILITY_KEYS.map((a) => ({ value: a, label: a }));

/**
 * Opens the skill info popup: what the row is used for.
 *
 * @param popup - The popup controller.
 * @param row - The row tapped.
 * @param text - The rules text (content row for skills and tools, the player's own for custom skills), or null.
 * @returns Nothing.
 */
export function openSkillInfo(popup: PopupController, row: SkillRow, text: string | null): void {
	popup.open({
		title: row.name,
		subtitle: row.kind === "custom" ? `Custom skill · ${ABILITY_NAMES[row.ability]}` : `Usually ${ABILITY_NAMES[row.defaultAbility]}`,
		testID: "skill-info",
		children: <PopupText>{text?.trim() || "No description yet."}</PopupText>,
		actions: [{ label: "Close", variant: "secondary" }],
	});
}

/**
 * Opens the skill settings popup for a row.
 *
 * Side effect: Save (or Delete) calls `save` with the new entries.
 *
 * @param popup - The popup controller.
 * @param row - The row to change.
 * @param entries - The character's current skill entries.
 * @param save - Saves new entries.
 * @returns Nothing.
 */
export function openSkillSettings(
	popup: PopupController,
	row: SkillRow,
	entries: readonly SkillEntry[],
	save: (next: SkillEntry[]) => void,
): void {
	let change: SkillSettingsChange = { proficiency: row.proficiency, ability: row.ability, mode: "copy" };
	const canDelete = row.isCopy || row.kind === "custom";
	popup.open({
		title: row.name,
		subtitle: row.kind === "custom" ? "Custom skill settings" : row.kind === "tool" ? "Tool settings" : "Skill settings",
		testID: "skill-settings",
		children: <SkillSettingsPanel row={row} onChange={(c) => (change = c)} />,
		actions: [
			...(canDelete
				? [{ label: "Delete", variant: "secondary" as const, onPress: () => save(removeSkillEntry(entries, row.id)) }]
				: []),
			{ label: "Cancel", variant: "secondary" as const },
			{ label: "Save", onPress: () => save(applySkillSettings(entries, row, change)) },
		],
	});
}

/**
 * The skill settings popup's body.
 *
 * @param props.row - The row being changed.
 * @param props.onChange - Called with every change.
 * @returns The panel.
 */
export function SkillSettingsPanel({ row, onChange }: { row: SkillRow; onChange: (c: SkillSettingsChange) => void }) {
	const t = useTheme();
	const [change, setChange] = useState<SkillSettingsChange>({ proficiency: row.proficiency, ability: row.ability, mode: "copy" });
	const update = (next: Partial<SkillSettingsChange>) => {
		const merged = { ...change, ...next };
		setChange(merged);
		onChange(merged);
	};
	const asksMode = row.kind !== "custom" && change.ability !== row.ability;
	const from = `(${row.ability}) ${row.name}`;
	const to = `(${change.ability}) ${row.name}`;
	return (
		<View style={styles.panel}>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Proficiency</Text>
			<SegmentedControl options={PROFICIENCY_OPTIONS} value={change.proficiency} onChange={(p) => update({ proficiency: p })} grow testID="skill-proficiency" />
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Ability</Text>
			<SegmentedControl options={ABILITY_OPTIONS} value={change.ability} onChange={(a) => update({ ability: a })} grow testID="skill-ability" />
			{asksMode ? (
				<View testID="skill-mode">
					<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>
						{ABILITY_NAMES[row.ability]} → {ABILITY_NAMES[change.ability]}
					</Text>
					<RadioCard
						label="Add a copy"
						description={`Keep ${from} and add ${to}`}
						selected={change.mode === "copy"}
						onPress={() => update({ mode: "copy" })}
						testID="skill-mode-copy"
					/>
					<RadioCard
						label="Move it"
						description={`Replace ${from} with (${change.ability})`}
						selected={change.mode === "move"}
						onPress={() => update({ mode: "move" })}
						testID="skill-mode-move"
					/>
				</View>
			) : null}
		</View>
	);
}

/**
 * Opens the New custom skill popup.
 *
 * Side effect: Add skill calls `save` with the new entries (nothing is added when the name is blank).
 *
 * @param popup - The popup controller.
 * @param entries - The character's current skill entries.
 * @param save - Saves new entries.
 * @returns Nothing.
 */
export function openNewCustomSkill(popup: PopupController, entries: readonly SkillEntry[], save: (next: SkillEntry[]) => void): void {
	let skill: NewCustomSkill = { name: "", ability: "STR", proficiency: "none", description: "" };
	popup.open({
		title: "New custom skill",
		subtitle: "Custom skills",
		testID: "custom-skill",
		children: <CustomSkillPanel onChange={(s) => (skill = s)} />,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Add skill",
				onPress: () => {
					if (skill.name.trim()) save(addCustomSkill(entries, skill, `custom-${newId()}`));
				},
			},
		],
	});
}

/**
 * The New custom skill popup's body.
 *
 * @param props.onChange - Called with every change.
 * @returns The panel.
 */
export function CustomSkillPanel({ onChange }: { onChange: (s: NewCustomSkill) => void }) {
	const t = useTheme();
	const [skill, setSkill] = useState<NewCustomSkill>({ name: "", ability: "STR", proficiency: "none", description: "" });
	const update = (next: Partial<NewCustomSkill>) => {
		const merged = { ...skill, ...next };
		setSkill(merged);
		onChange(merged);
	};
	const input = [styles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }];
	return (
		<View style={styles.panel}>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Name</Text>
			<TextInput
				value={skill.name}
				onChangeText={(name) => update({ name })}
				placeholder="Carousing"
				placeholderTextColor={t.muted}
				style={input}
				accessibilityLabel="Skill name"
				testID="custom-skill-name"
			/>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Ability</Text>
			<SegmentedControl options={ABILITY_OPTIONS} value={skill.ability} onChange={(ability) => update({ ability })} grow testID="custom-skill-ability" />
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Proficiency</Text>
			<SegmentedControl
				options={PROFICIENCY_OPTIONS}
				value={skill.proficiency}
				onChange={(proficiency) => update({ proficiency })}
				grow
				testID="custom-skill-proficiency"
			/>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Description (shown on tap)</Text>
			<TextInput
				value={skill.description}
				onChangeText={(description) => update({ description })}
				placeholder="What it is used for…"
				placeholderTextColor={t.muted}
				multiline
				style={[input, styles.multiline]}
				accessibilityLabel="Description"
				testID="custom-skill-description"
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	panel: { gap: 8 },
	label: { fontSize: 14, marginTop: 4 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	multiline: { minHeight: 80, textAlignVertical: "top" },
});
