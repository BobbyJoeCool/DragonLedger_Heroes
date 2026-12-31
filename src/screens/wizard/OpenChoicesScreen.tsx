/**
 * Choices left for later (docs/UI_DESIGN.md), opened from the Character
 * pane's card or the sheet's ☰ menu: a popup card over the sheet that lists
 * the open choices. Tapping one opens the same editor Level up has, with the
 * limits of the level it came from. A choice can also be turned down, and
 * brought back later. Undoable from Roll history until the next long rest.
 * Below them are the ability score increases and feats already chosen, which
 * can be taken back at any time.
 */

import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Touchable } from "../../components/gestures";
import { PopupText } from "../../components/rolls/RollViews";
import { Button, usePopup } from "../../components/ui";
import { PopupProvider } from "../../components/ui/Popup";
import { loadBuilderContent, ownedContentIds, type BuilderContent } from "../../data/builder";
import { choiceTitle, openChoiceText, usablePick } from "../../data/choiceOptions";
import { makeOpenChoice, openChoiceLimits, takeBackChoice, turnDownChoice } from "../../data/openChoices";
import { madeChoices, openChoicesFor, type MadeChoice, type OpenChoice } from "../../engine/openChoices";
import type { SpellLists } from "../../engine/spellLists";
import type { RootStackProps } from "../../navigation/types";
import { effectiveScoresFor, useCharacterStore } from "../../store/characterStore";
import { NO_GEAR } from "../../data/gear";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import { ChoiceEditor } from "./ChoiceEditor";
import { Hint } from "./builderUi";
import type { ChoiceValue } from "./WizardState";

/**
 * The choices window, with its own popup host: the screen is a native modal on
 * iOS, which covers the app-wide one.
 *
 * @param props - The navigation props.
 * @returns The screen.
 */
export function OpenChoicesScreen(props: RootStackProps<"OpenChoices">) {
	return (
		<PopupProvider>
			<OpenChoicesBody {...props} />
		</PopupProvider>
	);
}

/**
 * The window's card: the list, or one choice's editor.
 *
 * Side effects: loads the content; Save and Take back write the choice and a Roll history entry; turning down or bringing back writes the settings.
 *
 * @param props.navigation - Stack navigation (closes).
 * @param props.route - Route params; `characterId` is the character choosing.
 * @returns The card.
 */
function OpenChoicesBody({ navigation, route }: RootStackProps<"OpenChoices">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const { width } = useWindowDimensions();
	const popup = usePopup();
	const { characterId } = route.params;
	const character = useCharacterStore((s) => (s.activeCharacterId === characterId ? s.activeCharacter : null));
	const classes = useCharacterStore((s) => s.activeClasses);
	const state = useCharacterStore((s) => s.activeState);
	const features = useCharacterStore((s) => s.activeFeatures);
	const hpRolls = useCharacterStore((s) => s.activeHpRolls);
	const settings = useCharacterStore((s) => s.activeSettings);
	const rules = useCharacterStore((s) => s.activeRules);
	// Without items: increases are for the character's own scores.
	const scores = useMemo(
		() => (character ? effectiveScoresFor(character, classes, features, settings, rules, state?.numberOverrides ?? {}, NO_GEAR) : null),
		[character, classes, features, settings, rules, state?.numberOverrides],
	);
	const effects = useCharacterStore((s) => s.resolvedEffects);

	const [content, setContent] = useState<BuilderContent | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	// Bumped by Try again to read the content once more.
	const [attempt, setAttempt] = useState(0);
	const [key, setKey] = useState<string | null>(null);
	const [value, setValue] = useState<ChoiceValue | undefined>(undefined);
	const [switchedLists, setSwitchedLists] = useState<SpellLists>({});
	const [busy, setBusy] = useState(false);

	// As text, so it only changes (and loads again) when the ids do. A spell just added to the spellbook has to be loaded too, so it can be prepared from here even when its source is off.
	const owned = character ? JSON.stringify(ownedContentIds(character, classes, state)) : null;
	useEffect(() => {
		if (owned === null) return;
		let live = true;
		loadBuilderContent(JSON.parse(owned) as string[])
			.then((c) => live && setContent(c))
			.catch(() => live && setLoadFailed(true));
		return () => {
			live = false;
		};
	}, [owned, attempt]);

	const { open, turnedDown } = openChoicesFor(settings.openChoices, classes);
	const made = madeChoices(features, classes);
	const choice = open.find((c) => c.slot.key === key) ?? null;

	/** Goes back to the list, forgetting what was picked. */
	const toList = () => {
		setKey(null);
		setValue(undefined);
		setSwitchedLists({});
	};

	/**
	 * Runs a save, one at a time, and says so when it fails.
	 *
	 * Side effects: the save's own; opens a popup when it fails.
	 *
	 * @param save - The save.
	 * @returns Resolves when it settles.
	 */
	const run = async (save: () => Promise<unknown>) => {
		if (busy) return;
		setBusy(true);
		try {
			await save();
			toList();
		} catch {
			popup.open({ title: "Couldn't save", testID: "open-choices-error", children: <PopupText>Nothing was changed. Try again.</PopupText>, actions: [{ label: "OK" }] });
		} finally {
			setBusy(false);
		}
	};

	/**
	 * Where a choice comes from ("Fighter 4").
	 *
	 * @param c - The choice.
	 * @returns The class and its level.
	 */
	const from = (c: OpenChoice) => `${content?.classes.find((x) => x.id === c.slot.classId)?.name ?? "Class"} ${c.slot.level}`;

	/**
	 * Asks before taking a pick back.
	 *
	 * Side effects: opens a popup; Take back removes the pick and opens the choice again.
	 *
	 * @param m - The pick.
	 */
	const offerTakeBack = (m: MadeChoice) => {
		popup.open({
			title: "Take it back?",
			subtitle: `${m.picked} · ${from(m.choice)}`,
			testID: "take-back-confirm",
			children: <PopupText>It comes off this character, and goes back to the choices to make. If your maximum HP goes down, current HP only changes when it's above the new maximum.</PopupText>,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{ label: "Take back", onPress: () => void run(() => takeBackChoice(characterId, m.rowId, content!)) },
			],
		});
	};

	/**
	 * The open choices, the ones turned down, then the increases and feats chosen.
	 *
	 * @returns The list.
	 */
	const list = () => (
		<>
			{open.map((c) => (
				<Touchable
					key={c.slot.key}
					onPress={() => setKey(c.slot.key)}
					disabled={busy}
					accessibilityRole="button"
					accessibilityLabel={`${openChoiceText(c.slot)}, ${from(c)}`}
					style={[styles.row, { borderColor: t.border, backgroundColor: t.surface }]}
					testID={`open-choice-${rowId(c)}`}
				>
					<View style={styles.grow}>
						<Text style={[styles.rowTitle, { color: t.ink }]}>{openChoiceText(c.slot)}</Text>
						<Text style={[styles.rowText, { color: t.muted }]}>{from(c)}</Text>
					</View>
					<Text style={[styles.rowTitle, { color: t.accent }]}>›</Text>
				</Touchable>
			))}
			{open.length ? null : <Hint testID="open-choices-none">Nothing left to choose.</Hint>}
			{turnedDown.length ? <Text style={[styles.section, { color: t.muted, fontFamily: t.fontDisplay }]}>Turned down</Text> : null}
			{turnedDown.map((c) => (
				<View key={c.slot.key} style={[styles.row, { borderColor: t.border }]}>
					<View style={styles.grow}>
						<Text style={[styles.rowTitle, { color: t.muted }]}>{openChoiceText(c.slot)}</Text>
						<Text style={[styles.rowText, { color: t.muted }]}>{from(c)}</Text>
					</View>
					<Button label="Bring back" variant="secondary" size="sm" disabled={busy} onPress={() => void run(() => turnDownChoice(characterId, c.slot.key, false))} testID={`bring-back-${rowId(c)}`} />
				</View>
			))}
			{made.length ? <Text style={[styles.section, { color: t.muted, fontFamily: t.fontDisplay }]}>Chosen</Text> : null}
			{made.map((m) => (
				<View key={m.rowId} style={[styles.row, { borderColor: t.border }]} testID={`made-choice-${rowId(m.choice)}`}>
					<View style={styles.grow}>
						<Text style={[styles.rowTitle, { color: t.ink }]}>{m.picked}</Text>
						<Text style={[styles.rowText, { color: t.muted }]}>{`${choiceTitle(m.choice.slot)} · ${from(m.choice)}`}</Text>
					</View>
					<Button label="Take back" variant="secondary" size="sm" disabled={busy} onPress={() => offerTakeBack(m)} testID={`take-back-${rowId(m.choice)}`} />
				</View>
			))}
		</>
	);

	const loaded = character && state && scores && content ? { character, state, scores, content } : null;
	const pick = choice && scores ? usablePick(choice.slot, value, scores) : null;

	/**
	 * The window's body.
	 *
	 * @returns A spinner, the load error, the list or the editor.
	 */
	const body = () => {
		if (loadFailed && !content) {
			return (
				<View style={styles.gap} testID="open-choices-load-error">
					<Hint>The choices couldn't load. Nothing was changed.</Hint>
					<Button
						label="Try again"
						onPress={() => {
							setLoadFailed(false);
							setAttempt((n) => n + 1);
						}}
						testID="open-choices-load-retry"
					/>
				</View>
			);
		}
		if (!loaded) return <ActivityIndicator color={t.accent} />;
		if (!choice) return list();
		const { slot } = choice;
		const who = { character: loaded.character, classes, state: loaded.state, features, hpRolls, scores: loaded.scores, proficiencies: effects?.proficiencies ?? [] };
		return (
			<>
				<ChoiceEditor
					slot={slot}
					value={value}
					onChange={setValue}
					content={loaded.content}
					scores={loaded.scores}
					casterType={loaded.content.classes.find((c) => c.id === slot.classId)?.casterType}
					classLevel={slot.level}
					{...openChoiceLimits(choice, who, loaded.content)}
					spellLists={{ ...settings.spellLists, ...switchedLists }}
					onSpellList={(listId) => setSwitchedLists({ [slot.classId]: listId })}
				/>
				<Button label="Not taking this" variant="secondary" size="sm" disabled={busy} onPress={() => void run(() => turnDownChoice(characterId, slot.key, true))} testID="open-choice-turn-down" />
				<Hint>It stops counting, and can be brought back from the list.</Hint>
			</>
		);
	};

	return (
		<View style={[styles.backdrop, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]} testID="open-choices">
			<View style={[styles.card, { backgroundColor: t.background, borderColor: t.accent, width: Math.min(560, width - spacing.lg * 2) }]}>
				<View style={[styles.header, { backgroundColor: t.accent }]}>
					<View style={styles.grow}>
						<Text style={[styles.title, { color: t.surface, fontFamily: t.fontDisplay }]} accessibilityRole="header" testID="open-choices-title">
							{choice ? choiceTitle(choice.slot) : "Choices to make"}
						</Text>
						<Text style={[styles.subtitle, { color: t.surface }]}>{(choice ? from(choice) : (character?.name ?? "")).toUpperCase()}</Text>
					</View>
					<Touchable onPress={() => navigation.goBack()} disabled={busy} accessibilityLabel="Close" style={[styles.close, { borderColor: t.surface }]} testID="open-choices-close">
						<Text style={[styles.closeText, { color: t.surface }]}>✕</Text>
					</Touchable>
				</View>
				<ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
					{body()}
				</ScrollView>
				<View style={styles.footer}>
					{choice ? (
						<>
							<Button label="Back" variant="secondary" grow disabled={busy} onPress={toList} testID="open-choices-back" />
							<Button
								label="Save"
								grow
								disabled={busy || !pick || !content}
								onPress={() => void run(() => makeOpenChoice(characterId, choice.slot.key, pick!, content!, switchedLists))}
								testID="open-choices-save"
							/>
						</>
					) : (
						<Button label="Done" grow disabled={busy} onPress={() => navigation.goBack()} testID="open-choices-done" />
					)}
				</View>
			</View>
		</View>
	);
}

/**
 * A choice's key as a test id.
 *
 * @param c - The choice.
 * @returns The key with only letters, digits and dashes.
 */
function rowId(c: OpenChoice): string {
	return c.slot.key.replace(/[^a-zA-Z0-9-]+/g, "-");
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
	body: { padding: spacing.lg, gap: spacing.md },
	gap: { gap: spacing.sm },
	section: { fontSize: 17, marginTop: spacing.sm },
	row: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 1, borderRadius: radii.sm, padding: spacing.md },
	rowTitle: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	rowText: { fontFamily: FONTS.body, fontSize: 15 },
	footer: { flexDirection: "row", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
});
