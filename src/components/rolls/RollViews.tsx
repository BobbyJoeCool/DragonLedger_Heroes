/**
 * The pieces roll popups are made of (docs/designs, board 20): dice faces,
 * the d20 and damage result layouts, and the bonus breakdown table.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Touchable } from "../gestures";
import { Button } from "../ui/Button";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import type { EffectSource } from "../../engine/mechanicalEffects";
import { signed, situationLabel, type AdvantageSituation, type BonusPart, type D20TestResult, type DamageResult } from "../../engine/rolls";

/**
 * One die's face: a small framed number.
 *
 * @param props.value - The number rolled.
 * @param props.struck - The die doesn't count (the unused d20 of advantage); shown faded and struck through.
 * @param props.maxed - The die was set to its maximum (Max dice + roll); shown filled.
 * @param props.testID - Test id.
 * @returns The die.
 */
export function DieFace({
	value,
	struck = false,
	maxed = false,
	testID,
}: {
	value: number;
	struck?: boolean;
	maxed?: boolean;
	testID?: string;
}) {
	const t = useTheme();
	return (
		<View
			testID={testID}
			accessibilityLabel={`${value}${struck ? ", not used" : ""}${maxed ? ", maximum" : ""}`}
			style={[
				styles.die,
				{ borderColor: struck ? t.border : t.accent, backgroundColor: maxed ? t.accent : t.surface },
				struck && styles.struckDie,
			]}
		>
			<Text
				style={[
					styles.dieText,
					{ color: maxed ? t.surface : struck ? t.muted : t.ink },
					struck && styles.struckText,
				]}
			>
				{value}
			</Text>
		</View>
	);
}

/**
 * The body of a d20 roll popup: optional reason line, formula, dice, big total and breakdown.
 *
 * @param props.result - The roll.
 * @param props.testID - Test id prefix.
 * @param props.reason - The automatic advantage sentence, when there is one.
 * @param props.fails - What makes the save fail whatever was rolled.
 * @returns The result layout.
 */
export function D20ResultView({ result, reason, fails = [], testID }: { result: D20TestResult; reason: string | null; fails?: string[]; testID?: string }) {
	const t = useTheme();
	const bonus = result.bonus === 0 ? "" : result.bonus > 0 ? ` + ${result.bonus}` : ` − ${Math.abs(result.bonus)}`;
	const formula =
		result.advantage === null
			? `1d20${bonus}`
			: `2d20, keep ${result.advantage === "advantage" ? "higher" : "lower"},${bonus.replace(/^ /, " ")}`;
	return (
		<View style={styles.result}>
			{reason ? (
				<View testID={testID ? `${testID}-reason` : undefined} style={[styles.reason, { borderColor: t.border, backgroundColor: t.surface }]}>
					<Text style={[styles.reasonText, { color: t.ink }]}>{reason}</Text>
				</View>
			) : null}
			{fails.length ? (
				<View testID={testID ? `${testID}-fails` : undefined} style={[styles.reason, { borderColor: t.danger, backgroundColor: t.surface }]}>
					<Text style={[styles.reasonText, { color: t.danger }]}>{`Fails automatically: ${fails.join(", ")}`}</Text>
				</View>
			) : null}
			<Text style={[styles.formula, { color: t.muted }]}>{formula}</Text>
			<View style={styles.diceRow}>
				{result.dice.map((d, i) => (
					<DieFace key={i} value={d} struck={result.dice.length > 1 && i !== result.keptIndex} testID={testID ? `${testID}-die-${i}` : undefined} />
				))}
			</View>
			<Text testID={testID ? `${testID}-total` : undefined} style={[styles.total, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{result.total}
			</Text>
			<Text style={[styles.formula, { color: t.muted }]}>
				({result.natural}){bonus}
				{result.isNat20 ? " · natural 20" : result.isNat1 ? " · natural 1" : ""}
			</Text>
			<BonusDiceLines parts={result.parts} testID={testID ? `${testID}-bonus-dice` : undefined} />
		</View>
	);
}

/**
 * The situations that would change a roll, each with a button that adds it or
 * takes it back: "Against spells: Advantage", under what gives it.
 *
 * @param props.situations - The situations.
 * @param props.picked - The keys of the ones that count.
 * @param props.onToggle - Adds a situation or takes it back.
 * @param props.testID - Test id prefix.
 * @returns The buttons, or nothing when there are none.
 */
export function Situations({ situations, picked, onToggle, testID }: { situations: AdvantageSituation[]; picked: readonly string[]; onToggle: (key: string) => void; testID: string }) {
	const t = useTheme();
	return (
		<>
			{situations.map((s, i) => {
				const on = picked.includes(s.key);
				return (
					<View key={s.key} style={styles.situation}>
						<Text style={[styles.formula, { color: t.muted }]}>{on ? `${s.reason} · counted, tap to take it back` : s.reason}</Text>
						<Button label={situationLabel(s)} variant={on ? "primary" : "secondary"} onPress={() => onToggle(s.key)} testID={`${testID}-situation-${i}`} />
					</View>
				);
			})}
		</>
	);
}

/**
 * What each die rolled along with a d20 came to, by name: "Bless (1d4): +3".
 *
 * @param props.parts - The roll's bonus parts; the ones with fixed amounts are left out.
 * @param props.testID - Test id.
 * @returns The lines, or nothing when no dice were rolled along.
 */
export function BonusDiceLines({ parts, testID }: { parts: BonusPart[]; testID?: string }) {
	const t = useTheme();
	const rolled = parts.filter((p) => p.dice);
	if (!rolled.length) return null;
	return (
		<Text testID={testID} style={[styles.formula, { color: t.ink }]}>
			{rolled.map((p) => `${p.label}: ${signed(p.amount)}`).join(" · ")}
		</Text>
	);
}

/**
 * The body of a damage roll popup: formula, dice (maxed ones filled), big total and breakdown.
 *
 * @param props.result - The damage roll.
 * @param props.testID - Test id prefix.
 * @returns The result layout.
 */
export function DamageResultView({ result, testID }: { result: DamageResult; testID?: string }) {
	const t = useTheme();
	return (
		<View style={styles.result}>
			<Text style={[styles.formula, { color: t.muted }]}>{result.formula}</Text>
			<View style={styles.diceRow}>
				{result.dice.map((d, i) => (
					<DieFace key={i} value={d.value} maxed={d.maxed} testID={testID ? `${testID}-die-${i}` : undefined} />
				))}
			</View>
			<Text testID={testID ? `${testID}-total` : undefined} style={[styles.total, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{result.total}
			</Text>
			<Text style={[styles.formula, { color: t.muted }]}>{result.breakdown}</Text>
		</View>
	);
}

/**
 * A table of bonus parts with a bold total row, as in "Where the number comes from".
 *
 * @param props.parts - The parts, one row each.
 * @param props.totalLabel - Label of the total row ("Attack bonus").
 * @param props.total - The total; defaults to the parts' sum.
 * @param props.unsigned - Show amounts without + signs (for AC, speed).
 * @param props.onSource - Opens the feature or item a line comes from; lines that have one can then be tapped.
 * @param props.testID - Test id; a line that can be tapped gets `${testID}-source-${index}`.
 * @returns The table.
 */
export function BreakdownTable({
	parts,
	totalLabel,
	total,
	unsigned = false,
	onSource,
	testID,
}: {
	parts: BonusPart[];
	totalLabel: string;
	total?: number;
	unsigned?: boolean;
	onSource?: (source: EffectSource) => void;
	testID?: string;
}) {
	const t = useTheme();
	const sum = total ?? parts.reduce((s, p) => s + p.amount, 0);
	/**
	 * Writes an amount, with its sign unless the table is for a plain number.
	 *
	 * @param n - The amount.
	 * @returns The text.
	 */
	const fmt = (n: number) => (unsigned ? String(n) : signed(n));
	return (
		<View testID={testID} style={[styles.table, { borderColor: t.border, backgroundColor: t.surface }]}>
			{parts.map((p, i) => {
				const { source } = p;
				if (source && onSource) {
					return (
						<Touchable
							key={`${p.label}-${i}`}
							onPress={() => onSource(source)}
							accessibilityLabel={`${p.label}, ${fmt(p.amount)}`}
							accessibilityHint="Opens where it comes from"
							style={[styles.row, styles.sourceRow, { borderBottomColor: t.border }]}
							testID={testID ? `${testID}-source-${i}` : undefined}
						>
							<Text style={[styles.rowLabel, { color: t.accent }]}>{p.label} ›</Text>
							<Text style={[styles.rowValue, { color: t.ink }]}>{fmt(p.amount)}</Text>
						</Touchable>
					);
				}
				return (
					<View key={`${p.label}-${i}`} style={[styles.row, { borderBottomColor: t.border }]}>
						<Text style={[styles.rowLabel, { color: t.ink }]}>{p.label}</Text>
						<Text style={[styles.rowValue, { color: t.ink }]}>{fmt(p.amount)}</Text>
					</View>
				);
			})}
			<View style={styles.row}>
				<Text style={[styles.rowLabel, styles.bold, { color: t.ink }]}>{totalLabel}</Text>
				<Text style={[styles.rowValue, styles.bold, { color: t.ink }]}>{fmt(sum)}</Text>
			</View>
		</View>
	);
}

/**
 * Plain explanatory text inside a popup (rules cards, notes).
 *
 * @param props.children - The text.
 * @param props.testID - Test id.
 * @returns The paragraph.
 */
export function PopupText({ children, testID }: { children: React.ReactNode; testID?: string }) {
	const t = useTheme();
	return (
		<Text testID={testID} style={[styles.para, { color: t.ink }]}>
			{children}
		</Text>
	);
}

const styles = StyleSheet.create({
	result: { alignItems: "center", gap: 6, paddingVertical: 4 },
	reason: { alignSelf: "stretch", borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10 },
	reasonText: { fontFamily: FONTS.body, fontSize: 15 },
	formula: { fontFamily: FONTS.body, fontSize: 16 },
	situation: { alignItems: "center", gap: 4, marginTop: 10 },
	diceRow: { flexDirection: "row", gap: 8 },
	die: { width: 44, height: 44, borderWidth: 2, borderRadius: 6, alignItems: "center", justifyContent: "center" },
	struckDie: { opacity: 0.6 },
	dieText: { fontFamily: FONTS.bodyBold, fontSize: 20 },
	struckText: { textDecorationLine: "line-through" },
	total: { fontSize: 56, lineHeight: 64 },
	table: { borderWidth: 1, borderRadius: 8, marginBottom: 8 },
	row: {
		flexDirection: "row",
		justifyContent: "space-between",
		paddingVertical: 8,
		paddingHorizontal: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: "transparent",
	},
	// Tall enough to tap.
	sourceRow: { minHeight: 44, alignItems: "center" },
	rowLabel: { fontFamily: FONTS.body, fontSize: 16, flexShrink: 1 },
	rowValue: { fontFamily: FONTS.body, fontSize: 16 },
	bold: { fontFamily: FONTS.bodyBold },
	para: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 22, marginBottom: 8 },
});
