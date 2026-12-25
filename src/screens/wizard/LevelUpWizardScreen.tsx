/**
 * Level up (docs/UI_DESIGN.md, "Builder, Level up and Import"), opened from
 * the sheet's ☰ menu: a popup card over the sheet with four steps. 1 Class
 * (this class or another, multiclass checked) and hit points (fixed or a
 * roll); 2 what's new at that level; 3 choices, only when the level has any;
 * 4 a before → after summary, then Level up. Undoable from Roll history until
 * the next long rest.
 */

import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import { Button, RadioCard, SegmentedControl, usePopup } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { PopupText } from "../../components/rolls/RollViews";
import { useCharacterStore } from "../../store/characterStore";
import { rollDie } from "../../engine/dice";
import { abilityModifier, proficiencyBonus } from "../../engine/abilities";
import { featuresUpTo, firstSentence, subclassBadge } from "../../engine/features";
import {
	ABILITIES,
	ABILITY_FULL,
	MAX_LEVEL,
	SUBCLASS_LEVEL,
	fixedHp,
	levelChoices,
	multiclassBlock,
	multiclassSkillSlot,
	preparedCount,
	primaryAbilities,
	spellSlotsFor,
	withBonuses,
	type ChoiceSlot,
} from "../../engine/builder";
import { withEditedText } from "../../engine/featureText";
import { SKILL_NAMES } from "../../engine/skills";
import { classToolSlot } from "../../engine/startingEquipment";
import {
	choiceClass,
	featBlocks,
	isRepeatableFeat,
	levelUpFeatureHp,
	levelUpScores,
	loadBuilderContent,
	prerequisiteContext,
	proficientSkills,
	proficientTools,
	spellbookPicks,
	traitsOf,
	unavailableIds,
	withoutIds,
	type BuilderContent,
	type Chooser,
} from "../../data/builder";
import { applyLevelUp } from "../../data/levelUp";
import { levelUpHpGain } from "../../engine/levelUp";
import { effectiveMaxHp } from "../../engine/hp";
import type { SpellLists } from "../../engine/spellLists";
import { ChoiceEditor, choiceOptions, choiceTitle } from "./ChoiceEditor";
import { choiceDone, type ChoiceValue } from "./WizardState";
import { Hint, PickList } from "./builderUi";
import type { RootStackProps } from "../../navigation/types";
import type { AbilityScores, CharacterClass } from "../../types/character";
import type { ContentClass } from "../../types/content";
import { PopupProvider } from "../../components/ui/Popup";

/** An ordinal ("1st", "2nd"). */
const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

/**
 * A signed number ("+8", "−1").
 *
 * @param n - The number.
 * @returns The text.
 */
function signed(n: number): string {
	return n >= 0 ? `+${n}` : `−${-n}`;
}

/**
 * Hit dice as text ("6d10", "5d10 + 2d8").
 *
 * @param classes - Each class's level.
 * @param content - Hit die sizes.
 * @returns The text.
 */
export function hitDiceText(classes: Pick<CharacterClass, "classId" | "level">[], content: Pick<BuilderContent, "classes">): string {
	const byDie = new Map<number, number>();
	for (const c of classes) {
		const die = content.classes.find((x) => x.id === c.classId)?.hitDie ?? 8;
		byDie.set(die, (byDie.get(die) ?? 0) + c.level);
	}
	return [...byDie.entries()]
		.sort((a, b) => b[0] - a[0])
		.map(([die, n]) => `${n}d${die}`)
		.join(" + ");
}

/**
 * Level up, with its own popup host. The screen is presented as a native modal
 * on iOS, which covers the app-wide popup host, so its dialogs render here,
 * inside it.
 *
 * @param props - The navigation props.
 * @returns The screen.
 */
export function LevelUpWizardScreen(props: RootStackProps<"LevelUpWizard">) {
	return (
		<PopupProvider>
			<LevelUpWizardScreenBody {...props} />
		</PopupProvider>
	);
}

/**
 * Level up's card and its steps.
 *
 * Side effects: loads the character and content; Roll rolls the hit die; Level up saves the level
 * (class, HP, features, spells, slots) and a Roll history entry, then closes.
 *
 * @param props.navigation - Stack navigation (goes back when done).
 * @param props.route - Route params; `characterId` is the character leveling up.
 * @returns The screen.
 */
function LevelUpWizardScreenBody({ navigation, route }: RootStackProps<"LevelUpWizard">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const { width } = useWindowDimensions();
	const popup = usePopup();
	const { characterId } = route.params;
	const current = {
		character: useCharacterStore((s) => (s.activeCharacterId === characterId ? s.activeCharacter : null)),
		classes: useCharacterStore((s) => s.activeClasses),
		scores: useCharacterStore((s) => s.effectiveScores),
		level: useCharacterStore((s) => s.characterLevel),
		computedMax: useCharacterStore((s) => s.computedMaxHp),
		state: useCharacterStore((s) => s.activeState),
		settings: useCharacterStore((s) => s.activeSettings),
		features: useCharacterStore((s) => s.activeFeatures),
		hpRolls: useCharacterStore((s) => s.activeHpRolls),
		proficiencies: useCharacterStore((s) => s.resolvedEffects?.proficiencies),
	};
	// Saving reloads the character at its new level before this screen closes. Keeping the
	// character as it was when Level up was pressed stops the steps changing under it.
	const [saving, setSaving] = useState<typeof current | null>(null);
	const { character, classes, scores, level, computedMax, state, settings, features, hpRolls, proficiencies } = saving ?? current;
	const busy = saving !== null;
	// A maximum set by hand replaces the computed one, and a level-up doesn't change it.
	const maxOverride = state?.maxHpOverride ?? null;
	const maxHp = effectiveMaxHp(computedMax, maxOverride);

	const [content, setContent] = useState<BuilderContent | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	// Bumped by Try again to read everything once more.
	const [attempt, setAttempt] = useState(0);
	const [step, setStep] = useState(0);
	const [classId, setClassId] = useState<string | null>(null);
	const [another, setAnother] = useState(false);
	const [hpMethod, setHpMethod] = useState<"fixed" | "roll">(settings.levelUpHp ?? "fixed");
	// One roll per class looked at: switching classes and back keeps it (no rerolls).
	const [rolls, setRolls] = useState<Record<string, number>>({});
	const [choices, setChoices] = useState<Record<string, ChoiceValue>>({});
	// Spell lists switched to in this level-up; saved with it, so closing without leveling changes nothing.
	const [switchedLists, setSwitchedLists] = useState<SpellLists>({});

	useEffect(() => {
		if (character) return;
		let live = true;
		useCharacterStore
			.getState()
			.loadCharacter(characterId)
			.catch(() => live && setLoadFailed(true));
		return () => {
			live = false;
		};
	}, [characterId, character, attempt]);

	useEffect(() => {
		if (!character) return;
		const owned = [...classes.map((c) => c.classId), ...classes.map((c) => c.subclassId).filter((id): id is string => !!id)];
		// Their features count toward the hit points, even from a source that is switched off now.
		for (const id of [character.raceId, character.subraceId, character.backgroundId]) if (id) owned.push(id);
		// So do spells in a spellbook: they can still be prepared.
		for (const k of state?.knownSpells ?? []) if (k.source === "class" && !k.isPrepared && !k.alwaysPrepared) owned.push(k.contentId);
		// And tools set by hand on the Stats pane: the same tool from another source would be a wasted pick.
		for (const e of state?.skillEntries ?? []) if (e.kind === "tool") owned.push(e.baseKey ?? e.id);
		let live = true;
		loadBuilderContent(owned)
			.then((c) => live && setContent(c))
			.catch(() => live && setLoadFailed(true));
		return () => {
			live = false;
		};
		// Content is read once per character (and again on Try again).
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [character?.id, attempt]);

	useEffect(() => {
		// Start on the first class; "Another class" leaves the pick empty until one is chosen.
		if (!classId && !another && classes.length) setClassId([...classes].sort((a, b) => a.order - b.order)[0].classId);
	}, [classes, classId, another]);

	useEffect(() => setHpMethod(settings.levelUpHp ?? "fixed"), [settings.levelUpHp]);

	const cls: ContentClass | undefined = content?.classes.find((c) => c.id === classId);
	const existing = classes.find((c) => c.classId === classId);
	const fromLevel = existing?.level ?? 0;
	const toLevel = fromLevel + 1;
	const newLevel = level + 1;
	const conMod = scores ? abilityModifier(scores.CON) : 0;
	const die = cls?.hitDie ?? 8;
	const rolled = classId ? (rolls[classId] ?? null) : null;
	const roll = hpMethod === "roll" ? rolled : null;
	const dieValue = hpMethod === "fixed" ? fixedHp(die) : roll;

	// The subclass picked in this level-up (at its first step of choices) or before: its features can bring choices too.
	const pickedSubclassId = (toLevel === SUBCLASS_LEVEL && choices[`${classId}:subclass:${SUBCLASS_LEVEL}`]?.subclassId) || existing?.subclassId || null;
	const slots: ChoiceSlot[] = useMemo(() => {
		if (!cls || !content) return [];
		const subclass = content.subclasses.find((s) => s.id === pickedSubclassId);
		// A class added to others can grant a skill and a tool.
		const skill = fromLevel === 0 && classes.length ? multiclassSkillSlot(cls, traitsOf(cls, content.features), Object.values(SKILL_NAMES)) : null;
		const tools = fromLevel === 0 && classes.length ? classToolSlot(cls, traitsOf(cls, content.features)["Tool Proficiencies"], content.items, false) : null;
		return [...(skill ? [skill] : []), ...(tools ? [tools] : []), ...levelChoices(choiceClass(cls, subclass), content.features, fromLevel, toLevel)];
	}, [cls, content, classes.length, fromLevel, toLevel, pickedSubclassId]);
	/** Who is choosing: the character with this level (and a subclass picked in this level-up) added. */
	const chooser: Chooser = useMemo(() => {
		const picked = slots.map((s) => choices[s.key]?.subclassId).find(Boolean) ?? null;
		const now = [...classes].sort((a, b) => a.order - b.order).map((c) => ({ classId: c.classId, level: c.level, subclassId: c.subclassId }));
		const after = now.some((c) => c.classId === classId)
			? now.map((c) => (c.classId === classId ? { ...c, level: toLevel, subclassId: picked ?? c.subclassId } : c))
			: classId
				? [...now, { classId, level: 1, subclassId: picked }]
				: now;
		const entries = state?.skillEntries ?? [];
		return {
			classes: after,
			backgroundId: character?.backgroundId ?? null,
			proficiencies,
			skills: proficientSkills(entries, proficiencies ?? []),
			tools: proficientTools(entries, proficiencies ?? [], content?.backgrounds.find((b) => b.id === character?.backgroundId), content?.items ?? []),
		};
	}, [classes, classId, toLevel, slots, choices, character?.backgroundId, proficiencies, state?.skillEntries, content]);
	/** What each choice can't pick, by slot key. */
	const blocked = useMemo(() => Object.fromEntries(slots.map((s) => [s.key, content ? unavailableIds(chooser, s, content) : []])), [slots, chooser, content]);
	/** Spells already in this class's spellbook and not prepared; ones always prepared don't need it. */
	const unpreparedBook = useMemo(
		() => (state?.knownSpells ?? []).filter((k) => k.source === "class" && k.sourceClassId === classId && !k.isPrepared && !k.alwaysPrepared).map((k) => k.contentId),
		[state?.knownSpells, classId],
	);
	/** The picks that still count: choosing a subclass can make a spell picked before it redundant, and a spell taken out of the spellbook can't be prepared. */
	const picks = useMemo(() => {
		const out: Record<string, ChoiceValue> = {};
		for (const s of slots) {
			const value = choices[s.key];
			if (!value) continue;
			const book = s.kind === "prepared" ? [...unpreparedBook, ...spellbookPicks(s.classId, slots, out)] : null;
			const kept = withoutIds(value, [...blocked[s.key], ...(book ? (value.ids ?? []).filter((id) => !book.includes(id)) : [])]);
			if (kept) out[s.key] = kept;
		}
		return out;
	}, [slots, choices, blocked, unpreparedBook]);
	const subclassChoice = slots.find((s) => s.kind === "subclass");
	const subclassId = (subclassChoice && picks[subclassChoice.key]?.subclassId) || existing?.subclassId || null;
	const steps = ["Class", "Features", ...(slots.length ? ["Choose"] : []), "Confirm"];
	const stepName = steps[step];
	const atMax = level >= MAX_LEVEL;

	/**
	 * Scores before a choice: current scores plus earlier ASIs in this level-up.
	 *
	 * @param index - The choice's index.
	 * @returns The scores.
	 */
	const scoresBefore = (index: number): AbilityScores =>
		withBonuses(
			scores ?? { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
			...slots
				.slice(0, index)
				.map((s) => picks[s.key]?.scores)
				.filter((s): s is NonNullable<ChoiceValue["scores"]> => !!s),
		);

	const chosen = slots.filter((s) => picks[s.key]).map((s) => ({ slot: s, value: picks[s.key] }));
	// Dwarven Toughness and the like add to the level's hit points too.
	const gaining = character && cls && content ? ([character, withEditedText(features, settings.featureOverrides), classes, cls.id, chosen, content] as const) : null;
	const featureGain = gaining ? levelUpFeatureHp(...gaining) : 0;
	// Level 20 can raise scores by itself (Primal Champion), on top of what's picked.
	const scoresPicked = scoresBefore(slots.length);
	const scoresAfter = character && gaining ? levelUpScores(character.baseAbilityScores, ...gaining) : scoresPicked;
	const conAfter = abilityModifier(scoresAfter.CON);
	const hpGain = dieValue === null ? null : levelUpHpGain(hpRolls.map((r) => r.rollValue), dieValue, conMod, conAfter, featureGain);
	const maxGain = maxOverride === null ? hpGain : 0;
	const atZero = (state?.currentHp ?? 0) <= 0;

	/**
	 * Ids the lists leave out: spells this class already has, weapons already
	 * mastered, feats already taken (unless the feat is repeatable), and spells
	 * loaded only because the character has them (their source is switched off).
	 */
	const taken = useMemo(() => {
		const out = state ? state.knownSpells.filter((k) => k.sourceClassId === cls?.id).map((k) => k.contentId) : [];
		out.push(...(content?.ownedOnlySpells ?? []));
		for (const f of features) {
			const weapons = (f.chosenOptions as { weaponIds?: unknown } | null)?.weaponIds;
			if (Array.isArray(weapons)) out.push(...weapons.filter((w): w is string => typeof w === "string"));
			if (f.grantSource === "feat" && f.sourceContentId) {
				const feat = content?.feats.find((x) => x.id === f.sourceContentId);
				if (!feat || !isRepeatableFeat(feat)) out.push(f.sourceContentId);
			}
		}
		return out;
	}, [state, cls?.id, features, content]);

	const multiBlock = useMemo(() => {
		if (!content || !cls || existing || !scores) return null;
		const involved = [...classes.map((c) => content.classes.find((x) => x.id === c.classId)).filter((c): c is ContentClass => !!c), cls];
		return multiclassBlock(
			involved.map((c) => ({ name: c.name, primary: primaryAbilities(c.name, traitsOf(c, content.features)) })),
			scores,
		);
	}, [content, cls, existing, scores, classes]);

	/** Rolls the hit die once; a roll stands (no rerolls). */
	const chooseRoll = () => {
		setHpMethod("roll");
		if (classId && rolled === null) setRolls({ ...rolls, [classId]: rollDie(die) });
	};

	/**
	 * What one choice's list leaves out, greys out and (for prepared spells) picks from.
	 *
	 * @param slot - The choice.
	 * @param index - Its index.
	 * @returns The limits, for choiceOptions and ChoiceEditor.
	 */
	const limits = (slot: ChoiceSlot, index: number) => {
		const elsewhere = slots.filter((o) => o.key !== slot.key && o.kind !== "prepared").flatMap((o) => picks[o.key]?.ids ?? []);
		return {
			// Prepared spells are picked from spells the class has, which every other list leaves out.
			taken: slot.kind === "prepared" ? blocked[slot.key] : [...taken, ...blocked[slot.key], ...elsewhere],
			elsewhere,
			featBlocks: content ? featBlocks(slot, prerequisiteContext(chooser.classes, newLevel, scoresBefore(index), content), content) : {},
			book: [...unpreparedBook, ...spellbookPicks(slot.classId, slots, picks)],
		};
	};

	const spellLists = { ...settings.spellLists, ...switchedLists };
	const choicesReady = slots.every((s, i) => {
		// Without the list switched to, so spells are counted on the class's starting list: switching to
		// an empty list can't skip a spell, and a class whose list is used up needn't learn another's.
		const { elsewhere, ...limit } = limits(s, i);
		// A subclass's free spells of one school are few: ones this level's ordinary spellbook picks took
		// still count, so a free spell isn't skipped while swapping those picks would allow it.
		if (s.school) limit.taken = limit.taken.filter((id) => !elsewhere.includes(id));
		const options = content ? choiceOptions(s, content, { casterType: cls?.casterType, classLevel: toLevel, ...limit }).filter((o) => !o.disabled) : [];
		return choiceDone(s, picks[s.key], scoresBefore(i), options.length) || (options.length === 0 && s.kind !== "asi" && s.kind !== "epicBoon");
	});
	const ready = stepName === "Class" ? !!cls && hpGain !== null && !multiBlock && !atMax : stepName === "Choose" ? choicesReady : true;

	/** Saves the level-up and closes. */
	const levelUp = async () => {
		if (!cls || !content || dieValue === null || busy) return;
		setSaving(current);
		try {
			await applyLevelUp(
				characterId,
				{
					classId: cls.id,
					hp: { method: hpMethod === "fixed" ? "average" : "rolled", rollValue: dieValue, die },
					conBefore: conMod,
					conAfter,
					choices: chosen,
					// Only this class's: another one looked at and left again wasn't leveled.
					spellLists: switchedLists[cls.id] ? { [cls.id]: switchedLists[cls.id] } : {},
				},
				content,
			);
			navigation.goBack();
		} catch {
			setSaving(null);
			popup.open({ title: "Couldn't level up", testID: "level-up-error", children: <PopupText>Nothing was changed. Try again.</PopupText>, actions: [{ label: "OK" }] });
		}
	};

	/** Goes back a step, or closes on the first. */
	const back = () => (step === 0 ? navigation.goBack() : setStep(step - 1));

	const title = !cls
		? "Level up"
		: stepName === "Class"
			? `Level up to ${newLevel}`
			: stepName === "Features"
				? `New at level ${newLevel}`
				: stepName === "Choose"
					? slots.length === 1
						? choiceTitle(slots[0])
						: "Choices"
					: `${character?.name ?? "Character"} is level ${newLevel}`;

	/**
	 * The current step's body.
	 *
	 * @returns The step.
	 */
	const body = () => {
		if (loadFailed && (!content || !character)) {
			return (
				<View style={styles.gap} testID="level-up-load-error">
					<Hint>Level up couldn't load. Nothing was changed.</Hint>
					<Button
						label="Try again"
						onPress={() => {
							setLoadFailed(false);
							setAttempt((n) => n + 1);
						}}
						testID="level-up-load-retry"
					/>
				</View>
			);
		}
		if (!content || !scores || !state) return <ActivityIndicator color={t.accent} />;
		if (atMax) return <Hint testID="level-up-max">{character?.name} is already level 20.</Hint>;
		if (stepName === "Class") {
			const sorted = [...classes].sort((a, b) => a.order - b.order);
			const others = content.classes.filter((c) => !classes.some((x) => x.classId === c.id));
			return (
				<View style={styles.gap}>
					<SegmentedControl
						grow
						options={[
							...sorted.map((c) => ({
								value: c.classId,
								label: `${content.classes.find((x) => x.id === c.classId)?.name ?? "Class"} ${c.level} → ${c.level + 1}`,
							})),
							{ value: "__another", label: "Another class" },
						]}
						value={another ? "__another" : classId ?? ""}
						onChange={(v) => {
							setChoices({});
							if (v === "__another") {
								setAnother(true);
								setClassId(null);
							} else {
								setAnother(false);
								setClassId(v);
							}
						}}
						testID="level-up-class"
					/>
					{another ? (
						<PickList
							options={others.map((c) => ({ id: c.id, label: c.name, sub: `d${c.hitDie}` }))}
							picked={classId ? [classId] : []}
							max={1}
							onChange={(ids) => {
								setChoices({});
									setClassId(ids[0] ?? null);
							}}
							testID="level-up-other"
						/>
					) : null}
					{multiBlock ? (
						<Text style={[styles.warn, { color: t.danger }]} testID="level-up-multiclass-block">
							Can't multiclass: {multiBlock}
						</Text>
					) : null}
					{cls ? (
						<>
							<Text style={[styles.section, { color: t.muted, fontFamily: t.fontDisplay }]}>Hit points</Text>
							<RadioCard
								label="Take the fixed value"
								description={`${signed(fixedHp(die))} from d${die}, ${signed(conMod)} Constitution = ${signed(Math.max(1, fixedHp(die) + conMod))}`}
								selected={hpMethod === "fixed"}
								onPress={() => setHpMethod("fixed")}
								testID="level-up-hp-fixed"
							/>
							<RadioCard
								label={rolled === null ? "Roll" : `Rolled ${rolled}`}
								description={rolled === null ? `1d${die} ${signed(conMod)}, rerolls not allowed` : `${rolled} ${signed(conMod)} = ${signed(Math.max(1, rolled + conMod))}, rerolls not allowed`}
								selected={hpMethod === "roll"}
								onPress={chooseRoll}
								testID="level-up-hp-roll"
							/>
							{hpGain !== null ? (
								<View style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]}>
									<Text style={[styles.noteText, { color: t.ink }]} testID="level-up-hp-preview">
										Max HP <Text style={styles.bold}>{maxHp}</Text> → <Text style={styles.bold}>{maxHp + (maxGain ?? 0)}</Text>.{" "}
										{maxOverride !== null
											? "The maximum is set by hand, so it and current HP don't change."
											: atZero
												? "Current HP stays at 0: leveling up isn't healing." : "Current HP goes up by the same amount."}
									</Text>
								</View>
							) : null}
						</>
					) : null}
				</View>
			);
		}
		if (stepName === "Features") {
			const sub = subclassId ? content.subclasses.find((s) => s.id === subclassId) : null;
			const gained = [
				...[...featuresUpTo(cls!.progression, toLevel)].filter(([, lv]) => lv === toLevel).map(([id]) => ({ id, badge: null as string | null })),
				...(sub ? [...featuresUpTo(sub.progression, toLevel)].filter(([, lv]) => lv === toLevel).map(([id]) => ({ id, badge: subclassBadge(sub.name) })) : []),
			].filter((g) => content.features[g.id]);
			const before = state.spellSlots;
			const afterClasses = existing ? classes.map((c) => (c.classId === cls!.id ? { ...c, level: toLevel } : c)) : [...classes, { classId: cls!.id, level: 1 }];
			const after = spellSlotsFor(afterClasses.map((c) => ({ casterType: content.classes.find((x) => x.id === c.classId)?.casterType ?? null, level: c.level })), before);
			const slotRows = Object.keys(after)
				.filter((k) => (before[k]?.max ?? 0) !== after[k].max)
				.map((k) => ({ key: k, text: `${k === "pact" ? "Pact slots" : `${ORDINALS[Number(k)]} level`}: ${before[k]?.max ?? 0} → ${after[k].max}` }));
			const prepBefore = preparedCount(choiceClass(cls!), content.features, fromLevel);
			const prepAfter = preparedCount(choiceClass(cls!), content.features, toLevel);
			const bookCount = slots.filter((s) => s.kind === "spellbook").reduce((sum, s) => sum + s.count, 0);
			return (
				<View style={styles.gap} testID="level-up-features">
					{gained.map((g) => (
						<FeatureRow key={g.id} level={toLevel} name={content.features[g.id].name} text={firstSentence(content.features[g.id].description, 90)} badge={g.badge} />
					))}
					{slotRows.length ? <FeatureRow level={toLevel} name="Spell slots" text={slotRows.map((r) => r.text).join(" · ")} badge={null} /> : null}
					{prepAfter > prepBefore ? <FeatureRow level={toLevel} name="Prepared spells" text={`${prepBefore} → ${prepAfter}${slots.some((s) => s.kind === "spells" || s.kind === "prepared") ? " · pick in the next step" : ""}`} badge={null} /> : null}
					{bookCount ? <FeatureRow level={toLevel} name="Spellbook" text={`${bookCount} new spells · pick in the next step`} badge={null} /> : null}
					{toLevel === SUBCLASS_LEVEL && !existing?.subclassId ? <FeatureRow level={toLevel} name="Subclass" text="Pick it in the next step; its features come with it." badge={null} /> : null}
					{!gained.length && !slotRows.length && prepAfter <= prepBefore && !bookCount ? <Hint>No new class features at this level.</Hint> : null}
					<View style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]}>
						<Text style={[styles.noteText, { color: t.ink }]}>Features land in Notes with their full text, and anything with uses gets pips in Resources.</Text>
					</View>
				</View>
			);
		}
		if (stepName === "Choose") {
			return (
				<View style={styles.gap}>
					{slots.map((s, i) => (
						<View key={s.key} style={styles.gap}>
							{slots.length > 1 ? <Text style={[styles.section, { color: t.muted, fontFamily: t.fontDisplay }]}>{choiceTitle(s)}</Text> : null}
							<ChoiceEditor
								slot={s}
								value={picks[s.key]}
								onChange={(v) => setChoices({ ...choices, [s.key]: v })}
								content={content}
								scores={scoresBefore(i)}
								casterType={cls?.casterType}
								classLevel={toLevel}
								{...limits(s, i)}
								spellLists={spellLists}
								onSpellList={(listId) => setSwitchedLists({ ...switchedLists, [s.classId]: listId })}
							/>
						</View>
					))}
				</View>
			);
		}
		const afterClasses = existing ? classes.map((c) => (c.classId === cls!.id ? { ...c, level: toLevel } : c)) : [...classes, { classId: cls!.id, level: 1, order: classes.length } as CharacterClass];
		const slotsAfter = spellSlotsFor(afterClasses.map((c) => ({ casterType: content.classes.find((x) => x.id === c.classId)?.casterType ?? null, level: c.level })), state.spellSlots);
		const slotChanges = Object.keys(slotsAfter).filter((k) => (state.spellSlots[k]?.max ?? 0) !== slotsAfter[k].max);
		const prepBefore = preparedCount(choiceClass(cls!), content.features, fromLevel);
		const prepAfter = preparedCount(choiceClass(cls!), content.features, toLevel);
		const pbBefore = proficiencyBonus(level);
		const pbAfter = proficiencyBonus(newLevel);
		const rows: [string, string][] = [
			["Level", `${level} → ${newLevel}`],
			["Max HP", maxOverride === null ? `${maxHp} → ${maxHp + (maxGain ?? 0)}` : `${maxHp} (set by hand)`],
			["Hit dice", `${hitDiceText(classes, content)} → ${hitDiceText(afterClasses, content)}`],
			...slotChanges.map((k): [string, string] => [k === "pact" ? "Pact slots" : `${ORDINALS[Number(k)]}-level slots`, `${state.spellSlots[k]?.max ?? 0} → ${slotsAfter[k].max}`]),
			...(prepAfter > prepBefore ? [["Prepared spells", `${prepBefore} → ${prepAfter}`] as [string, string]] : []),
			// Scores that only change by what was picked were just shown on the step before.
			...ABILITIES.filter((a) => scoresAfter[a] !== scoresPicked[a]).map((a): [string, string] => [ABILITY_FULL[a], `${scores?.[a] ?? 10} → ${scoresAfter[a]}`]),
			["Proficiency bonus", pbAfter === pbBefore ? `${signed(pbAfter)} (unchanged)` : `${signed(pbBefore)} → ${signed(pbAfter)}`],
		];
		return (
			<View style={[styles.summary, { borderColor: t.border, backgroundColor: t.surface }]} testID="level-up-summary">
				{rows.map(([label, value], i) => (
					<View key={label} style={[styles.summaryRow, i > 0 && { borderTopColor: t.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
						<Text style={[styles.summaryLabel, { color: t.ink }]}>{label}</Text>
						<Text style={[styles.summaryValue, { color: t.ink }]}>{value}</Text>
					</View>
				))}
			</View>
		);
	};

	const last = step === steps.length - 1;
	return (
		<View style={[styles.backdrop, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]} testID="level-up">
			<View style={[styles.card, { backgroundColor: t.background, borderColor: t.accent, width: Math.min(560, width - spacing.lg * 2) }]}>
				<View style={[styles.header, { backgroundColor: t.accent }]}>
					<View style={styles.grow}>
						<Text style={[styles.title, { color: t.surface, fontFamily: t.fontDisplay }]} accessibilityRole="header" testID="level-up-title">
							{title}
						</Text>
						<Text style={[styles.subtitle, { color: t.surface }]}>
							STEP {Math.min(step + 1, steps.length)} OF {steps.length} · {stepName.toUpperCase()}
						</Text>
					</View>
					<Touchable onPress={() => navigation.goBack()} accessibilityLabel="Close" style={[styles.close, { borderColor: t.surface }]} testID="level-up-close">
						<Text style={[styles.closeText, { color: t.surface }]}>✕</Text>
					</Touchable>
				</View>
				<ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
					{body()}
				</ScrollView>
				<View style={styles.footer}>
					<Button label={step === 0 ? "Cancel" : "Back"} variant="secondary" grow onPress={back} testID="level-up-back" />
					{last ? (
						<Button label="Level up" grow disabled={!ready || busy || !cls} onPress={() => void levelUp()} testID="level-up-confirm" />
					) : (
						<Button label="Next" grow disabled={!ready} onPress={() => setStep(step + 1)} testID="level-up-next" />
					)}
				</View>
			</View>
		</View>
	);
}

/**
 * One "What's new" row: a level tag, a name with a line under it, and a subclass badge.
 *
 * @param props.level - The class level.
 * @param props.name - The feature's name.
 * @param props.text - Its line.
 * @param props.badge - "Oath" and the like, or null.
 * @returns The row.
 */
function FeatureRow({ level, name, text, badge }: { level: number; name: string; text: string; badge: string | null }) {
	const t = useTheme();
	return (
		<View style={[styles.featureRow, { borderBottomColor: t.border }]}>
			<View style={[styles.levelTag, { borderColor: t.accent }]}>
				<Text style={[styles.levelText, { color: t.accent }]}>L{level}</Text>
			</View>
			<View style={styles.grow}>
				<Text style={[styles.featureName, { color: t.ink }]}>{name}</Text>
				{text ? <Text style={[styles.featureText, { color: t.muted }]}>{text}</Text> : null}
			</View>
			{badge ? (
				<View style={[styles.badge, { backgroundColor: t.ink }]}>
					<Text style={[styles.badgeText, { color: t.surface }]}>{badge}</Text>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
	card: { maxHeight: "100%", borderWidth: 2, borderRadius: radii.md, overflow: "hidden" },
	header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
	grow: { flex: 1 },
	title: { fontSize: 26 },
	subtitle: { fontFamily: FONTS.bodySemiBold, fontSize: 14, letterSpacing: 1.5 },
	close: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: "center", justifyContent: "center" },
	closeText: { fontSize: 20 },
	body: { padding: spacing.lg, gap: spacing.sm },
	gap: { gap: spacing.sm },
	section: { fontSize: 17, marginTop: spacing.sm },
	warn: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
	note: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.md },
	noteText: { fontFamily: FONTS.body, fontSize: 16 },
	bold: { fontFamily: FONTS.bodyBold },
	footer: { flexDirection: "row", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
	summary: { borderWidth: 1, borderRadius: radii.sm },
	summaryRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: 10, gap: spacing.md },
	summaryLabel: { fontFamily: FONTS.body, fontSize: 17 },
	summaryValue: { fontFamily: FONTS.bodySemiBold, fontSize: 17, flexShrink: 1, textAlign: "right" },
	featureRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	levelTag: { borderWidth: 1.5, borderRadius: radii.full, paddingHorizontal: 8, paddingVertical: 2 },
	levelText: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	featureName: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	featureText: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	badge: { borderRadius: radii.sm, paddingHorizontal: 8, paddingVertical: 3 },
	badgeText: { fontFamily: FONTS.bodySemiBold, fontSize: 13 },
});
