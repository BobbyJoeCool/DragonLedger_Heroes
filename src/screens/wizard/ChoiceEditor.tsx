/**
 * One level-based choice, edited the same way in the Character Builder's
 * Details step and in Level up: an Ability Score Improvement (+2 / +1 to
 * scores, or a feat), Epic Boon, Fighting Style, Weapon Mastery, new cantrips
 * or spells, class skills, or a subclass.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import { SegmentedControl } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { isMagicItem } from "../../engine/compendium";
import { onClassList } from "../../engine/spellbook";
import { firstSentence } from "../../engine/features";
import { ABILITIES, ABILITY_FULL, ASI_CAP, maxSpellLevel, type ChoiceSlot } from "../../engine/builder";
import { masteryOf, type BuilderContent } from "../../data/builder";
import { Hint, PickList, type PickOption } from "./builderUi";
import type { ChoiceValue } from "./WizardState";
import type { AbilityKey, AbilityScores } from "../../types/character";

/** A choice's heading ("Level 4 · Ability Score Improvement"). */
export const CHOICE_TITLES: Record<ChoiceSlot["kind"], string> = {
	subclass: "Subclass",
	asi: "Ability Score Improvement",
	epicBoon: "Epic Boon",
	fightingStyle: "Fighting Style",
	weaponMastery: "Weapon Mastery",
	cantrips: "Cantrips",
	spells: "Spells",
	skills: "Skills",
};

/**
 * The options a list choice picks from.
 *
 * @param slot - The choice.
 * @param content - The builder content.
 * @param extra - The class's caster type, the class level for spell levels, skill names, ids taken by other choices, and ids this choice already picked.
 * @returns The options.
 */
export function choiceOptions(
	slot: ChoiceSlot,
	content: BuilderContent,
	extra: { casterType?: string | null; classLevel?: number; skills?: string[]; taken?: string[]; picked?: string[] },
): PickOption[] {
	const taken = new Set(extra.taken ?? []);
	const picked = new Set(extra.picked ?? []);
	switch (slot.kind) {
		case "subclass":
			return content.subclasses.filter((s) => s.classId === slot.classId).map((s) => ({ id: s.id, label: s.name, sub: firstSentence(s.description, 90) }));
		case "fightingStyle":
			return feats(content, ["FEAT_FIGHTING_STYLE"], taken);
		case "asi":
			return feats(content, ["FEAT", "FEAT_ORIGIN"], taken);
		case "epicBoon":
			return feats(content, ["FEAT_EPIC_BOON", "FEAT", "FEAT_ORIGIN"], taken);
		case "weaponMastery":
			// Mastery is about kinds of weapon, so magic ones are left out: "Longsword", not
			// "Longsword (+1)". One already picked in an older draft stays listed, so it can still be unpicked.
			return content.items
				.filter((i) => i.type === "weapon" && masteryOf(i) && (!isMagicItem(i) || picked.has(i.id)) && !taken.has(i.id))
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((i) => ({ id: i.id, label: i.name, sub: masteryOf(i) ?? undefined }));
		case "cantrips":
		case "spells": {
			const top = slot.kind === "cantrips" ? 0 : maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level);
			return content.spells
				.filter((s) => onClassList(s, slot.classId) && !taken.has(s.id) && (slot.kind === "cantrips" ? s.level === 0 : s.level >= 1 && s.level <= top))
				.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
				.map((s) => ({ id: s.id, label: s.name, sub: s.level === 0 ? "Cantrip" : `Level ${s.level}` }));
		}
		case "skills":
			return (extra.skills ?? []).filter((n) => !taken.has(n)).map((n) => ({ id: n, label: n }));
	}
}

/**
 * Feats of some types, sorted, as options.
 *
 * @param content - The builder content.
 * @param types - The featureType values to include.
 * @param taken - Ids picked elsewhere (left out).
 * @returns The options.
 */
function feats(content: BuilderContent, types: string[], taken: Set<string>): PickOption[] {
	return content.feats
		.filter((f) => types.includes(f.featureType) && !taken.has(f.id) && !/^ability score improvement$/i.test(f.name))
		.sort((a, b) => types.indexOf(a.featureType) - types.indexOf(b.featureType) || a.name.localeCompare(b.name))
		.map((f) => ({ id: f.id, label: f.name, sub: f.prerequisite ? `Prerequisite: ${f.prerequisite}` : firstSentence(f.description, 90) }));
}

/**
 * Edits one choice.
 *
 * @param props.slot - The choice.
 * @param props.value - What's picked so far, or undefined.
 * @param props.onChange - Called with the new value.
 * @param props.content - The builder content.
 * @param props.scores - Scores before this choice (an ASI can't take one past 20).
 * @param props.casterType - The class's caster type (for spell levels).
 * @param props.classLevel - The class level the choice is made at.
 * @param props.skills - Skill names a skills choice picks from.
 * @param props.taken - Ids picked by other choices (left out of the lists).
 * @returns The editor.
 */
export function ChoiceEditor({
	slot,
	value,
	onChange,
	content,
	scores,
	casterType,
	classLevel,
	skills,
	taken,
}: {
	slot: ChoiceSlot;
	value: ChoiceValue | undefined;
	onChange: (value: ChoiceValue) => void;
	content: BuilderContent;
	scores: AbilityScores;
	casterType?: string | null;
	classLevel?: number;
	skills?: string[];
	taken?: string[];
}) {
	const t = useTheme();
	const testID = `choice-${slot.key.replace(/[^a-zA-Z0-9-]+/g, "-")}`;
	const options = choiceOptions(slot, content, { casterType, classLevel, skills, taken, picked: value?.ids });

	if (slot.kind === "asi" || slot.kind === "epicBoon") {
		const mode = value?.featId !== undefined ? "feat" : "scores";
		const picks = value?.scores ?? {};
		const used = Object.values(picks).reduce((s, v) => s + (v ?? 0), 0);
		/**
		 * Steps one ability's increase 0 → +1 → +2 → 0, within 2 points and the cap of 20.
		 *
		 * @param a - The ability.
		 */
		const bump = (a: AbilityKey) => {
			const now = picks[a] ?? 0;
			let next = now + 1;
			if (next > 2 || used - now + next > 2 || scores[a] + next > ASI_CAP) next = 0;
			const out = { ...picks, [a]: next };
			if (!next) delete out[a];
			onChange({ scores: out });
		};
		return (
			<View style={styles.box} testID={testID}>
				<SegmentedControl
					grow
					options={[
						{ value: "scores", label: "+2 / +1 to scores" },
						{ value: "feat", label: "Take a feat" },
					]}
					value={mode}
					onChange={(m) => onChange(m === "feat" ? { featId: "" } : { scores: {} })}
					testID={`${testID}-mode`}
				/>
				{mode === "scores" ? (
					<>
						<View style={styles.scoreGrid}>
							{ABILITIES.map((a) => {
								const plus = picks[a] ?? 0;
								return (
									<Touchable
										key={a}
										onPress={() => bump(a)}
										accessibilityLabel={`${ABILITY_FULL[a]} ${scores[a]}${plus ? ` plus ${plus}` : ""}`}
										style={[styles.scoreCell, { borderColor: plus ? t.accent : t.border, borderWidth: plus ? 2 : 1, backgroundColor: t.surface }]}
										testID={`${testID}-${a}`}
									>
										<Text style={[styles.scoreKey, { color: t.muted, fontFamily: t.fontDisplay }]}>{a}</Text>
										<Text style={[styles.scoreValue, { color: t.ink }]}>
											{scores[a]}
											{plus ? <Text style={{ color: t.accent }}> +{plus}</Text> : null}
										</Text>
									</Touchable>
								);
							})}
						</View>
						<Hint>{used === 2 ? "Two points placed." : `${2 - used} point${2 - used === 1 ? "" : "s"} left.`} Scores can't go above 20.</Hint>
					</>
				) : (
					<PickList options={options} picked={value?.featId ? [value.featId] : []} max={1} onChange={(ids) => onChange({ featId: ids[0] ?? "" })} testID={`${testID}-feats`} />
				)}
			</View>
		);
	}

	const picked = slot.kind === "subclass" ? (value?.subclassId ? [value.subclassId] : []) : slot.kind === "fightingStyle" ? (value?.featId ? [value.featId] : []) : value?.ids ?? [];
	/**
	 * Saves picked ids in the field this kind of choice uses.
	 *
	 * @param ids - The picked ids.
	 */
	const set = (ids: string[]) => {
		if (slot.kind === "subclass") onChange({ subclassId: ids[0] });
		else if (slot.kind === "fightingStyle") onChange({ featId: ids[0] });
		else onChange({ ids });
	};
	const max = slot.kind === "subclass" || slot.kind === "fightingStyle" ? 1 : slot.count;
	return (
		<View style={styles.box} testID={testID}>
			<Hint>
				{picked.length}/{max} picked
			</Hint>
			{options.length ? <PickList options={options} picked={picked} max={max} onChange={set} testID={`${testID}-list`} /> : <Hint>Nothing to pick from. The content sources that have them may be switched off.</Hint>}
		</View>
	);
}

const styles = StyleSheet.create({
	box: { gap: 8 },
	scoreGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	scoreCell: { width: "31%", alignItems: "center", paddingVertical: 8, borderRadius: radii.sm },
	scoreKey: { fontSize: 15 },
	scoreValue: { fontFamily: FONTS.bodyBold, fontSize: 22 },
});
