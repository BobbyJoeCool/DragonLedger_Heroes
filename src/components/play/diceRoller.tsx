/**
 * The dice roller (docs/UI_DESIGN.md, "HP, rests, combat and dice"; design 31,
 * panel B), opened from the ⚂ button and ☰ → Dice roller.
 *
 * - The expression ("2d6 + 1d8 + 3") at the top.
 * - d4–d100 buttons with a count badge: tap adds one, long press removes one. Clear.
 * - A modifier stepper and Normal / Advantage / Disadvantage (d20s only).
 * - Presets saved per character, as chips at the top: tap rolls, long press deletes.
 * - Save as preset (asks for a name) and Roll. Every roll goes to Roll history.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Chip, SegmentedControl, Stepper, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import type { AdvantageState } from "../../engine/dice";
import {
	changeCount,
	diceExpression,
	DIE_SIZES,
	hasDice,
	rollFree,
	toPresets,
	type DiceCounts,
	type DicePreset,
	type DieSize,
	type FreeRollResult,
} from "../../engine/freeRoll";
import { DieFace, PopupText } from "../rolls/RollViews";

/** The advantage choice as the segmented control stores it. */
type AdvantageChoice = "normal" | "advantage" | "disadvantage";

/**
 * Opens the dice roller.
 *
 * Side effects: opens a popup; rolling adds Roll history rows; presets save the character's settings.
 *
 * @param popup - The popup controller.
 */
export function openDiceRoller(popup: PopupController): void {
	popup.open({ title: "Roll Dice", subtitle: "Free roll", testID: "dice-roller", children: <DiceRollerPanel popup={popup} /> });
}

/**
 * The character's saved presets.
 *
 * @returns The presets.
 */
function usePresets(): DicePreset[] {
	const raw = useCharacterStore((s) => s.activeSettings.dicePresets);
	return toPresets(raw);
}

/**
 * Saves a new preset list on the character.
 *
 * Side effect: saves the character's settings.
 *
 * @param presets - The new list.
 * @returns Resolves when saved.
 */
function savePresets(presets: DicePreset[]): Promise<void> {
	const store = useCharacterStore.getState();
	return store.saveSettings({ ...store.activeSettings, dicePresets: presets });
}

/**
 * Rolls dice, logs the roll, and shows the result.
 *
 * Side effects: adds a Roll history row and opens a popup.
 *
 * @param popup - The popup controller.
 * @param counts - Dice per size.
 * @param modifier - Flat modifier.
 * @param advantage - Advantage or disadvantage for d20s.
 * @param name - The preset's name, when rolling one.
 */
export function rollAndShow(popup: PopupController, counts: DiceCounts, modifier: number, advantage: AdvantageState, name?: string): void {
	const result = rollFree(counts, modifier, advantage);
	const title = name ?? "Free roll";
	void useCharacterStore.getState().recordRoll({
		rollType: "free",
		label: `${title}: ${result.expression}`,
		components: result.groups.map((g) => ({
			label: `d${g.sides}`,
			formula: `${g.kept.length}d${g.sides}`,
			rolls: g.pairs ? g.pairs.flat() : g.kept,
			subtotal: g.kept.reduce((a, b) => a + b, 0),
		})),
		grandTotal: result.total,
		advantageState: result.advantage,
		rawD20Rolls: result.groups.find((g) => g.sides === 20)?.pairs?.flat() ?? null,
		modifiers: modifier ? [{ label: "Modifier", amount: modifier }] : null,
		context: name ? { preset: name } : null,
	});
	const close = popup.open({
		title,
		subtitle: result.advantage ? `${result.expression} · d20 ${result.advantage}` : result.expression,
		testID: "dice-result",
		children: <FreeRollView result={result} />,
		actions: [
			{
				label: "Roll again",
				variant: "secondary",
				closes: false,
				// Replace this result rather than stacking another on top of it.
				onPress: () => {
					close();
					rollAndShow(popup, counts, modifier, advantage, name);
				},
			},
			{ label: "Done" },
		],
	});
}

/**
 * A free roll's dice and total.
 *
 * @param props.result - The roll.
 * @returns The layout.
 */
function FreeRollView({ result }: { result: FreeRollResult }) {
	const t = useTheme();
	return (
		<View style={styles.result}>
			{result.groups.map((g) => (
				<View key={g.sides} style={styles.group} testID={`dice-result-d${g.sides}`}>
					<Text style={[styles.groupLabel, { color: t.muted }]}>d{g.sides}</Text>
					<View style={styles.faces}>
						{g.pairs
							? g.pairs.map(([a, b], i) => {
									const keepA = result.advantage === "advantage" ? a >= b : a <= b;
									return (
										<View key={i} style={styles.pair}>
											<DieFace value={a} struck={!keepA} maxed={g.sides === 20 && a === 20} />
											<DieFace value={b} struck={keepA} maxed={g.sides === 20 && b === 20} />
										</View>
									);
								})
							: g.kept.map((v, i) => <DieFace key={i} value={v} maxed={v === g.sides} />)}
					</View>
				</View>
			))}
			{result.modifier ? (
				<Text style={[styles.groupLabel, { color: t.muted }]}>
					{result.modifier > 0 ? "+" : "−"} {Math.abs(result.modifier)}
				</Text>
			) : null}
			<Text testID="dice-result-total" style={[styles.total, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{result.total}
			</Text>
		</View>
	);
}

/**
 * The roller's body.
 *
 * Side effects: Roll and preset chips add Roll history rows and open popups; saving or
 * deleting a preset saves the character's settings.
 *
 * @param props.popup - The popup controller.
 * @returns The panel.
 */
function DiceRollerPanel({ popup }: { popup: PopupController }) {
	const t = useTheme();
	const presets = usePresets();
	const [counts, setCounts] = useState<DiceCounts>({});
	const [modifier, setModifier] = useState(0);
	const [choice, setChoice] = useState<AdvantageChoice>("normal");
	const advantage: AdvantageState = choice === "normal" ? null : choice;
	const expression = diceExpression(counts, modifier);
	const ready = hasDice(counts);

	/**
	 * Asks before deleting a preset.
	 *
	 * Side effects: opens a popup; Delete saves the character's settings.
	 *
	 * @param index - The preset's position.
	 */
	const offerDelete = (index: number) => {
		const preset = presets[index];
		popup.open({
			title: `Delete ${preset.name}?`,
			subtitle: "Dice preset",
			testID: "dice-preset-delete",
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{ label: "Delete", onPress: () => void savePresets(presets.filter((_, i) => i !== index)) },
			],
		});
	};

	return (
		<View style={styles.panel}>
			{presets.length ? (
				<View style={styles.presets}>
					{presets.map((p, i) => (
						<Chip
							key={`${p.name}-${i}`}
							label={`${p.name} ${diceExpression(p.counts, p.modifier)}`}
							onPress={() => rollAndShow(popup, p.counts, p.modifier, p.advantage, p.name)}
							onLongPress={() => offerDelete(i)}
							testID={`dice-preset-${i}`}
						/>
					))}
				</View>
			) : null}
			<View style={[styles.expression, { borderColor: t.border, backgroundColor: t.surface }]}>
				<Text testID="dice-expression" style={[styles.expressionText, { color: ready || modifier ? t.ink : t.muted }]}>
					{expression || "Tap a die to add it"}
				</Text>
			</View>
			<View style={styles.grid}>
				{DIE_SIZES.map((sides) => (
					<DieButton
						key={sides}
						sides={sides}
						count={counts[sides] ?? 0}
						onAdd={() => setCounts((c) => changeCount(c, sides, 1))}
						onRemove={() => setCounts((c) => changeCount(c, sides, -1))}
					/>
				))}
				<Touchable
					onPress={() => {
						setCounts({});
						setModifier(0);
					}}
					accessibilityLabel="Clear"
					testID="dice-clear"
					style={[styles.die, styles.clear, { borderColor: t.accent }]}
				>
					<Text style={[styles.clearText, { color: t.accent }]}>Clear</Text>
				</Touchable>
			</View>
			<View style={styles.row}>
				<Text style={[styles.label, { color: t.muted, fontFamily: t.fontDisplay }]}>Modifier</Text>
				<Stepper value={modifier} min={-99} max={99} onChange={setModifier} size="sm" format={(n) => (n > 0 ? `+${n}` : String(n))} accessibilityLabel="Modifier" testID="dice-modifier" />
			</View>
			<Text style={[styles.label, { color: t.muted, fontFamily: t.fontDisplay }]}>D20 only</Text>
			<SegmentedControl
				grow
				options={[
					{ value: "normal", label: "Normal" },
					{ value: "advantage", label: "Advantage" },
					{ value: "disadvantage", label: "Disadvantage" },
				]}
				value={choice}
				onChange={setChoice}
				testID="dice-advantage"
			/>
			<View style={styles.buttons}>
				<Button
					label="Save as preset"
					variant="secondary"
					grow
					disabled={!ready}
					onPress={() => openSavePreset(popup, { name: "", counts, modifier, advantage }, presets)}
					testID="dice-save-preset"
				/>
				<Button label="Roll" grow disabled={!ready} onPress={() => rollAndShow(popup, counts, modifier, advantage)} testID="dice-roll" />
			</View>
		</View>
	);
}

/**
 * One die button with its count badge.
 *
 * @param props.sides - The die size.
 * @param props.count - How many are chosen.
 * @param props.onAdd - Adds one (tap).
 * @param props.onRemove - Removes one (long press).
 * @returns The button.
 */
function DieButton({ sides, count, onAdd, onRemove }: { sides: DieSize; count: number; onAdd: () => void; onRemove: () => void }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onAdd}
			onLongPress={onRemove}
			longPressLabel="Remove one"
			accessibilityLabel={`d${sides}, ${count} chosen`}
			testID={`dice-d${sides}`}
			style={[styles.die, { borderColor: t.accent, backgroundColor: t.surface }]}
		>
			<Text style={[styles.dieText, { color: t.accent, fontFamily: t.fontDisplay }]}>d{sides}</Text>
			{count ? (
				<View style={[styles.badge, { backgroundColor: t.accent }]} testID={`dice-d${sides}-count`}>
					<Text style={[styles.badgeText, { color: t.surface }]}>{count}</Text>
				</View>
			) : null}
		</Touchable>
	);
}

/**
 * Asks for a preset's name, then saves it.
 *
 * Side effects: opens a popup; Save saves the character's settings.
 *
 * @param popup - The popup controller.
 * @param preset - The roll to save (its name is filled in here).
 * @param presets - The presets already saved.
 */
function openSavePreset(popup: PopupController, preset: DicePreset, presets: DicePreset[]): void {
	let close = () => {};
	close = popup.open({
		title: "Save as preset",
		subtitle: diceExpression(preset.counts, preset.modifier),
		testID: "dice-preset-save",
		children: (
			<PresetName
				onSave={(name) => {
					close();
					void savePresets([...presets, { ...preset, name }]);
				}}
			/>
		),
	});
}

/**
 * The preset name field and Save button.
 *
 * @param props.onSave - Called with the trimmed name.
 * @returns The form.
 */
function PresetName({ onSave }: { onSave: (name: string) => void }) {
	const t = useTheme();
	const [name, setName] = useState("");
	return (
		<View style={styles.panel}>
			<PopupText>Name it, like “Sneak attack”. It shows as a chip at the top of the roller.</PopupText>
			<TextInput
				value={name}
				onChangeText={setName}
				placeholder="Preset name"
				placeholderTextColor={t.muted}
				autoFocus
				maxLength={30}
				style={[styles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				accessibilityLabel="Preset name"
				testID="dice-preset-name"
			/>
			<Button label="Save" disabled={!name.trim()} onPress={() => onSave(name.trim())} testID="dice-preset-confirm" />
		</View>
	);
}

const styles = StyleSheet.create({
	panel: { gap: 10 },
	presets: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	expression: { borderWidth: 1, borderRadius: radii.sm, paddingVertical: 10, alignItems: "center" },
	expressionText: { fontFamily: FONTS.bodySemiBold, fontSize: 22 },
	grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	die: { width: "23%", flexGrow: 1, height: 52, borderWidth: 2, borderRadius: radii.sm, alignItems: "center", justifyContent: "center" },
	dieText: { fontSize: 20 },
	clear: { borderStyle: "dashed" },
	clearText: { fontFamily: FONTS.body, fontSize: 17 },
	badge: { position: "absolute", top: -8, right: -6, minWidth: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
	badgeText: { fontFamily: FONTS.bodyBold, fontSize: 13 },
	row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	label: { fontSize: 14 },
	buttons: { flexDirection: "row", gap: 10, marginTop: 4 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	result: { alignItems: "center", gap: 8, paddingVertical: 4 },
	group: { alignItems: "center", gap: 4 },
	groupLabel: { fontFamily: FONTS.body, fontSize: 15 },
	faces: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
	pair: { flexDirection: "row", gap: 4 },
	total: { fontSize: 56, lineHeight: 64 },
});
