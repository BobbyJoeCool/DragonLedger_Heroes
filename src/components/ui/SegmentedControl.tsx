/** Segmented control: a row of options where the selected one is filled with the accent. */

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";

/**
 * How much of the width equal segments ask for together, in percent; they grow into the rest. Not 100: the
 * control's border takes a few pixels of it, so the last segment would always move to another row.
 */
const GROW_SHARE = 96;

/** One option of a segmented control. */
export interface SegmentOption<T extends string> {
	/** Value passed to onChange. */
	value: T;
	/** Text shown. */
	label: string;
}

/**
 * Renders a segmented control (By source | All together, A–Z | By ability…).
 *
 * @param props.options - The options, left to right.
 * @param props.value - The selected option's value.
 * @param props.onChange - Called with an option's value when it is tapped (not when the selected one is tapped again).
 * @param props.grow - Stretches the control to its container's width with equal segments. When a label doesn't fit in its share
 *   (a narrow phone, larger system text), segments move to another row, so no word breaks.
 * @param props.testID - Test id prefix; each segment gets `${testID}-${value}`.
 * @returns The control.
 */
export function SegmentedControl<T extends string>({
	options,
	value,
	onChange,
	grow = false,
	testID,
}: {
	options: SegmentOption<T>[];
	value: T;
	onChange: (next: T) => void;
	grow?: boolean;
	testID?: string;
}) {
	const t = useTheme();
	return (
		<View
			accessibilityRole="tablist"
			style={[styles.row, { borderColor: t.accent, backgroundColor: t.surface }, grow ? styles.grow : styles.fit]}
		>
			{options.map((o, i) => {
				const selected = o.value === value;
				return (
					<Pressable
						key={o.value}
						accessibilityRole="tab"
						accessibilityState={{ selected }}
						accessibilityLabel={o.label}
						testID={testID ? `${testID}-${o.value}` : undefined}
						onPress={() => {
							if (!selected) onChange(o.value);
						}}
						style={[
							styles.segment,
							grow && [styles.segmentGrow, { minWidth: `${Math.floor(GROW_SHARE / options.length)}%` }],
							i > 0 && { borderLeftWidth: 1, borderLeftColor: t.border },
							selected && { backgroundColor: t.accent },
						]}
					>
						<Text style={[styles.label, { color: selected ? t.surface : t.ink }]}>{o.label}</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	// The radius is half a row's height: round ends on one row, and corners that don't cut into the text on more.
	row: { flexDirection: "row", flexWrap: "wrap", borderWidth: 1.5, borderRadius: 20, overflow: "hidden" },
	fit: { alignSelf: "flex-start" },
	grow: { alignSelf: "stretch" },
	segment: { minHeight: 36, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
	// Equal segments can be narrow (six abilities on a phone), so they keep little space at the sides. Not `flex: 1`:
	// that would let one get smaller than its label.
	segmentGrow: { flexGrow: 1, paddingHorizontal: 4 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
});
