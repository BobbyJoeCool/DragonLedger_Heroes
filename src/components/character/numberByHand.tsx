/**
 * Setting a number by hand (docs/UI_DESIGN.md, "Set by hand"): the button in a
 * number's breakdown, the popup it opens (the number, Set and Clear), and the
 * small ✎ beside a number on the sheet that no longer follows its sources.
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, Chip, Stepper, type PopupController } from "../ui";
import { clamp } from "../ui/Stepper";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { classSlotsFor } from "../../data/classSlots";
import { useCharacterStore } from "../../store/characterStore";
import { numberRange, slotsAfterNumbers, withNumber } from "../../engine/byHand";
import { signed } from "../../engine/rolls";
import { PopupText } from "../rolls/RollViews";
import { recordStateChange } from "./stateHistory";

/** A number that can be set by hand. */
export interface HandNumber {
	/** Its key (engine/byHand numberKeys). */
	key: string;
	/** What it's called ("Armor Class"). */
	name: string;
	/** What the sheet shows now. */
	value: number;
	/** What was worked out, when the player set it by hand; undefined otherwise. */
	worked?: number;
	/** Shown with its sign (a bonus). */
	signed?: boolean;
	/** Shown after the number ("ft"). */
	unit?: string;
}

/**
 * A number as text, with its sign or unit.
 *
 * @param number - How the number is shown.
 * @param value - The value.
 * @returns "+5", "40 ft" or "18".
 */
function shown({ signed: withSign, unit }: Pick<HandNumber, "signed" | "unit">, value: number): string {
	return `${withSign ? signed(value) : value}${unit ? ` ${unit}` : ""}`;
}

/**
 * What screen readers add to a number set by hand.
 *
 * @param worked - What was worked out, or undefined when it wasn't set by hand.
 * @returns ", set by hand" or nothing.
 */
export function handWords(worked: number | null | undefined): string {
	return worked === undefined || worked === null ? "" : ", set by hand";
}

/**
 * The small ✎ after a number set by hand. Goes inside the number's Text, and takes its color.
 *
 * @param props.worked - What was worked out, or undefined when it wasn't set by hand.
 * @param props.size - Font size.
 * @returns The mark, or nothing when the number wasn't set by hand.
 */
export function HandMark({ worked, size = 13 }: { worked: number | null | undefined; size?: number }) {
	if (worked === undefined || worked === null) return null;
	return <Text style={{ fontSize: size }}>{" ✎"}</Text>;
}

/**
 * The end of a breakdown: what the number would be when it was set by hand, and the Set by hand button.
 *
 * Side effects: the button closes the breakdown, which wouldn't update, and opens the Set by hand popup.
 *
 * @param props.popup - The popup controller.
 * @param props.number - The number.
 * @param props.label - The button's label, when a popup has several numbers.
 * @returns The note and the button.
 */
export function ByHand({ popup, number, label = "Set by hand" }: { popup: PopupController; number: HandNumber; label?: string }) {
	const t = useTheme();
	return (
		<View style={styles.end}>
			{number.worked !== undefined ? (
				<Text testID={`by-hand-note-${number.key}`} style={[styles.note, { color: t.muted }]}>
					{`${number.name} is set by hand to ${shown(number, number.value)}. Worked out, it would be ${shown(number, number.worked)}.`}
				</Text>
			) : null}
			<Button
				label={label}
				variant="secondary"
				size="sm"
				testID={`by-hand-${number.key}`}
				onPress={() => {
					popup.closeTop();
					openSetByHand(popup, number);
				}}
			/>
		</View>
	);
}

/**
 * Opens the popup that sets or clears one number.
 *
 * Side effect: opens a popup; Set and Clear save the character's state.
 *
 * @param popup - The popup controller.
 * @param number - The number.
 */
export function openSetByHand(popup: PopupController, number: HandNumber): void {
	const close = popup.open({
		title: number.name,
		subtitle: "Set by hand",
		testID: "set-by-hand",
		children: (
			<SetByHandPanel
				number={number}
				onDone={(value) => {
					close();
					saveNumber(number, value).catch(() =>
						popup.open({ title: "Couldn't save", testID: "set-by-hand-failed", children: <PopupText>{`${number.name} wasn't changed. Try again.`}</PopupText>, actions: [{ label: "OK" }] }),
					);
				}}
			/>
		),
	});
}

/**
 * The popup's body: what the number would be, the number to set, Set and Clear.
 *
 * @param props.number - The number.
 * @param props.onDone - Called with the number to set, or null to clear it.
 * @returns The body.
 */
function SetByHandPanel({ number, onDone }: { number: HandNumber; onDone: (value: number | null) => void }) {
	const t = useTheme();
	const [value, setValue] = useState(number.value);
	const { min, max, step } = numberRange(number.key) ?? { min: 0, max: 99, step: 1 };
	/**
	 * A chip that changes the number by ten taps' worth.
	 *
	 * @param direction - 1 to add, -1 to take away.
	 * @returns The chip.
	 */
	const jump = (direction: 1 | -1) => (
		<Chip
			label={`${direction > 0 ? "+" : "−"}${step * 10}`}
			size="md"
			onPress={() => setValue((v) => clamp(v + direction * step * 10, min, max))}
			testID={`set-by-hand-${direction > 0 ? "more" : "less"}`}
		/>
	);
	return (
		<View style={styles.panel}>
			<Text testID="set-by-hand-worked" style={[styles.note, { color: t.ink }]}>
				{`Worked out: ${shown(number, number.worked ?? number.value)}`}
			</Text>
			<Stepper value={value} min={min} max={max} step={step} onChange={setValue} format={(v) => shown(number, v)} accessibilityLabel={number.name} testID="set-by-hand-value" />
			<View style={styles.row}>
				{jump(-1)}
				{jump(1)}
			</View>
			<PopupText>Your number stays the same until you clear it, whatever else changes.</PopupText>
			<View style={styles.row}>
				<Button label="Set" grow onPress={() => onDone(value)} testID="set-by-hand-set" />
				<Button label="Clear" variant="secondary" grow disabled={number.worked === undefined} onPress={() => onDone(null)} testID="set-by-hand-clear" />
			</View>
		</View>
	);
}

/**
 * Sets a number by hand on the open character, or clears it, and adds it to Roll history so it can be undone.
 *
 * Side effects: saves the character's state and adds a Roll history row; may read the class rows. Does nothing with no
 * character, or when another one was opened meanwhile.
 *
 * @param number - The number.
 * @param value - What to set it to, or null to clear it.
 * @returns Resolves when saved.
 * @throws When a read or write fails.
 */
export async function saveNumber(number: HandNumber, value: number | null): Promise<void> {
	const id = useCharacterStore.getState().activeCharacterId;
	const { activeState: start, activeClasses } = useCharacterStore.getState();
	if (!id || !start) return;
	// Class rows are read first, so the state is saved straight after it's read.
	const worked = await classSlotsFor(activeClasses, start.numberOverrides, withNumber(start.numberOverrides, number.key, value));
	const store = useCharacterStore.getState();
	const before = store.activeState;
	if (store.activeCharacterId !== id || !before) return;
	const numberOverrides = withNumber(before.numberOverrides, number.key, value);
	await store.saveState({ ...before, numberOverrides, spellSlots: slotsAfterNumbers(before.spellSlots, before.numberOverrides, numberOverrides, worked) });
	// The saved state, since a lower Constitution can bring current HP down with it.
	const after = useCharacterStore.getState();
	if (after.activeCharacterId !== id || !after.activeState) return;
	await recordStateChange(
		{
			rollType: "byHand",
			label: value === null ? `${number.name} no longer set by hand` : `${number.name} set by hand to ${shown(number, value)}`,
			components: [],
			grandTotal: value,
			advantageState: null,
			rawD20Rolls: null,
			modifiers: null,
		},
		before,
		after.activeState,
	);
}

const styles = StyleSheet.create({
	end: { gap: 6, marginBottom: 8 },
	note: { fontFamily: FONTS.body, fontSize: 16, textAlign: "center" },
	panel: { gap: 12 },
	row: { flexDirection: "row", justifyContent: "center", gap: 10 },
});
