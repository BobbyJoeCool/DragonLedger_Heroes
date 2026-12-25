/**
 * One level-based choice, edited the same way in the Character Builder's
 * Details step and in Level up: an Ability Score Improvement (+2 / +1 to
 * scores, or a feat), Epic Boon, Fighting Style, Weapon Mastery, new cantrips
 * or spells (with a search box and a choice of spell list), a Wizard's
 * spellbook and which of its spells are prepared, skills, tools, or a subclass. Feats
 * whose requirements aren't met are greyed out with the reason.
 */

import React, { useState } from "react";
import { Keyboard, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import { RadioCard, SegmentedControl, usePopup } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { isMagicItem } from "../../engine/compendium";
import { currentSpellList, onSpellList, spellListOptions, type SpellLists } from "../../engine/spellLists";
import { SKILL_NAMES, withoutPrice } from "../../engine/skills";
import { firstSentence } from "../../engine/features";
import { toolLabel } from "../../engine/startingEquipment";
import { ABILITIES, ABILITY_FULL, ASI_CAP, maxSpellLevel, type ChoiceSlot } from "../../engine/builder";
import { masteryOf, type BuilderContent } from "../../data/builder";
import { Hint, ListButton, PickList, type PickOption } from "./builderUi";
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
	spellbook: "Spellbook",
	prepared: "Prepared spells",
	bonusSpells: "Extra spells",
	skills: "Skills",
	tools: "Tools",
};

/** Shown when a subclass's free spells of one school have none left: this level's ordinary picks may have the last ones. */
const SCHOOL_USED_UP = "No more spells of this school to add. If one is in your other spellbook picks, take it out there to pick it here.";

/**
 * A choice's own heading: the subclass feature it comes from ("Magical
 * Discoveries"), or its kind.
 *
 * @param slot - The choice.
 * @returns The heading.
 */
export function choiceTitle(slot: ChoiceSlot): string {
	return slot.title ?? CHOICE_TITLES[slot.kind];
}

/** What a list choice's options depend on, besides the choice and the content. */
export interface ChoiceOptionsExtra {
	/** The class's caster type (for spell levels). */
	casterType?: string | null;
	/** The class level the choice is made at (for spell levels). */
	classLevel?: number;
	/** Skill names to pick from, for a skills choice that doesn't list its own. */
	skills?: string[];
	/** Ids left out: taken by other choices, or ruled out. */
	taken?: string[];
	/** Ids this choice already picked. */
	picked?: string[];
	/** The spell lists switched to, by class id. */
	spellLists?: SpellLists;
	/** Why feats can't be taken ("Needs level 4"), by feat id. */
	featBlocks?: Record<string, string>;
	/** Ids of the unprepared spells in the spellbook, for a prepared spells choice. */
	book?: string[];
}

/**
 * The options a list choice picks from.
 *
 * @param slot - The choice.
 * @param content - The builder content.
 * @param extra - What else they depend on ({@link ChoiceOptionsExtra}).
 * @returns The options.
 */
export function choiceOptions(slot: ChoiceSlot, content: BuilderContent, extra: ChoiceOptionsExtra): PickOption[] {
	const taken = new Set(extra.taken ?? []);
	const picked = new Set(extra.picked ?? []);
	const blocks = extra.featBlocks ?? {};
	switch (slot.kind) {
		case "subclass":
			return content.subclasses.filter((s) => s.classId === slot.classId).map((s) => ({ id: s.id, label: s.name, sub: firstSentence(s.description, 90) }));
		case "fightingStyle":
			return feats(content, ["FEAT_FIGHTING_STYLE"], taken, blocks);
		case "asi":
			return feats(content, ["FEAT", "FEAT_ORIGIN"], taken, blocks);
		case "epicBoon":
			return feats(content, ["FEAT_EPIC_BOON", "FEAT", "FEAT_ORIGIN"], taken, blocks);
		case "weaponMastery":
			// Mastery is about kinds of weapon, so magic ones are left out: "Longsword", not
			// "Longsword (+1)". One already picked in an older draft stays listed, so it can still be unpicked.
			return content.items
				.filter((i) => i.type === "weapon" && masteryOf(i) && (!isMagicItem(i) || picked.has(i.id)) && !taken.has(i.id))
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((i) => ({ id: i.id, label: i.name, sub: masteryOf(i) ?? undefined }));
		case "cantrips":
		case "spells":
		case "spellbook": {
			const top = slot.kind === "cantrips" ? 0 : Math.min(slot.spellLevelCap ?? 9, maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level));
			// A subclass's free spells of one school are the class's own ("two Wizard spells from the Evocation school"), whatever list is switched to.
			const listId = currentSpellList(slot.classId, content, slot.school ? undefined : extra.spellLists).id;
			return spellOptions(
				content,
				(s) =>
					// A spell picked from another list stays, so it can still be unpicked.
					(onSpellList(s, listId) || picked.has(s.id)) &&
					!taken.has(s.id) &&
					(!slot.school || s.school?.toLowerCase() === slot.school) &&
					(slot.kind === "cantrips" ? s.level === 0 : s.level >= 1 && s.level <= top),
			);
		}
		case "bonusSpells": {
			// Cantrips or spells of a level the class has slots for, from the lists the feature names.
			const top = maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level);
			const names = (slot.spellListNames ?? []).map((n) => n.toLowerCase());
			const lists = content.classes.filter((c) => names.includes(c.name.toLowerCase())).map((c) => c.id);
			return spellOptions(content, (s) => !taken.has(s.id) && s.level <= top && lists.some((id) => onSpellList(s, id)));
		}
		case "prepared": {
			// A book can hold spells of a higher level (added on the sheet); they wait until the class has slots for them.
			const top = maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level);
			const book = new Set(extra.book ?? []);
			return spellOptions(content, (s) => book.has(s.id) && s.level > 0 && s.level <= top && !taken.has(s.id));
		}
		case "skills":
			return (slot.skillOptions ?? extra.skills ?? Object.values(SKILL_NAMES)).filter((n) => !taken.has(n)).map((n) => ({ id: n, label: n }));
		case "tools": {
			// A tool whose source is switched off is only there because it was picked before; it can still be unpicked.
			const off = new Set(content.ownedOnlyItems);
			const tools = content.items.filter((i) => slot.toolOptions?.includes(i.id));
			/**
			 * A tool's name, which is what its proficiency is saved under.
			 *
			 * @param i - The tool.
			 * @returns The name without its price, in lower case.
			 */
			const nameOf = (i: { name: string }) => withoutPrice(i.name).toLowerCase();
			// Two sources can have the same tool; it's one proficiency, so it's listed once, as the one picked if any.
			const seen = new Set(tools.filter((i) => taken.has(i.id)).map(nameOf));
			return [...tools.filter((i) => picked.has(i.id)), ...tools.filter((i) => !picked.has(i.id) && !off.has(i.id))]
				.filter((i) => !seen.has(nameOf(i)) && !!seen.add(nameOf(i)))
				.map((i) => ({ id: i.id, label: toolLabel(i.name) }))
				.sort((a, b) => a.label.localeCompare(b.label));
		}
	}
}

/**
 * How many a tools choice can really bring: fewer than its count when the
 * character already has some of the tools and too few others are left.
 *
 * @param slot - The choice.
 * @param content - The builder content.
 * @param taken - Ids left out: known already, or picked elsewhere.
 * @param value - What's picked so far, or undefined.
 * @returns How many options it has; no limit for other kinds of choice.
 */
export function toolsOnOffer(slot: ChoiceSlot, content: BuilderContent, taken: string[], value: ChoiceValue | undefined): number {
	return slot.kind === "tools" ? choiceOptions(slot, content, { taken, picked: value?.ids }).length : Infinity;
}

/**
 * Spells as options, by level and then name.
 *
 * @param content - The builder content.
 * @param keep - Whether a spell is offered.
 * @returns The options.
 */
function spellOptions(content: BuilderContent, keep: (spell: BuilderContent["spells"][number]) => boolean): PickOption[] {
	return content.spells
		.filter(keep)
		.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
		.map((s) => ({ id: s.id, label: s.name, sub: s.level === 0 ? "Cantrip" : `Level ${s.level}` }));
}

/**
 * Feats of some types, sorted, as options.
 *
 * @param content - The builder content.
 * @param types - The featureType values to include.
 * @param taken - Ids picked elsewhere (left out).
 * @param blocks - Why feats can't be taken, by id (listed, but disabled).
 * @returns The options.
 */
function feats(content: BuilderContent, types: string[], taken: Set<string>, blocks: Record<string, string>): PickOption[] {
	return content.feats
		.filter((f) => types.includes(f.featureType) && !taken.has(f.id) && !/^ability score improvement$/i.test(f.name))
		.sort((a, b) => types.indexOf(a.featureType) - types.indexOf(b.featureType) || a.name.localeCompare(b.name))
		.map((f) =>
			blocks[f.id]
				? { id: f.id, label: f.name, sub: blocks[f.id], disabled: true }
				: { id: f.id, label: f.name, sub: f.prerequisite ? `Prerequisite: ${f.prerequisite}` : firstSentence(f.description, 90) },
		);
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
 * @param props.featBlocks - Why feats can't be taken, by id (shown greyed out).
 * @param props.book - Unprepared spells in the spellbook, for a prepared spells choice.
 * @param props.spellLists - The spell lists switched to, by class id.
 * @param props.onSpellList - Called with the list picked for the slot's class; without it the list can't be switched.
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
	featBlocks,
	book,
	spellLists,
	onSpellList,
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
	featBlocks?: Record<string, string>;
	book?: string[];
	spellLists?: SpellLists;
	onSpellList?: (listId: string) => void;
}) {
	const t = useTheme();
	const testID = `choice-${slot.key.replace(/[^a-zA-Z0-9-]+/g, "-")}`;
	const options = choiceOptions(slot, content, { casterType, classLevel, skills, taken, picked: value?.ids, spellLists, featBlocks, book });
	const [query, setQuery] = useState("");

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
	// Only these follow the class's spell list, which can be switched; a feature that names its lists keeps to them.
	const fromList = slot.kind === "cantrips" || slot.kind === "spells" || slot.kind === "spellbook";
	const switchList = fromList && !slot.school ? onSpellList : undefined;
	const searchable = fromList || slot.kind === "bonusSpells";
	const search = searchable ? query.trim() : "";
	const matches = search ? options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase())) : options;
	// What's picked stays in sight during a search, so it can be swapped for a match.
	const shown = options.filter((o) => matches.includes(o) || picked.includes(o.id));
	const emptyText = search
		? `No match for “${search}”.`
		: switchList
			? "This list has nothing to pick here. Try another spell list."
			: slot.kind === "prepared"
				? "Pick spells for the spellbook first."
				: slot.kind === "tools"
					? "Nothing left to pick: the character already has these proficiencies, or the content sources that have more are switched off."
				: slot.school
					? SCHOOL_USED_UP
				: "Nothing to pick from. The content sources that have them may be switched off.";
	const max = slot.kind === "subclass" || slot.kind === "fightingStyle" ? 1 : slot.kind === "tools" ? Math.min(slot.count, options.length) : slot.count;
	// Everything on the list is picked and there are picks left, which Level up may be waiting for.
	const usedUp = (!!switchList || !!slot.school) && !search && options.length > 0 && picked.length < max && options.every((o) => picked.includes(o.id));
	return (
		<View style={styles.box} testID={testID}>
			<Hint>
				{slot.kind === "tools" ? `${choiceTitle(slot)}: ` : ""}{picked.length}/{max} picked
			</Hint>
			{switchList ? <SpellListButton classId={slot.classId} content={content} spellLists={spellLists} onPick={switchList} testID={`${testID}-spell-list`} /> : null}
			{searchable ? (
				<TextInput
					value={query}
					onChangeText={setQuery}
					placeholder="Search spells"
					placeholderTextColor={t.muted}
					autoCorrect={false}
					returnKeyType="done"
					style={[styles.search, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
					accessibilityLabel="Search spells"
					testID={`${testID}-search`}
				/>
			) : null}
			{matches.length ? null : <Hint testID={`${testID}-empty`}>{emptyText}</Hint>}
			{shown.length ? <PickList options={shown} picked={picked} max={max} onChange={set} testID={`${testID}-list`} /> : null}
			{usedUp ? <Hint testID={`${testID}-used-up`}>{slot.school ? SCHOOL_USED_UP : "This list has nothing more to pick. Try another spell list."}</Hint> : null}
		</View>
	);
}

/**
 * The button that shows which spell list a class picks from, and opens a popup to switch it.
 *
 * Side effects: closes the keyboard and opens a popup.
 *
 * @param props.classId - The class picking spells.
 * @param props.content - The builder content.
 * @param props.spellLists - The spell lists switched to, by class id.
 * @param props.onPick - Called with the list picked (a class id or "all").
 * @param props.testID - The button's test id; the popup's rows are `<testID>-<list id>`.
 * @returns The button.
 */
function SpellListButton({
	classId,
	content,
	spellLists,
	onPick,
	testID,
}: {
	classId: string;
	content: BuilderContent;
	spellLists: SpellLists | undefined;
	onPick: (listId: string) => void;
	testID: string;
}) {
	const popup = usePopup();
	const current = currentSpellList(classId, content, spellLists);
	/** Opens the popup with every list; picking one closes it. */
	const open = () => {
		// With the keyboard still up from a search, the first tap in the popup would only close the keyboard.
		Keyboard.dismiss();
		const close = popup.open({
			title: "Spell list",
			subtitle: content.classes.find((c) => c.id === classId)?.name,
			testID: "spell-list",
			children: spellListOptions(classId, content).map((o) => (
				<RadioCard
					key={o.id}
					label={o.label}
					description={o.note}
					selected={o.id === current.id}
					onPress={() => {
						onPick(o.id);
						close();
					}}
					testID={`${testID}-${o.id}`}
				/>
			)),
		});
	};
	return (
		<ListButton label={`Spell list: ${current.label}`} hint="Picks spells from another list" onPress={open} testID={testID} />
	);
}

const styles = StyleSheet.create({
	box: { gap: 8 },
	search: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	scoreGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	scoreCell: { width: "31%", alignItems: "center", paddingVertical: 8, borderRadius: radii.sm },
	scoreKey: { fontSize: 15 },
	scoreValue: { fontFamily: FONTS.bodyBold, fontSize: 22 },
});
