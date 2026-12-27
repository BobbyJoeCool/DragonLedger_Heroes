/** Segmented control: a row of options where the selected one is filled with the accent. */

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";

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
 * @param props.grow - Stretches the control to its container's width with equal segments.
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
							grow && styles.segmentGrow,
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
	row: { flexDirection: "row", borderWidth: 1.5, borderRadius: radii.full, overflow: "hidden" },
	fit: { alignSelf: "flex-start" },
	grow: { alignSelf: "stretch" },
	segment: { minHeight: 36, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
	// Equal segments can be narrow (six abilities on a phone), so they keep little space at the sides or words would break.
	segmentGrow: { flex: 1, paddingHorizontal: 4 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
});
