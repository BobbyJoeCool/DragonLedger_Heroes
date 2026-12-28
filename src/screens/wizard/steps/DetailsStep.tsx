/**
 * The Character Builder's Details step (docs/UI_DESIGN.md, "Builder, Level up
 * and Import"): every choice up to the starting level (class skills, Ability
 * Score Improvements or feats, Fighting Style, Weapon Mastery, cantrips,
 * spells, spellbook, and what a subclass or added class brings), hit points (fixed or rolled), then name, alignment and appearance.
 */

import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../../theme/tokens";
import { Button, Chip, SegmentedControl } from "../../../components/ui";
import { Touchable } from "../../../components/gestures";
import { rollDie } from "../../../engine/dice";
import { abilityModifier } from "../../../engine/abilities";
import { hpRollKey, hpTotal, startingHp, withBonuses } from "../../../engine/builder";
import { activeChoices, draftChoices, draftChooser, draftFeatBlocks, draftFeatureHp, draftScores, pickedElsewhere, pickedSkills, skillChoice, spellbookPicks, unavailableIds } from "../../../data/builder";
import { choiceTitle, toolsOnOffer } from "../../../data/choiceOptions";
import { ChoiceEditor } from "../ChoiceEditor";
import { choiceDone, finalScores, scoresWithBackground, type ChoiceValue } from "../WizardState";
import { Hint, StepTitle, type StepProps } from "../builderUi";
import type { AbilityScores } from "../../../types/character";

/** Alignments offered as chips. */
export const ALIGNMENTS = ["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"];

/**
 * A collapsible section with a title and a ✓ or ⚠ mark.
 *
 * @param props.title - The heading.
 * @param props.done - Whether it's complete.
 * @param props.open - Whether it's expanded.
 * @param props.onToggle - Expands or collapses it.
 * @param props.children - The body.
 * @param props.testID - Test id; the header is `<testID>-header`.
 * @returns The section.
 */
function Section({ title, done, open, onToggle, children, testID }: { title: string; done: boolean; open: boolean; onToggle: () => void; children: React.ReactNode; testID: string }) {
	const t = useTheme();
	return (
		<View style={[styles.section, { borderColor: done ? t.border : t.warning, backgroundColor: t.surface }]} testID={testID}>
			<Touchable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}, ${done ? "done" : "to choose"}`} style={styles.sectionHead} testID={`${testID}-header`}>
				<Text style={[styles.mark, { color: done ? t.success : t.warning }]}>{done ? "✓" : "⚠"}</Text>
				<Text style={[styles.sectionTitle, { color: t.ink, fontFamily: t.fontDisplay }]}>{title}</Text>
				<Text style={[styles.chevron, { color: t.muted }]}>{open ? "▾" : "▸"}</Text>
			</Touchable>
			{open ? <View style={styles.sectionBody}>{children}</View> : null}
		</View>
	);
}

/**
 * The builder's Details step.
 *
 * Side effects: picking calls `update`; rolling hit points rolls dice.
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function DetailsStep({ state: draft, update, content }: StepProps) {
	const t = useTheme();
	// Only picks that still count are shown: a score lowered since, or a spell taken out of the
	// spellbook, can rule one out. The draft keeps it, so undoing the change brings the pick back.
	const state = useMemo(() => ({ ...draft, choices: activeChoices(draft, content) }), [draft, content]);
	const slots = useMemo(() => draftChoices(state, content), [state, content]);
	const skills = useMemo(() => skillChoice(state, content), [state, content]);
	const picked = useMemo(() => pickedSkills(state, content), [state, content]);
	const chooser = useMemo(() => draftChooser(state, content), [state, content]);
	const [openKey, setOpenKey] = useState<string | null>(null);

	/**
	 * Scores before a slot: background bonus plus earlier ASIs.
	 *
	 * @param index - The slot's index.
	 * @returns The scores.
	 */
	const scoresBefore = (index: number): AbilityScores => {
		const earlier = slots
			.slice(0, index)
			.map((s) => state.choices[s.key]?.scores)
			.filter((s): s is NonNullable<ChoiceValue["scores"]> => !!s);
		return withBonuses(scoresWithBackground(state), ...earlier);
	};

	const firstOpen = openKey ?? (skills && picked.length < skills.slot.count ? "skills" : slots.find((s, i) => !choiceDone(s, state.choices[s.key], scoresBefore(i)))?.key ?? null);
	/**
	 * Toggles a section.
	 *
	 * @param key - The section's key.
	 */
	const toggle = (key: string) => setOpenKey(firstOpen === key ? "" : key);

	const classes = state.classes.map((bc) => ({ bc, cls: content.classes.find((c) => c.id === bc.classId) }));
	const hpClasses = classes.filter((x) => x.cls).map(({ bc, cls }) => ({ classId: cls!.id, hitDie: cls!.hitDie, level: bc.level }));
	const conMod = abilityModifier(draftScores(state, content).CON);
	const levels = startingHp(hpClasses, state.hpRolls);
	const totalLevel = levels.length;
	const featuresHp = draftFeatureHp(state, content);

	/**
	 * A class's hit die size.
	 *
	 * @param classId - The class.
	 * @returns The die size.
	 */
	const dieFor = (classId: string) => hpClasses.find((c) => c.classId === classId)?.hitDie ?? 8;
	/** Rolls each level's hit die after level 1. */
	const rollHp = () => update({ hpRolls: Object.fromEntries(levels.slice(1).map((l) => [hpRollKey(l.classId, l.classLevel), rollDie(dieFor(l.classId))])) });
	const rolledLevels = levels.filter((l) => l.method === "rolled");
	// Levels added after rolling have no roll yet.
	const unrolled = levels.length - 1 - rolledLevels.length;

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-details" keyboardShouldPersistTaps="handled">
			<StepTitle title="Details" />

			{skills ? (
				<Section
					title={`Class skills · choose ${skills.slot.count}`}
					done={picked.length >= skills.slot.count}
					open={firstOpen === "skills"}
					onToggle={() => toggle("skills")}
					testID="builder-skills"
				>
					<ChoiceEditor
						slot={skills.slot}
						value={{ ids: picked }}
						onChange={(v) => update({ skills: v.ids ?? [] })}
						content={content}
						scores={finalScores(state)}
						skills={skills.options}
					/>
				</Section>
			) : null}

			{slots.map((slot, i) => {
				const cls = content.classes.find((c) => c.id === slot.classId);
				const value = state.choices[slot.key];
				const taken = [...unavailableIds(chooser, slot, content), ...pickedElsewhere(state, slot, content, slots)];
				const before = scoresBefore(i);
				const onOffer = toolsOnOffer(slot, content, taken, value);
				return (
					<Section
						key={slot.key}
						// The first class's tools belong with its skills above; the list names their kind.
						title={
							slot.kind === "tools" && slot.classId === state.classes[0]?.classId
								? `Class tools · choose ${Math.min(slot.count, onOffer)}`
								: `${cls?.name ?? ""} ${slot.level} · ${choiceTitle(slot)}${slot.count > 1 ? ` (${slot.count})` : ""}`
						}
						done={choiceDone(slot, value, before, onOffer)}
						open={firstOpen === slot.key}
						onToggle={() => toggle(slot.key)}
						testID={`builder-choice-${slot.key.replace(/[^a-zA-Z0-9-]+/g, "-")}`}
					>
						<ChoiceEditor
							slot={slot}
							value={value}
							onChange={(v) => update({ choices: { ...draft.choices, [slot.key]: v } })}
							content={content}
							scores={before}
							casterType={cls?.casterType}
							classLevel={slot.level}
							taken={taken}
							featBlocks={draftFeatBlocks(state, slot, before, content)}
							book={spellbookPicks(slot.classId, slots, state.choices)}
							spellLists={state.spellLists}
							onSpellList={(listId) => update({ spellLists: { ...state.spellLists, [slot.classId]: listId } })}
						/>
					</Section>
				);
			})}

			{totalLevel > 1 ? (
				<Section title={`Hit points · ${hpTotal(levels, conMod) + featuresHp}`} done open={firstOpen === "hp"} onToggle={() => toggle("hp")} testID="builder-hp">
					<SegmentedControl
						grow
						options={[
							{ value: "fixed", label: "Fixed value" },
							{ value: "rolled", label: "Rolled" },
						]}
						value={state.hpRolls ? "rolled" : "fixed"}
						onChange={(v) => (v === "fixed" ? update({ hpRolls: null }) : rollHp())}
						testID="builder-hp-method"
					/>
					<Hint testID="builder-hp-text">
						Level 1 takes the die's maximum.{" "}
						{state.hpRolls
							? `Rolled: ${rolledLevels.map((l) => l.rollValue).join(", ") || "none"}.${unrolled > 0 ? " Levels added since take the fixed value until you roll again." : ""}`
							: "Later levels take half the die plus 1."} Each level adds Constitution ({conMod >= 0 ? `+${conMod}` : conMod}).{featuresHp ? ` Features add ${featuresHp}.` : ""}
					</Hint>
					{state.hpRolls ? <Button label="Roll again" variant="secondary" size="sm" onPress={rollHp} testID="builder-hp-reroll" /> : null}
				</Section>
			) : null}

			<Text style={[styles.label, { color: t.muted }]}>ALIGNMENT</Text>
			<View style={styles.chips}>
				{ALIGNMENTS.map((a) => (
					<Chip
						key={a}
						label={a}
						size="md"
						variant={state.details.alignment === a ? "filled" : "outline"}
						onPress={() => update({ details: { ...state.details, alignment: state.details.alignment === a ? undefined : a } })}
						testID={`builder-alignment-${a.replace(/\s+/g, "-").toLowerCase()}`}
					/>
				))}
			</View>
			<Text style={[styles.label, { color: t.muted }]}>APPEARANCE</Text>
			<TextInput
				value={state.details.appearance ?? ""}
				onChangeText={(text) => update({ details: { ...state.details, appearance: text } })}
				placeholder="Optional"
				placeholderTextColor={t.muted}
				multiline
				style={[styles.input, styles.multi, { borderColor: t.border, color: t.ink, backgroundColor: t.surface }]}
				accessibilityLabel="Appearance"
				testID="builder-appearance"
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2, gap: spacing.sm },
	section: { borderWidth: 1, borderRadius: radii.sm },
	sectionHead: { flexDirection: "row", alignItems: "center", gap: 10, padding: spacing.md },
	mark: { fontFamily: FONTS.bodyBold, fontSize: 17, width: 18, textAlign: "center" },
	sectionTitle: { flex: 1, fontSize: 17 },
	chevron: { fontSize: 16 },
	sectionBody: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: 8 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 13, letterSpacing: 1, marginTop: spacing.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 16 },
	multi: { minHeight: 80, textAlignVertical: "top" },
});
