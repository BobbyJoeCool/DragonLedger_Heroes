/**
 * The Character Builder's Review step (docs/UI_DESIGN.md, "Builder, Level up
 * and Import"): a live Home card preview with card color swatches, name and
 * tagline, and summary rows with Edit links; anything missing is flagged ⚠.
 */

import React from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../../theme/tokens";
import { Touchable } from "../../../components/gestures";
import { CharacterCard } from "../../../components/home/CharacterCard";
import { classIconKey } from "../../../components/sheet/SheetHeader";
import { CARD_SWATCHES, DEFAULT_CARD_COLOR, cardText, normalizeHex, type CardText } from "../../../engine/home";
import { abilityModifier } from "../../../engine/abilities";
import { ABILITIES, SUBCLASS_LEVEL, backgroundAbilities, hpTotal, multiclassBlock, primaryAbilities, startingHp, withBonuses } from "../../../engine/builder";
import { activeChoices, choiceSummary, draftChoices, draftChooser, draftOpenChoices, draftEquipment, draftFeatureHp, draftScores, pickedElsewhere, pickedSkills, skillChoice, traitsOf, unavailableIds, type BuilderContent } from "../../../data/builder";
import { pickedItem, planPicks, toolLabel, type EquipmentPlan } from "../../../engine/startingEquipment";
import { backgroundFeatures, originFeat } from "./BackgroundStep";
import { choiceTitle, toolsOnOffer } from "../../../data/choiceOptions";
import { abilitiesDone, choiceDone, countOf, scoresWithBackground, type ReviewRow, type WizardState } from "../WizardState";
import { useWide, type StepProps } from "../builderUi";

/**
 * What the Home card will say for a draft, by Home's own rules (the badge is
 * the highest-level class, not always the first).
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The card text.
 */
export function draftCardText(state: WizardState, content: BuilderContent): CardText {
	/**
	 * Names by id.
	 *
	 * @param rows - Content rows.
	 * @returns The names.
	 */
	const names = (rows: { id: string; name: string }[]) => Object.fromEntries(rows.map((row) => [row.id, row.name]));
	return cardText(
		{
			raceId: state.raceId,
			subraceId: null,
			classes: state.classes.map((c, order) => ({ ...c, id: c.classId, characterId: "", order })),
			details: { tagline: state.details.tagline },
		},
		{ classes: names(content.classes), subclasses: names(content.subclasses), races: names(content.races) },
	);
}

/**
 * Which starting equipment options are picked, for Review ("Class package A", "Class options B, A").
 *
 * @param from - "Class" or "Background".
 * @param plan - What it gives, with the options picked.
 * @returns The text; empty when there's no starting equipment.
 */
function packageText(from: string, plan: EquipmentPlan): string {
	if (!plan.groups.length) return "";
	// A choice with one option is simply given, so its letter says nothing.
	const letters = plan.keys.filter((_, g) => plan.groups[g].options.length > 1);
	if (!letters.length) return `${from} equipment`;
	return plan.groups.length === 1 ? `${from} package ${letters[0]}` : `${from} options ${letters.join(", ")}`;
}

/**
 * The Review step's summary rows, with what's still missing.
 *
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns The rows, in step order.
 */
export function reviewRows(draft: WizardState, content: BuilderContent): ReviewRow[] {
	// A pick something later ruled out (a feat whose 13 is gone) won't be saved, so it counts as missing.
	const state: WizardState = { ...draft, choices: activeChoices(draft, content) };
	const rows: ReviewRow[] = [];
	const classes = state.classes.map((bc) => ({ bc, cls: content.classes.find((c) => c.id === bc.classId) })).filter((x) => x.cls);
	const scores = draftScores(state, content);
	const classText = classes
		.map(({ bc, cls }) => {
			const sub = bc.subclassId ? content.subclasses.find((s) => s.id === bc.subclassId)?.name : null;
			return `${cls!.name} ${bc.level}${sub ? ` · ${sub}` : ""}`;
		})
		.join(", ");
	const noSub = classes.find(({ bc }) => bc.level >= SUBCLASS_LEVEL && !bc.subclassId);
	const multi = classes.length > 1 ? multiclassBlock(classes.map(({ cls }) => ({ name: cls!.name, primary: primaryAbilities(cls!.name, traitsOf(cls!, content.features)) })), scores) : null;
	rows.push({ label: "Class", value: classText || "None", step: 0, missing: !classes.length ? "Pick a class" : noSub ? `Pick a ${noSub.cls!.name} subclass` : multi });

	const bg = content.backgrounds.find((b) => b.id === state.backgroundId);
	const feat = bg ? originFeat(bg, content) : null;
	rows.push({ label: "Background", value: bg ? `${bg.name}${feat ? ` · ${feat} (origin feat)` : ""}` : "None", step: 1, missing: bg ? null : "Pick a background" });

	const species = content.races.find((r) => r.id === state.raceId);
	rows.push({ label: "Species", value: species?.name ?? "None", step: 2, missing: species ? null : "Pick a species" });

	const allowed = bg ? backgroundAbilities(backgroundFeatures(bg, content)) : [];
	rows.push({
		label: "Abilities",
		value: ABILITIES.map((a) => `${a[0]}${a.slice(1).toLowerCase()} ${scores[a]}`).join(" · "),
		step: 3,
		missing: abilitiesDone(state, allowed) ? null : "Finish the scores and background bonus",
	});

	const hp = startingHp(
		classes.map(({ bc, cls }) => ({ classId: cls!.id, hitDie: cls!.hitDie, level: bc.level })),
		state.hpRolls,
	);
	if (hp.length) rows.push({ label: "Hit points", value: `${hpTotal(hp, abilityModifier(scores.CON)) + draftFeatureHp(state, content)} (${state.hpRolls ? "rolled" : hp.length > 1 ? "fixed average" : "maximum at level 1"})`, step: 5, missing: null });

	const skills = skillChoice(state, content);
	if (skills) {
		const picked = pickedSkills(state, content);
		const left = skills.slot.count - picked.length;
		rows.push({ label: "Skills", value: picked.join(", ") || "None yet", step: 5, missing: left > 0 ? `Choose ${countOf(left, "more", "more")}` : null });
	}

	const names: Record<string, string> = {};
	for (const f of content.feats) names[f.id] = f.name;
	for (const i of content.items) names[i.id] = i.name;
	for (const s of content.spells) names[s.id] = s.name;
	const slots = draftChoices(state, content);
	const chooser = draftChooser(state, content);
	let before = scoresWithBackground(state);
	let spellsPicked = 0;
	let spellsNeeded = 0;
	for (const slot of slots) {
		const value = state.choices[slot.key];
		const onOffer = toolsOnOffer(slot, content, [...unavailableIds(chooser, slot, content), ...pickedElsewhere(state, slot, content, slots)], value);
		const done = choiceDone(slot, value, before, onOffer);
		if (value?.scores) before = withBonuses(before, value.scores);
		// Learned spells are counted together; which are prepared gets its own row.
		if (slot.kind === "cantrips" || slot.kind === "spells" || slot.kind === "spellbook" || slot.kind === "bonusSpells") {
			spellsNeeded += slot.count;
			spellsPicked += Math.min(slot.count, value?.ids?.length ?? 0);
			continue;
		}
		const cls = content.classes.find((c) => c.id === slot.classId);
		rows.push({
			label: `${cls?.name ?? ""} ${slot.level} · ${choiceTitle(slot)}`,
			value: value && done ? (slot.kind === "tools" ? (value.ids ?? []).map((id) => toolLabel(names[id] ?? id)).join(", ") : choiceSummary(value, names)) : onOffer <= 0 ? "Nothing left to pick" : "Not chosen",
			step: 5,
			missing: done ? null : "Choose",
		});
	}

	const plans = draftEquipment(state, content);
	const picks = [...new Map([...planPicks(plans.cls), ...planPicks(plans.background)].map((p) => [p.key, p])).values()];
	const items = picks.map((p) => pickedItem(p, state.equipmentPicks)?.name).filter(Boolean);
	const notPicked = picks.filter((p) => !pickedItem(p, state.equipmentPicks)).map((p) => p.label);
	const equipment = [packageText("Class", plans.cls), packageText("Background", plans.background), ...items].filter(Boolean).join(" · ");
	rows.push({ label: "Equipment", value: equipment || "None", step: 4, missing: notPicked.length ? `Choose ${notPicked.join(", ")}` : null });

	if (spellsNeeded) {
		rows.push({ label: "Spells", value: `${spellsPicked} of ${spellsNeeded} picked`, step: 5, missing: spellsPicked < spellsNeeded ? `Pick ${countOf(spellsNeeded - spellsPicked, "more", "more")}` : null });
	}
	return rows;
}

/**
 * The builder's Review step.
 *
 * Side effects: editing calls `update`; an Edit link calls `onEdit`.
 *
 * @param props - See {@link StepProps}.
 * @param props.onEdit - Opens a step.
 * @returns The step.
 */
export function ReviewStep({ state, update, content, onEdit }: StepProps & { onEdit: (step: number) => void }) {
	const t = useTheme();
	const wide = useWide();
	const rows = reviewRows(state, content);
	const later = draftOpenChoices({ ...state, choices: activeChoices(state, content) }, content).length > 0;
	const color = normalizeHex(state.details.cardColor ?? "") ?? DEFAULT_CARD_COLOR;
	const text = draftCardText(state, content);

	const card = (
		<View style={styles.cardSide}>
			<CharacterCard id="builder-preview" name={state.name.trim() || "New character"} text={text} classKey={classIconKey(text.primaryClassId)} color={color} marble width={wide ? 220 : 180} />
			<Text style={[styles.label, { color: t.muted }]}>CARD COLOR</Text>
			<View style={styles.swatches}>
				{CARD_SWATCHES.map((s) => {
					const hex = normalizeHex(s.hex) ?? s.hex;
					const selected = hex === color;
					return (
						<Touchable
							key={s.key}
							onPress={() => update({ details: { ...state.details, cardColor: hex } })}
							accessibilityRole="radio"
							accessibilityState={{ checked: selected, selected }}
							accessibilityLabel={s.label}
							style={[styles.swatch, { backgroundColor: s.hex, borderColor: selected ? t.ink : t.border, borderWidth: selected ? 3 : 1 }]}
							testID={`builder-color-${s.key}`}
						>
							{selected ? <Text style={styles.check}>✓</Text> : null}
						</Touchable>
					);
				})}
			</View>
		</View>
	);

	const summary = (
		<View style={styles.summary}>
			<View style={styles.fields}>
				<View style={styles.field}>
					<Text style={[styles.label, { color: t.muted }]}>NAME</Text>
					<TextInput
						value={state.name}
						onChangeText={(name) => update({ name })}
						placeholder="Character name"
						placeholderTextColor={t.muted}
						style={[styles.input, { borderColor: state.name.trim() ? t.border : t.warning, color: t.ink, backgroundColor: t.surface }]}
						accessibilityLabel="Character name"
						testID="builder-name"
					/>
				</View>
				<View style={styles.field}>
					<Text style={[styles.label, { color: t.muted }]}>TAGLINE</Text>
					<TextInput
						value={state.details.tagline ?? ""}
						onChangeText={(tagline) => update({ details: { ...state.details, tagline } })}
						placeholder="Optional"
						placeholderTextColor={t.muted}
						style={[styles.input, { borderColor: t.border, color: t.ink, backgroundColor: t.surface }]}
						accessibilityLabel="Tagline"
						testID="builder-tagline"
					/>
				</View>
			</View>
			{rows.map((r) => (
				<View key={r.label} style={[styles.row, { borderBottomColor: t.border }]} testID={`builder-review-${r.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
					<View style={styles.grow}>
						<Text style={[styles.rowLabel, { color: t.ink }]}>{r.label}</Text>
						<Text style={[styles.rowValue, { color: t.muted }]}>{r.value}</Text>
					</View>
					{r.missing ? <Text style={[styles.missing, { color: t.danger }]}>⚠ {r.missing}</Text> : null}
					<Touchable onPress={() => onEdit(r.step)} accessibilityLabel={`Edit ${r.label}`} hitSlop={8} testID={`builder-edit-${r.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
						<Text style={[styles.edit, { color: t.accent }]}>Edit</Text>
					</Touchable>
				</View>
			))}
			{later ? (
				<Text style={[styles.rowValue, { color: t.muted }]} testID="builder-review-later">
					Class choices marked ⚠ can also be made later, from the top of the Character pane.
				</Text>
			) : null}
		</View>
	);

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-review" keyboardShouldPersistTaps="handled">
			{wide ? (
				<View style={styles.split}>
					{card}
					{summary}
				</View>
			) : (
				<>
					{card}
					{summary}
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
	split: { flexDirection: "row", gap: spacing.xl, alignItems: "flex-start" },
	cardSide: { alignItems: "center", gap: spacing.sm, marginBottom: spacing.lg },
	swatches: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", maxWidth: 220 },
	swatch: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
	check: { color: "#fff", fontFamily: FONTS.bodyBold, fontSize: 15 },
	summary: { flex: 1, gap: 2 },
	fields: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginBottom: spacing.sm },
	field: { flex: 1, minWidth: 180, gap: 4 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 13, letterSpacing: 1 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	grow: { flex: 1 },
	rowLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	rowValue: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	missing: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	edit: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
});
