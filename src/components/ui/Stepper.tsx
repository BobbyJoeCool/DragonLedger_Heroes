/** Stepper: outlined − and + circles around a value, clamped to a range. */

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";

/**
 * Returns `value` limited to the range [min, max].
 *
 * @param value - Any number.
 * @param min - Lowest allowed value.
 * @param max - Highest allowed value.
 * @returns The clamped value.
 */
export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export interface StepperProps {
	/** Current value. */
	value: number;
	/** Called with the new value after − or +. */
	onChange: (next: number) => void;
	/** Lowest value (default 0). − is disabled at it. */
	min?: number;
	/** Highest value (default Infinity). + is disabled at it. */
	max?: number;
	/** Amount per tap (default 1). */
	step?: number;
	/** "lg" for popups (Spend hit dice), "sm" for rows (Lay on Hands). */
	size?: "sm" | "lg";
	/** How the value is shown, e.g. v => `${v} / 30`. */
	format?: (value: number) => string;
	/** What is being counted, for screen readers ("Hit dice to spend"). */
	accessibilityLabel?: string;
	/** Test id prefix; buttons get `${testID}-minus` / `${testID}-plus`, the value `${testID}-value`. */
	testID?: string;
}

/**
 * Renders a stepper.
 *
 * @param props - See {@link StepperProps}.
 * @returns The stepper.
 */
export function Stepper({
	value,
	onChange,
	min = 0,
	max = Infinity,
	step = 1,
	size = "lg",
	format,
	accessibilityLabel,
	testID,
}: StepperProps) {
	const t = useTheme();
	const big = size === "lg";
	const circle = big ? styles.circleLg : styles.circleSm;
	/**
	 * Renders one of the two round buttons.
	 *
	 * @param symbol - "−" or "+".
	 * @param delta - Signed change applied on tap.
	 * @param disabled - Whether the limit has been reached.
	 * @param id - Test id suffix.
	 * @returns The button.
	 */
	const button = (symbol: string, delta: number, disabled: boolean, id: string) => (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${delta < 0 ? "Decrease" : "Increase"}${accessibilityLabel ? ` ${accessibilityLabel}` : ""}`}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={() => onChange(clamp(value + delta, min, max))}
			testID={testID ? `${testID}-${id}` : undefined}
			style={[circle, { borderColor: t.accent, backgroundColor: t.surface, opacity: disabled ? 0.35 : 1 }]}
		>
			<Text style={[big ? styles.symbolLg : styles.symbolSm, { color: t.accent }]}>{symbol}</Text>
		</Pressable>
	);
	return (
		<View style={styles.row} accessibilityLabel={accessibilityLabel}>
			{button("−", -step, value <= min, "minus")}
			<Text
				testID={testID ? `${testID}-value` : undefined}
				style={[big ? styles.valueLg : styles.valueSm, { color: big ? t.accent : t.ink }]}
			>
				{format ? format(value) : value}
			</Text>
			{button("+", step, value >= max, "plus")}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
	circleLg: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, alignItems: "center", justifyContent: "center" },
	circleSm: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
	symbolLg: { fontFamily: FONTS.body, fontSize: 28, lineHeight: 32 },
	symbolSm: { fontFamily: FONTS.body, fontSize: 18, lineHeight: 22 },
	valueLg: { fontFamily: FONTS.bodyBold, fontSize: 44, minWidth: 56, textAlign: "center" },
	valueSm: { fontFamily: FONTS.bodyBold, fontSize: 17, minWidth: 50, textAlign: "center" },
});
