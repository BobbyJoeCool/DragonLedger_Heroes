/**
 * The Character Builder's Abilities step (docs/UI_DESIGN.md, "Builder, Level
 * up and Import"): Standard array, Point buy, Roll 4d6 or Manual; six ability
 * frames with the final score, modifier and base + bonus; and the background
 * bonus, split +2 / +1 or +1 / +1 / +1.
 */

import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../../theme/tokens";
import { Button, ColorFrame, SegmentedControl, Stepper, type AbilityFrameKind } from "../../../components/ui";
import { DropZone, Draggable, Touchable } from "../../../components/gestures";
import { rollDie } from "../../../engine/dice";
import { abilityModifier } from "../../../engine/abilities";
import {
	ABILITIES,
	ABILITY_FULL,
	POINT_BUY_BUDGET,
	backgroundAbilities,
	bonusValid,
	defaultBonus,
	pointBuyCost,
	roll4d6,
	type BonusSplit,
} from "../../../engine/builder";
import { baseScores, poolOf, scoresWithBackground, POINT_BUY_START, DEFAULT_SCORES, type AbilityMethod } from "../WizardState";
import { backgroundFeatures } from "./BackgroundStep";
import { Hint, StepTitle, useWide, type StepProps } from "../builderUi";
import type { AbilityKey } from "../../../types/character";

/** The method tabs. */
const METHODS: { value: AbilityMethod; label: string }[] = [
	{ value: "standard", label: "Standard array" },
	{ value: "pointBuy", label: "Point buy" },
	{ value: "roll", label: "Roll 4d6" },
	{ value: "manual", label: "Manual" },
];

/**
 * A signed modifier ("+2", "−1").
 *
 * @param n - The modifier.
 * @returns The text.
 */
function signed(n: number): string {
	return n >= 0 ? `+${n}` : `−${-n}`;
}

/**
 * The builder's Abilities step.
 *
 * Side effects: picking calls `update`; Roll 4d6 rolls dice.
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function AbilityScoresStep({ state, update, content }: StepProps) {
	const t = useTheme();
	const wide = useWide();
	const [held, setHeld] = useState<number | null>(null);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId) ?? null;
	const allowed = background ? backgroundAbilities(backgroundFeatures(background, content)) : [];
	const base = baseScores(state);
	const final = scoresWithBackground(state);
	const pool = poolOf(state);
	const placed = new Set(Object.values(state.assigned));
	const usesPool = state.abilityMethod === "standard" || state.abilityMethod === "roll";
	const cost = pointBuyCost(state.baseAbilityScores);
	const frame = wide ? 96 : 84;

	/**
	 * Switches the method, keeping what fits.
	 *
	 * @param method - The new method.
	 */
	const setMethod = (method: AbilityMethod) => {
		if (method === state.abilityMethod) return;
		setHeld(null);
		update({
			abilityMethod: method,
			assigned: {},
			baseAbilityScores: method === "pointBuy" ? { ...POINT_BUY_START } : method === "manual" ? { ...DEFAULT_SCORES } : state.baseAbilityScores,
		});
	};

	/**
	 * Puts a pool value on an ability (swapping with whatever was there).
	 *
	 * @param index - The value's index in the pool.
	 * @param ability - The ability.
	 */
	const place = (index: number, ability: AbilityKey) => {
		const next = { ...state.assigned };
		const from = (Object.keys(next) as AbilityKey[]).find((a) => next[a] === index);
		const previous = next[ability];
		if (from) {
			if (previous !== undefined) next[from] = previous;
			else delete next[from];
		}
		next[ability] = index;
		update({ assigned: next });
		setHeld(null);
	};

	/**
	 * A frame tap: places the held value, or takes the ability's value off.
	 *
	 * @param ability - The ability tapped.
	 */
	const tapFrame = (ability: AbilityKey) => {
		if (!usesPool) return;
		if (held !== null) place(held, ability);
		else if (state.assigned[ability] !== undefined) {
			const next = { ...state.assigned };
			delete next[ability];
			update({ assigned: next });
		}
	};

	/** Rolls six scores with 4d6, dropping the lowest die each time. */
	const rollAll = () => {
		update({ rolled: ABILITIES.map(() => roll4d6(() => rollDie(6)).total), assigned: {} });
		setHeld(null);
	};

	/**
	 * Changes the bonus split, suggesting a bonus for it.
	 *
	 * @param split - The split.
	 */
	const setSplit = (split: BonusSplit) => update({ bonusSplit: split, bonus: defaultBonus(split, allowed) });

	/**
	 * Steps one ability's background bonus through 0 → +1 → +2 (+1 only for the three-way split).
	 *
	 * @param ability - The ability.
	 */
	const cycleBonus = (ability: AbilityKey) => {
		const top = state.bonusSplit === "twoOne" ? 2 : 1;
		const now = state.bonus[ability] ?? 0;
		const next = { ...state.bonus, [ability]: now >= top ? 0 : now + 1 };
		if (!next[ability]) delete next[ability];
		update({ bonus: next });
	};

	const bonusOk = bonusValid(state.bonus, state.bonusSplit, allowed);

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-abilities">
			<StepTitle
				title="Ability scores"
				right={<SegmentedControl options={METHODS} value={state.abilityMethod} onChange={setMethod} testID="builder-ability-method" />}
			/>
			<View style={styles.frames}>
				{ABILITIES.map((a) => {
					const bonus = state.bonus[a] ?? 0;
					const value = usesPool && state.assigned[a] === undefined ? null : final[a];
					return (
						<DropZone<number> key={a} id={`builder-ability-${a}`} onDrop={(index) => place(index, a)} accepts={() => usesPool} style={styles.cell}>
							{(over) => (
								<Touchable onPress={() => tapFrame(a)} accessibilityLabel={`${ABILITY_FULL[a]} ${value ?? "not set"}`} testID={`builder-ability-${a}`}>
									<Text style={[styles.abilityName, { color: t.accent, fontFamily: t.fontDisplay }]}>{ABILITY_FULL[a]}</Text>
									<ColorFrame kind={a.toLowerCase() as AbilityFrameKind} width={frame} dimmed={over}>
										<Text style={[styles.score, { color: t.ink, fontSize: frame / 3.4 }]} testID={`builder-ability-${a}-score`}>
											{value ?? "—"}
										</Text>
										<Text style={[styles.mod, { color: t.ink }]}>{value === null ? " " : signed(abilityModifier(value))}</Text>
									</ColorFrame>
									<Text style={[styles.under, { color: t.muted }]}>
										{value === null ? " " : bonus ? `${base[a]} +${bonus}` : `${base[a]}`}
									</Text>
								</Touchable>
							)}
						</DropZone>
					);
				})}
			</View>

			{usesPool ? (
				<View style={styles.poolBox}>
					{state.abilityMethod === "roll" ? (
						<Button label={state.rolled.length ? "Roll again" : "Roll 4d6 six times"} variant="secondary" size="sm" onPress={rollAll} testID="builder-roll" />
					) : null}
					{pool.length ? (
						<>
							<Hint>{placed.size === 6 ? "All placed. Tap a score to take it off." : "Tap a value, then an ability (or drag it onto one)."}</Hint>
							<View style={styles.pool}>
								{pool.map((v, i) => {
									const used = placed.has(i);
									return (
										<Draggable<number> key={i} payload={i} disabled={used} testID={`builder-value-drag-${i}`}>
											<Touchable
												onPress={() => setHeld(held === i ? null : i)}
												disabled={used}
												accessibilityLabel={`Value ${v}${used ? ", placed" : ""}`}
												style={[
													styles.value,
													{ borderColor: held === i ? t.accent : t.border, borderWidth: held === i ? 2 : 1, backgroundColor: t.surface, opacity: used ? 0.35 : 1 },
												]}
												testID={`builder-value-${i}`}
											>
												<Text style={[styles.valueText, { color: t.ink }]}>{v}</Text>
											</Touchable>
										</Draggable>
									);
								})}
							</View>
						</>
					) : null}
				</View>
			) : state.abilityMethod === "pointBuy" ? (
				<View style={styles.steppers}>
					<Hint testID="builder-points-left">
						{cost === null ? "Scores must be 8 to 15." : `${POINT_BUY_BUDGET} points, ${POINT_BUY_BUDGET - cost} left`}
					</Hint>
					{ABILITIES.map((a) => (
						<View key={a} style={styles.stepRow}>
							<Text style={[styles.stepLabel, { color: t.ink }]}>{ABILITY_FULL[a]}</Text>
							<Stepper
								value={state.baseAbilityScores[a]}
								min={8}
								max={15}
								size="sm"
								onChange={(n) => {
									const next = { ...state.baseAbilityScores, [a]: n };
									const c = pointBuyCost(next);
									if (c !== null && c <= POINT_BUY_BUDGET) update({ baseAbilityScores: next });
								}}
								accessibilityLabel={ABILITY_FULL[a]}
								testID={`builder-point-${a}`}
							/>
						</View>
					))}
				</View>
			) : (
				<View style={styles.steppers}>
					<Hint>Type any scores (1 to 30), before the background bonus.</Hint>
					<View style={styles.manual}>
						{ABILITIES.map((a) => (
							<View key={a} style={styles.manualCell}>
								<Text style={[styles.stepLabel, { color: t.ink }]}>{a}</Text>
								<TextInput
									value={String(state.baseAbilityScores[a])}
									onChangeText={(text) => {
										const n = parseInt(text.replace(/[^0-9]/g, ""), 10);
										update({ baseAbilityScores: { ...state.baseAbilityScores, [a]: Number.isFinite(n) ? Math.min(30, n) : 0 } });
									}}
									keyboardType="number-pad"
									style={[styles.manualInput, { borderColor: t.border, color: t.ink, backgroundColor: t.surface }]}
									accessibilityLabel={`${ABILITY_FULL[a]} score`}
									testID={`builder-manual-${a}`}
								/>
							</View>
						))}
					</View>
				</View>
			)}

			<View style={[wide && styles.bottomRow]}>
				<View style={[styles.bonusBox, { borderColor: t.accent, backgroundColor: t.surface }, wide && styles.grow]} testID="builder-bonus">
					<Text style={[styles.boxTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>Background bonus{background ? ` · ${background.name}` : ""}</Text>
					<Text style={[styles.boxText, { color: t.muted }]}>
						{background
							? allowed.length
								? `${background.name} raises ${allowed.map((a) => ABILITY_FULL[a]).join(", ")}`
								: `${background.name} doesn't list its abilities: raise any.`
							: "Pick a background first."}
					</Text>
					<SegmentedControl
						grow
						options={[
							{ value: "twoOne", label: "+2 / +1" },
							{ value: "oneOneOne", label: "+1 / +1 / +1" },
						]}
						value={state.bonusSplit}
						onChange={setSplit}
						testID="builder-bonus-split"
					/>
					<View style={styles.bonusChips}>
						{(allowed.length ? allowed : ABILITIES).map((a) => {
							const b = state.bonus[a] ?? 0;
							return (
								<Touchable
									key={a}
									onPress={() => cycleBonus(a)}
									accessibilityLabel={`${ABILITY_FULL[a]} bonus ${b ? `+${b}` : "none"}`}
									style={[styles.bonusChip, { borderColor: b ? t.accent : t.border, backgroundColor: b ? t.accent : "transparent" }]}
									testID={`builder-bonus-${a}`}
								>
									<Text style={[styles.bonusText, { color: b ? t.surface : t.ink }]}>
										{b ? `+${b} ` : ""}
										{ABILITY_FULL[a]}
									</Text>
								</Touchable>
							);
						})}
					</View>
					{!bonusOk ? (
						<Text style={[styles.boxText, { color: t.danger }]} testID="builder-bonus-error">
							{state.bonusSplit === "twoOne" ? "Give +2 to one ability and +1 to another." : "Give +1 to three different abilities."}
						</Text>
					) : null}
				</View>
				{state.classes.some((c) => c.level >= 4) ? (
					<View style={[styles.noteBox, { borderColor: t.border, backgroundColor: t.surface }, wide && styles.grow]}>
						<Text style={[styles.boxTitle, { color: t.ink, fontFamily: t.fontDisplay }]}>Ability Score Improvements</Text>
						<Text style={[styles.boxText, { color: t.muted }]}>
							Each Ability Score Improvement from the starting level is chosen in the Details step, or taken as a feat. Scores above already include the
							background.
						</Text>
					</View>
				) : null}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
	frames: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", gap: spacing.sm },
	cell: { alignItems: "center", minWidth: 100 },
	abilityName: { fontSize: 15, textAlign: "center" },
	score: { fontFamily: FONTS.bodyBold },
	mod: { fontFamily: FONTS.bodySemiBold, fontSize: 14, marginTop: -4 },
	under: { fontFamily: FONTS.body, fontSize: 13, textAlign: "center" },
	poolBox: { alignItems: "center", gap: 6, marginVertical: spacing.md },
	pool: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "center" },
	value: { width: 48, height: 40, borderRadius: radii.sm, alignItems: "center", justifyContent: "center" },
	valueText: { fontFamily: FONTS.bodyBold, fontSize: 18 },
	steppers: { gap: 6, marginVertical: spacing.md, alignSelf: "center", width: "100%", maxWidth: 420 },
	stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	stepLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	manual: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "center" },
	manualCell: { alignItems: "center", gap: 4 },
	manualInput: { borderWidth: 1, borderRadius: radii.sm, width: 56, textAlign: "center", fontFamily: FONTS.bodyBold, fontSize: 18, paddingVertical: 6 },
	bottomRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
	grow: { flex: 1 },
	bonusBox: { borderWidth: 1.5, borderRadius: radii.sm, padding: spacing.md, gap: 8, marginTop: spacing.md },
	noteBox: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.md, gap: 6, marginTop: spacing.md },
	boxTitle: { fontSize: 16 },
	boxText: { fontFamily: FONTS.body, fontSize: 14 },
	bonusChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	bonusChip: { borderWidth: 1.5, borderRadius: radii.full, paddingHorizontal: 12, paddingVertical: 5 },
	bonusText: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
});
