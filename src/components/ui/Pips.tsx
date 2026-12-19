/**
 * Use trackers. Small pools (up to 5) show pips: filled = available,
 * empty = used. Bigger pools show − value + and Set.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { Button } from "./Button";
import { Stepper, clamp } from "./Stepper";

/** Largest pool shown as pips; bigger pools use a counter. */
export const MAX_PIPS = 5;

/**
 * Works out the pool's new value when a pip is tapped: tapping a filled pip
 * spends one use, tapping an empty pip restores one.
 *
 * @param current - Uses available now.
 * @param max - Pool size.
 * @param index - Index of the tapped pip, 0-based from the left.
 * @returns The new number of available uses, within 0..max.
 */
export function nextPipValue(current: number, max: number, index: number): number {
	const filled = index < current;
	return clamp(filled ? current - 1 : current + 1, 0, max);
}

/**
 * Renders a row of pips.
 *
 * @param props.current - Uses available (filled pips).
 * @param props.max - Pool size (total pips, at most {@link MAX_PIPS}).
 * @param props.onChange - Called with the new available count when a pip is tapped; omit for display only.
 * @param props.size - Pip diameter in points (default 22).
 * @param props.label - What the pips count, for screen readers.
 * @param props.testID - Test id prefix; each pip gets `${testID}-${index}`.
 * @returns The pips.
 */
export function Pips({
	current,
	max,
	onChange,
	size = 22,
	label,
	testID,
}: {
	current: number;
	max: number;
	onChange?: (next: number) => void;
	size?: number;
	label?: string;
	testID?: string;
}) {
	const t = useTheme();
	const count = Math.min(max, MAX_PIPS);
	return (
		<View
			style={styles.row}
			accessibilityLabel={`${label ? `${label}: ` : ""}${current} of ${max} left`}
		>
			{Array.from({ length: count }, (_, i) => {
				const filled = i < current;
				const style = {
					width: size,
					height: size,
					borderRadius: size / 2,
					borderWidth: 2,
					borderColor: t.accent,
					backgroundColor: filled ? t.accent : "transparent",
				};
				if (!onChange) return <View key={i} style={style} testID={testID ? `${testID}-${i}` : undefined} />;
				return (
					<Pressable
						key={i}
						accessibilityRole="button"
						accessibilityLabel={filled ? "Use one" : "Restore one"}
						hitSlop={4}
						onPress={() => onChange(nextPipValue(current, max, i))}
						testID={testID ? `${testID}-${i}` : undefined}
						style={style}
					/>
				);
			})}
		</View>
	);
}

/**
 * Renders the right tracker for a pool: pips up to {@link MAX_PIPS}, otherwise
 * a − value / max + counter with a Set button for typing an exact value.
 *
 * @param props.current - Uses available.
 * @param props.max - Pool size.
 * @param props.onChange - Called with the new available count.
 * @param props.onSet - Called when Set is tapped (the caller opens an entry popup); hides Set when omitted.
 * @param props.label - What the pool is, for screen readers.
 * @param props.testID - Test id prefix passed to the pips or counter.
 * @returns The tracker.
 */
export function ResourceTracker({
	current,
	max,
	onChange,
	onSet,
	label,
	testID,
}: {
	current: number;
	max: number;
	onChange: (next: number) => void;
	onSet?: () => void;
	label?: string;
	testID?: string;
}) {
	if (max <= MAX_PIPS) {
		return <Pips current={current} max={max} onChange={onChange} label={label} testID={testID} />;
	}
	return (
		<View style={styles.row}>
			<Stepper
				size="sm"
				value={current}
				min={0}
				max={max}
				onChange={onChange}
				format={(v) => `${v} / ${max}`}
				accessibilityLabel={label}
				testID={testID}
			/>
			{onSet ? <Button size="sm" label="Set" onPress={onSet} testID={testID ? `${testID}-set` : undefined} /> : null}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: 4 },
});
