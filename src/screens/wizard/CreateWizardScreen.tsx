/**
 * The Character Builder (docs/UI_DESIGN.md, "Builder, Level up and Import"):
 * full screen, seven steps with a labeled progress bar, a draft saved
 * automatically as it changes, and any reached step reopenable without losing
 * later ones.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, spacing } from "../../theme/tokens";
import { Button, usePopup } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { PopupText } from "../../components/rolls/RollViews";
import { useCharacterStore } from "../../store/characterStore";
import { backgroundAbilities } from "../../engine/builder";
import { activeChoices, createDraft, defaultPackages, DraftAlreadyFinished, draftContentIds, DraftContentMissing, DraftIncomplete, finishDraft, loadBuilderContent, loadDraft, saveDraft, withSpellbookChoices, type BuilderContent } from "../../data/builder";
import { useEntitlementStore } from "../../store/entitlementStore";
import { useSettingsStore } from "../../store/settingsStore";
import { canCreateCharacter } from "../../purchases/entitlements";
import { abilitiesDone, initialWizardState, WIZARD_STEPS, type WizardState } from "./WizardState";
import { ClassStep } from "./steps/ClassStep";
import { BackgroundStep, backgroundFeatures } from "./steps/BackgroundStep";
import { RaceStep } from "./steps/RaceStep";
import { AbilityScoresStep } from "./steps/AbilityScoresStep";
import { EquipmentStep } from "./steps/EquipmentStep";
import { DetailsStep } from "./steps/DetailsStep";
import { ReviewStep, reviewRows } from "./steps/ReviewStep";
import type { RootStackProps } from "../../navigation/types";
import { PopupProvider } from "../../components/ui/Popup";

/** How long after a change the draft is saved. */
const SAVE_DELAY_MS = 400;

/**
 * Whether a step's required pick is made, so Next can move on.
 *
 * @param step - The step index.
 * @param state - The draft.
 * @param content - The builder content.
 * @returns True when Next is allowed.
 */
export function stepReady(step: number, state: WizardState, content: BuilderContent): boolean {
	switch (step) {
		case 0:
			return state.classes.length > 0;
		case 1:
			return !!state.backgroundId;
		case 2:
			return !!state.raceId;
		case 3: {
			const bg = content.backgrounds.find((b) => b.id === state.backgroundId);
			return abilitiesDone(state, bg ? backgroundAbilities(backgroundFeatures(bg, content)) : []);
		}
		default:
			return true;
	}
}

/**
 * The labeled progress bar: numbered circles joined by a line, ✓ for finished steps; reached steps can be tapped.
 * Cells shrink to fit the screen's width, so all seven fit on a portrait phone.
 *
 * @param props.step - The step shown.
 * @param props.reached - The furthest step reached.
 * @param props.onPick - Opens a step.
 * @returns The bar.
 */
function ProgressBar({ step, reached, onPick }: { step: number; reached: number; onPick: (step: number) => void }) {
	const t = useTheme();
	const { width } = useWindowDimensions();
	// Seven cells and six short lines across the screen: narrower cells on phones, 58 at most.
	const cell = Math.max(40, Math.min(58, Math.floor((width - spacing.md * 2 - (WIZARD_STEPS.length - 1) * 4) / WIZARD_STEPS.length)));
	return (
		<View style={[styles.progress, { backgroundColor: t.card, borderBottomColor: t.border }]} accessibilityRole="tablist">
			{WIZARD_STEPS.map((name, i) => {
				const done = i < reached || (i < step && i <= reached);
				const current = i === step;
				return (
					<React.Fragment key={name}>
						{i > 0 ? <View style={[styles.line, { backgroundColor: i <= reached ? t.accent : t.border }]} /> : null}
						<Touchable
							onPress={() => onPick(i)}
							disabled={i > reached}
							accessibilityRole="tab"
							accessibilityState={{ selected: current }}
							accessibilityLabel={`Step ${i + 1}, ${name}${done ? ", done" : ""}`}
							style={[styles.stepCell, { width: cell }]}
							testID={`builder-progress-${i}`}
						>
							<View
								style={[
									styles.circle,
									{ borderColor: i <= reached ? t.accent : t.border, backgroundColor: done && !current ? t.accent : t.surface, borderWidth: current ? 2.5 : 1.5 },
								]}
							>
								<Text style={[styles.circleText, { color: done && !current ? t.surface : current ? t.accent : t.muted }]}>{done && !current ? "✓" : i + 1}</Text>
							</View>
							<Text style={[styles.stepName, { color: current ? t.accent : t.muted, fontFamily: current ? FONTS.bodyBold : FONTS.body }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
								{name}
							</Text>
						</Touchable>
					</React.Fragment>
				);
			})}
		</View>
	);
}

/**
 * The Character Builder, with its own popup host. The screen is presented as a
 * native modal on iOS, which covers the app-wide popup host, so its dialogs
 * render here, inside it.
 *
 * @param props - The navigation props.
 * @returns The screen.
 */
export function CreateWizardScreen(props: RootStackProps<"CreateWizard">) {
	return (
		<PopupProvider>
			<CreateWizardScreenBody {...props} />
		</PopupProvider>
	);
}

/**
 * The Character Builder's steps, progress bar and footer.
 *
 * Side effects: reads content and any draft; each change saves the draft (creating the draft
 * character the first time); Create character writes the character and opens its sheet;
 * Discard deletes the draft.
 *
 * @param props.navigation - The root stack navigation.
 * @param props.route - Route params; `characterId` resumes a draft.
 * @returns The screen.
 */
function CreateWizardScreenBody({ navigation, route }: RootStackProps<"CreateWizard">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const popup = usePopup();
	const [content, setContent] = useState<BuilderContent | null>(null);
	const [state, setState] = useState<WizardState>(initialWizardState);
	const [loadFailed, setLoadFailed] = useState(false);
	// Bumped by Try again to read the content once more.
	const [attempt, setAttempt] = useState(0);
	const [busy, setBusy] = useState(false);
	// The same as `busy`, for callbacks that must see it at once: while the character is
	// being created, nothing may change, save or discard the draft.
	const creating = useRef(false);
	const idRef = useRef<string | null>(route.params?.characterId ?? null);
	const saving = useRef<Promise<void>>(Promise.resolve());
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const latest = useRef<WizardState>(state);
	const dirty = useRef(false);
	// Whether the last draft save failed (it is retried with the next save).
	const saveFailed = useRef(false);
	// Whether a draft save is being written now.
	const writing = useRef(false);

	useEffect(() => {
		let live = true;
		const id = route.params?.characterId;
		setLoadFailed(false);
		// The draft first: content it uses loads even when its source has been switched off since.
		(id ? loadDraft(id) : Promise.resolve(initialWizardState()))
			.then(async (draft) => [await loadBuilderContent(draftContentIds(draft)), draft] as const)
			.then(([c, saved]) => {
				if (!live) return;
				const draft = withSpellbookChoices(saved, c);
				setContent(c);
				setState(draft);
				latest.current = draft;
			})
			.catch(() => {
				// Not an empty builder: changing anything there would save over the draft that didn't load.
				if (live) setLoadFailed(true);
			});
		return () => {
			live = false;
		};
	}, [route.params?.characterId, attempt]);

	/**
	 * Saves the latest draft now (after any save in progress), creating the draft character the first time.
	 *
	 * Side effect: writes the characters row (inserting it the first time) and refreshes Home's list.
	 *
	 * @returns Resolves when saved.
	 */
	const flush = useCallback((): Promise<void> => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
		if (!dirty.current) return saving.current;
		dirty.current = false;
		const snapshot = latest.current;
		writing.current = true;
		saving.current = saving.current
			.then(async () => {
				if (idRef.current) await saveDraft(idRef.current, snapshot);
				else idRef.current = await createDraft(snapshot);
				saveFailed.current = false;
				// Home's list is a nicety: the draft is saved either way.
				await useCharacterStore.getState().loadCharacterList().catch(() => undefined);
			})
			.catch(() => {
				saveFailed.current = true;
				dirty.current = true;
			})
			.finally(() => {
				writing.current = false;
			});
		return saving.current;
	}, []);

	useEffect(() => () => void flush(), [flush]);

	/**
	 * Changes the draft and saves it shortly after.
	 *
	 * @param patch - The fields to change.
	 */
	const update = useCallback(
		(patch: Partial<WizardState>) => {
			if (creating.current) return;
			setState((prev) => {
				const next = { ...prev, ...patch };
				// A lower level or a removed class drops the picks it brought, and a new class,
				// subclass or background can rule out a weapon, spell or feat picked before.
				// The new class or background brings its own starting equipment (package A until picked).
				if ((patch.classes || patch.backgroundId) && content) {
					next.choices = activeChoices(next, content);
					Object.assign(next, defaultPackages(next, content));
				}
				latest.current = next;
				return next;
			});
			dirty.current = true;
			if (timer.current) clearTimeout(timer.current);
			timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
		},
		[flush, content],
	);

	/**
	 * Opens a step, remembering how far the builder has got.
	 *
	 * @param step - The step.
	 */
	const go = useCallback((step: number) => update({ step, reached: Math.max(latest.current.reached, step) }), [update]);

	const rows = useMemo(() => (content ? reviewRows(state, content) : []), [state, content]);
	const missing = rows.filter((r) => r.missing);

	/** Saves the draft and closes the builder; when the save fails, says so and stays open. */
	const saveAndClose = async () => {
		if (creating.current) return;
		await flush();
		if (saveFailed.current) {
			popup.open({
				title: "Couldn't save the draft",
				testID: "builder-save-error",
				children: <PopupText>Your picks are still here. Try again, or keep going and save later.</PopupText>,
				actions: [{ label: "OK" }],
			});
			return;
		}
		navigation.goBack();
	};

	/** Closes the builder, asking whether to keep a draft that has picks. */
	const cancel = () => {
		if (creating.current) return;
		// A first save still being written is about to be a draft, so it asks too.
		if (!idRef.current && !dirty.current && !writing.current) {
			navigation.goBack();
			return;
		}
		popup.open({
			title: "Keep this draft?",
			subtitle: state.name.trim() || "New character",
			testID: "builder-cancel",
			children: <PopupText>A kept draft waits on Home; tap its card to carry on.</PopupText>,
			actions: [
				{
					label: "Discard",
					variant: "secondary",
					onPress: () => {
						void (async () => {
							if (timer.current) clearTimeout(timer.current);
							dirty.current = false;
							await saving.current;
							if (idRef.current) await useCharacterStore.getState().deleteCharacter(idRef.current, { onlyDraft: true }).catch(() => undefined);
							navigation.goBack();
						})();
					},
				},
				{ label: "Keep draft", onPress: () => void saveAndClose() },
			],
		});
	};

	/** Writes the character and opens its sheet. */
	const create = async () => {
		if (!content || creating.current) return;
		if (!state.name.trim()) {
			popup.open({ title: "Name needed", testID: "builder-name-needed", children: <PopupText>Give the character a name first.</PopupText>, actions: [{ label: "OK" }] });
			return;
		}
		// Drafts don't count toward the free tier's cap, so finishing one is where it's checked.
		const others = useCharacterStore.getState().characters.filter((c) => !c.isDraft && c.id !== idRef.current);
		const capOverride = useSettingsStore.getState().settings?.characterCapOverride ?? null;
		if (!canCreateCharacter(useEntitlementStore.getState().purchaseState, others.length, capOverride)) {
			popup.open({
				title: "Character limit",
				testID: "builder-character-limit",
				children: <PopupText>Upgrade to Adventurer to create more than 3 characters. This one stays a draft on Home.</PopupText>,
				actions: [{ label: "OK" }],
			});
			return;
		}
		creating.current = true;
		setBusy(true);
		let finished = false;
		try {
			dirty.current = true;
			await flush();
			if (!idRef.current || saveFailed.current) throw new Error("The draft couldn't be saved.");
			await finishDraft(idRef.current, latest.current, content);
			finished = true;
		} catch (e) {
			if (e instanceof DraftAlreadyFinished) finished = true;
			else {
				creating.current = false;
				setBusy(false);
				const text =
					e instanceof DraftIncomplete
						? `The ${WIZARD_STEPS[e.step]} step isn't finished. Go back to it, then create the character.`
						: e instanceof DraftContentMissing
							? "Some of its content isn't available: its source may be switched off in Settings → Content sources. It's kept as a draft."
							: "Something went wrong saving. Your picks are kept as a draft; try again.";
				popup.open({ title: "Couldn't create the character", testID: "builder-create-error", children: <PopupText>{text}</PopupText>, actions: [{ label: "OK" }] });
			}
		}
		if (!finished || !idRef.current) return;
		// The character is saved; a failed list refresh mustn't offer to create it again.
		await useCharacterStore.getState().loadCharacterList().catch(() => undefined);
		navigation.replace("CharacterSheet", { characterId: idRef.current });
	};

	if (!content && loadFailed) {
		return (
			<View style={[styles.screen, styles.center, styles.failed, { backgroundColor: t.background }]} testID="builder-load-error">
				<Text style={[styles.failedText, { color: t.ink }]}>The builder couldn't load. Any draft is still saved.</Text>
				<Button label="Try again" onPress={() => setAttempt((n) => n + 1)} testID="builder-load-retry" />
				<Button label="Close" variant="secondary" onPress={() => navigation.goBack()} testID="builder-load-close" />
			</View>
		);
	}
	if (!content) {
		return (
			<View style={[styles.screen, styles.center, { backgroundColor: t.background }]} testID="builder-loading">
				<ActivityIndicator color={t.accent} />
			</View>
		);
	}

	const step = state.step;
	const ready = stepReady(step, state, content);
	const last = step === WIZARD_STEPS.length - 1;
	const props = { state, update, content };
	const body = [
		<ClassStep key="class" {...props} />,
		<BackgroundStep key="bg" {...props} />,
		<RaceStep key="species" {...props} />,
		<AbilityScoresStep key="abilities" {...props} />,
		<EquipmentStep key="equipment" {...props} />,
		<DetailsStep key="details" {...props} />,
		<ReviewStep key="review" {...props} onEdit={go} />,
	][step];
	const hint = last
		? missing.length
			? `${missing.length === 1 ? "1 thing" : `${missing.length} things`} left: ${missing[0].missing!.toLowerCase()}${missing.length > 1 ? "…" : ""}`
			: "Ready to create"
		: step === 0
			? "Starting above level 1 fills in levels, HP and features in one go"
			: "Saved automatically as a draft";

	return (
		<View style={[styles.screen, { backgroundColor: t.background }]} testID="builder">
			<View style={[styles.topBar, { backgroundColor: t.chrome, paddingTop: insets.top + 6, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
				<Touchable onPress={cancel} disabled={busy} accessibilityLabel="Cancel" hitSlop={8} testID="builder-cancel-button">
					<Text style={[styles.topText, { color: t.chromeInk }]}>✕ Cancel</Text>
				</Touchable>
				<Text style={[styles.topTitle, { color: t.chromeInk, fontFamily: t.fontDisplay }]} accessibilityRole="header">
					New character
				</Text>
				<Button label="Save draft" size="sm" variant="secondary" disabled={busy} onPress={() => void saveAndClose()} testID="builder-save-draft" />
			</View>
			<ProgressBar step={step} reached={state.reached} onPick={go} />
			<View style={styles.body} pointerEvents={busy ? "none" : "auto"}>
				{body}
			</View>
			<View style={[styles.footer, { borderTopColor: t.border, backgroundColor: t.card, paddingBottom: insets.bottom + 10 }]}>
				<View style={styles.footerSide}>
					{step > 0 ? <Button label={`← ${WIZARD_STEPS[step - 1]}`} variant="secondary" size="sm" disabled={busy} onPress={() => go(step - 1)} testID="builder-back" /> : null}
				</View>
				<Text style={[styles.hint, { color: t.muted }]} numberOfLines={2} testID="builder-hint">
					{hint}
				</Text>
				<View style={[styles.footerSide, styles.right]}>
					{last ? (
						<Button label="Create character →" size="sm" disabled={busy || !state.classes.length} onPress={() => void create()} testID="builder-create" />
					) : (
						<Button label={`${WIZARD_STEPS[step + 1]} →`} size="sm" disabled={!ready} onPress={() => go(step + 1)} testID="builder-next" />
					)}
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	screen: { flex: 1 },
	center: { alignItems: "center", justifyContent: "center" },
	failed: { padding: spacing.xl, gap: spacing.md },
	failedText: { fontFamily: FONTS.body, fontSize: 17, textAlign: "center" },
	topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8, gap: spacing.md },
	topText: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	topTitle: { fontSize: 20, flex: 1, textAlign: "center" },
	progress: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	line: { flex: 1, height: 2, marginTop: 13, minWidth: 4 },
	stepCell: { alignItems: "center" },
	circle: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
	circleText: { fontFamily: FONTS.bodyBold, fontSize: 14 },
	stepName: { fontSize: 12, marginTop: 2 },
	body: { flex: 1 },
	footer: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
	footerSide: { minWidth: 110 },
	right: { alignItems: "flex-end" },
	hint: { flex: 1, textAlign: "center", fontFamily: FONTS.bodyItalic, fontSize: 14 },
});
