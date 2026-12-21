/**
 * The Character Builder (docs/UI_DESIGN.md, "Builder, Level up and Import"):
 * full screen, seven steps with a labeled progress bar, a draft saved
 * automatically as it changes, and any reached step reopenable without losing
 * later ones.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, spacing } from "../../theme/tokens";
import { Button, usePopup } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { PopupText } from "../../components/rolls/RollViews";
import { useCharacterStore } from "../../store/characterStore";
import { backgroundAbilities } from "../../engine/builder";
import { createDraft, finishDraft, loadBuilderContent, loadDraft, saveDraft, type BuilderContent } from "../../data/builder";
import { abilitiesDone, initialWizardState, WIZARD_STEPS, type WizardState } from "./WizardState";
import { ClassStep } from "./steps/ClassStep";
import { BackgroundStep, backgroundFeatures } from "./steps/BackgroundStep";
import { RaceStep } from "./steps/RaceStep";
import { AbilityScoresStep } from "./steps/AbilityScoresStep";
import { EquipmentStep } from "./steps/EquipmentStep";
import { DetailsStep } from "./steps/DetailsStep";
import { ReviewStep, reviewRows } from "./steps/ReviewStep";
import type { RootStackProps } from "../../navigation/types";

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
 *
 * @param props.step - The step shown.
 * @param props.reached - The furthest step reached.
 * @param props.onPick - Opens a step.
 * @returns The bar.
 */
function ProgressBar({ step, reached, onPick }: { step: number; reached: number; onPick: (step: number) => void }) {
	const t = useTheme();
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
							style={styles.stepCell}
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
							<Text style={[styles.stepName, { color: current ? t.accent : t.muted, fontFamily: current ? FONTS.bodyBold : FONTS.body }]} numberOfLines={1}>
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
 * The Character Builder screen.
 *
 * Side effects: reads content and any draft; each change saves the draft (creating the draft
 * character the first time); Create character writes the character and opens its sheet;
 * Discard deletes the draft.
 *
 * @param props.navigation - The root stack navigation.
 * @param props.route - Route params; `characterId` resumes a draft.
 * @returns The screen.
 */
export function CreateWizardScreen({ navigation, route }: RootStackProps<"CreateWizard">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const popup = usePopup();
	const [content, setContent] = useState<BuilderContent | null>(null);
	const [state, setState] = useState<WizardState>(initialWizardState);
	const [busy, setBusy] = useState(false);
	const idRef = useRef<string | null>(route.params?.characterId ?? null);
	const saving = useRef<Promise<void>>(Promise.resolve());
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const latest = useRef<WizardState>(state);
	const dirty = useRef(false);

	useEffect(() => {
		let live = true;
		const id = route.params?.characterId;
		Promise.all([loadBuilderContent(), id ? loadDraft(id) : Promise.resolve(initialWizardState())])
			.then(([c, draft]) => {
				if (!live) return;
				setContent(c);
				setState(draft);
				latest.current = draft;
			})
			.catch(() => {
				if (live) setContent({ classes: [], subclasses: [], races: [], backgrounds: [], feats: [], features: {}, spells: [], items: [], totals: { classes: 0, races: 0, backgrounds: 0 } });
			});
		return () => {
			live = false;
		};
	}, [route.params?.characterId]);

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
		saving.current = saving.current
			.then(async () => {
				if (idRef.current) await saveDraft(idRef.current, snapshot);
				else idRef.current = await createDraft(snapshot);
				await useCharacterStore.getState().loadCharacterList();
			})
			.catch(() => {
				dirty.current = true;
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
			setState((prev) => {
				const next = { ...prev, ...patch };
				latest.current = next;
				return next;
			});
			dirty.current = true;
			if (timer.current) clearTimeout(timer.current);
			timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
		},
		[flush],
	);

	/**
	 * Opens a step, remembering how far the builder has got.
	 *
	 * @param step - The step.
	 */
	const go = useCallback((step: number) => update({ step, reached: Math.max(latest.current.reached, step) }), [update]);

	const rows = useMemo(() => (content ? reviewRows(state, content) : []), [state, content]);
	const missing = rows.filter((r) => r.missing);

	/** Saves the draft and closes the builder. */
	const saveAndClose = async () => {
		await flush();
		navigation.goBack();
	};

	/** Closes the builder, asking whether to keep a draft that has picks. */
	const cancel = () => {
		if (!idRef.current && !dirty.current) {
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
							if (idRef.current) await useCharacterStore.getState().deleteCharacter(idRef.current).catch(() => undefined);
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
		if (!content || busy) return;
		if (!state.name.trim()) {
			popup.open({ title: "Name needed", testID: "builder-name-needed", children: <PopupText>Give the character a name first.</PopupText>, actions: [{ label: "OK" }] });
			return;
		}
		setBusy(true);
		try {
			dirty.current = true;
			await flush();
			if (!idRef.current) throw new Error("The draft couldn't be saved.");
			await finishDraft(idRef.current, latest.current, content);
			await useCharacterStore.getState().loadCharacterList();
			navigation.replace("CharacterSheet", { characterId: idRef.current });
		} catch {
			setBusy(false);
			popup.open({ title: "Couldn't create the character", testID: "builder-create-error", children: <PopupText>Something went wrong saving. Your picks are kept as a draft; try again.</PopupText>, actions: [{ label: "OK" }] });
		}
	};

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
				<Touchable onPress={cancel} accessibilityLabel="Cancel" hitSlop={8} testID="builder-cancel-button">
					<Text style={[styles.topText, { color: t.chromeInk }]}>✕ Cancel</Text>
				</Touchable>
				<Text style={[styles.topTitle, { color: t.chromeInk, fontFamily: t.fontDisplay }]} accessibilityRole="header">
					New character
				</Text>
				<Button label="Save draft" size="sm" variant="secondary" onPress={() => void saveAndClose()} testID="builder-save-draft" />
			</View>
			<ProgressBar step={step} reached={state.reached} onPick={go} />
			<View style={styles.body}>{body}</View>
			<View style={[styles.footer, { borderTopColor: t.border, backgroundColor: t.card, paddingBottom: insets.bottom + 10 }]}>
				<View style={styles.footerSide}>
					{step > 0 ? <Button label={`← ${WIZARD_STEPS[step - 1]}`} variant="secondary" size="sm" onPress={() => go(step - 1)} testID="builder-back" /> : null}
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
	topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8, gap: spacing.md },
	topText: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	topTitle: { fontSize: 20, flex: 1, textAlign: "center" },
	progress: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	line: { flex: 1, height: 2, marginTop: 13, minWidth: 4 },
	stepCell: { alignItems: "center", width: 58 },
	circle: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
	circleText: { fontFamily: FONTS.bodyBold, fontSize: 14 },
	stepName: { fontSize: 12, marginTop: 2 },
	body: { flex: 1 },
	footer: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
	footerSide: { minWidth: 110 },
	right: { alignItems: "flex-end" },
	hint: { flex: 1, textAlign: "center", fontFamily: FONTS.bodyItalic, fontSize: 14 },
});
