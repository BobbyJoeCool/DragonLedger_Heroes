/**
 * Small pieces the Character Builder's steps and Level up share: the step
 * props, a heading, selectable tiles, label/value rows, a pick list and a
 * hook telling whether there's room for a side panel.
 */

import React from "react";
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Touchable } from "../../components/gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import type { BuilderContent } from "../../data/builder";
import type { WizardState } from "./WizardState";

/** What every builder step gets. */
export interface StepProps {
	/** The draft. */
	state: WizardState;
	/** Changes the draft (merged in, then saved). */
	update: (patch: Partial<WizardState>) => void;
	/** The content the builder shows. */
	content: BuilderContent;
}

/** Widths from which a step shows its detail panel beside the grid. */
export const SIDE_PANEL_WIDTH = 820;

/**
 * Whether the window is wide enough for a grid with a side panel.
 *
 * @returns True on tablets and wide windows.
 */
export function useWide(): boolean {
	return useWindowDimensions().width >= SIDE_PANEL_WIDTH;
}

/**
 * A step's heading in the display font, with something on its right (a search box).
 *
 * @param props.title - The heading.
 * @param props.right - Shown on the right, or nothing.
 * @returns The heading row.
 */
export function StepTitle({ title, right }: { title: string; right?: React.ReactNode }) {
	const t = useTheme();
	return (
		<View style={styles.titleRow}>
			<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]} accessibilityRole="header">
				{title}
			</Text>
			{right}
		</View>
	);
}

/**
 * A selectable tile: an icon, a name and a line under it; a thick border when selected.
 *
 * @param props.title - The name.
 * @param props.subtitle - The line under it, or nothing.
 * @param props.icon - Shown above the name, or nothing.
 * @param props.selected - It's the one picked.
 * @param props.onPress - Picks it.
 * @param props.style - Size and spacing.
 * @param props.testID - Test id.
 * @returns The tile.
 */
export function SelectTile({
	title,
	subtitle,
	icon,
	selected,
	onPress,
	style,
	testID,
}: {
	title: string;
	subtitle?: string;
	icon?: React.ReactNode;
	selected: boolean;
	onPress: () => void;
	style?: StyleProp<ViewStyle>;
	testID?: string;
}) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityState={{ selected }}
			accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
			style={[styles.tile, { backgroundColor: t.surface, borderColor: selected ? t.accent : t.border, borderWidth: selected ? 2.5 : 1 }, style]}
			testID={testID}
		>
			{icon}
			<Text style={[styles.tileTitle, { color: t.accent, fontFamily: t.fontDisplay }]} numberOfLines={2}>
				{title}
			</Text>
			{subtitle ? (
				<Text style={[styles.tileSub, { color: t.muted }]} numberOfLines={2}>
					{subtitle}
				</Text>
			) : null}
		</Touchable>
	);
}

/**
 * Label/value rows in a bordered box (a class's hit die, saves, armor).
 *
 * @param props.rows - The rows; empty values are left out.
 * @param props.testID - Test id.
 * @returns The box, or nothing when there are no rows.
 */
export function DetailRows({ rows, testID }: { rows: [string, string | null | undefined][]; testID?: string }) {
	const t = useTheme();
	const shown = rows.filter(([, v]) => !!v);
	if (!shown.length) return null;
	return (
		<View style={[styles.rows, { borderColor: t.border, backgroundColor: t.surface }]} testID={testID}>
			{shown.map(([label, value], i) => (
				<View key={label} style={[styles.row, i > 0 && { borderTopColor: t.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
					<Text style={[styles.rowLabel, { color: t.ink }]}>{label}</Text>
					<Text style={[styles.rowValue, { color: t.ink }]}>{value}</Text>
				</View>
			))}
		</View>
	);
}

/** One option in a pick list. */
export interface PickOption {
	id: string;
	label: string;
	/** A line under the label, or nothing. */
	sub?: string;
	/** Listed but can't be picked; `sub` says why. */
	disabled?: boolean;
}

/**
 * A list to pick up to a number of options from; picking more than allowed, or a disabled option, does nothing.
 *
 * @param props.options - The options.
 * @param props.picked - Ids picked.
 * @param props.max - The most that can be picked.
 * @param props.onChange - Called with the new picked ids.
 * @param props.testID - Test id prefix; rows are `<testID>-<id>`.
 * @returns The list.
 */
export function PickList({ options, picked, max, onChange, testID }: { options: PickOption[]; picked: string[]; max: number; onChange: (ids: string[]) => void; testID: string }) {
	const t = useTheme();
	return (
		<View style={styles.pickList} testID={testID}>
			{options.map((o) => {
				const on = picked.includes(o.id);
				// A disabled option that's already picked can still be unpicked.
				const off = !on && (picked.length >= max || !!o.disabled);
				return (
					<Touchable
						key={o.id}
						onPress={() => onChange(on ? picked.filter((id) => id !== o.id) : [...picked, o.id])}
						disabled={off}
						accessibilityRole="checkbox"
						accessibilityState={{ checked: on }}
						accessibilityLabel={o.disabled && o.sub ? `${o.label}, ${o.sub}` : o.label}
						style={[styles.pick, { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.card : t.surface, opacity: off ? 0.5 : 1 }]}
						testID={`${testID}-${o.id}`}
					>
						<Text style={[styles.check, { color: t.accent }]}>{on ? "✓" : ""}</Text>
						<View style={styles.grow}>
							<Text style={[styles.pickLabel, { color: t.ink }]}>{o.label}</Text>
							{o.sub ? <Text style={[styles.pickSub, { color: t.muted }]}>{o.sub}</Text> : null}
						</View>
					</Touchable>
				);
			})}
		</View>
	);
}

/**
 * A button that shows what's picked from a list and opens the list.
 *
 * @param props.label - What it picks and the current pick ("Spell list: Wizard").
 * @param props.hint - What tapping it does, for screen readers.
 * @param props.onPress - Opens the list.
 * @param props.testID - Test id.
 * @returns The button.
 */
export function ListButton({ label, hint, onPress, testID }: { label: string; hint: string; onPress: () => void; testID: string }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityHint={hint}
			style={[styles.listButton, { borderColor: t.accent, backgroundColor: t.surface }]}
			testID={testID}
		>
			<Text style={[styles.listLabel, { color: t.ink }]}>{label}</Text>
			<Text style={[styles.listArrow, { color: t.accent }]}>▾</Text>
		</Touchable>
	);
}

/**
 * Muted italic help text.
 *
 * @param props.children - The text.
 * @param props.testID - Test id.
 * @returns The text.
 */
export function Hint({ children, testID }: { children: React.ReactNode; testID?: string }) {
	const t = useTheme();
	return (
		<Text style={[styles.hint, { color: t.muted }]} testID={testID}>
			{children}
		</Text>
	);
}

const styles = StyleSheet.create({
	listButton: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 10 },
	listLabel: { flexShrink: 1, fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	listArrow: { fontSize: 17 },
	titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, marginBottom: spacing.md, flexWrap: "wrap" },
	title: { fontSize: 24 },
	tile: { alignItems: "center", justifyContent: "center", padding: spacing.sm, borderRadius: radii.sm, gap: 4, minHeight: 120 },
	tileTitle: { fontSize: 17, textAlign: "center" },
	tileSub: { fontFamily: FONTS.bodyItalic, fontSize: 13, textAlign: "center" },
	rows: { borderWidth: 1, borderRadius: radii.sm, marginVertical: spacing.sm },
	row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 8 },
	rowLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
	rowValue: { fontFamily: FONTS.body, fontSize: 15, flexShrink: 1, textAlign: "right" },
	pickList: { gap: 6 },
	pick: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 8 },
	check: { width: 18, fontFamily: FONTS.bodyBold, fontSize: 17, textAlign: "center" },
	grow: { flex: 1 },
	pickLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	pickSub: { fontFamily: FONTS.bodyItalic, fontSize: 13 },
	hint: { fontFamily: FONTS.bodyItalic, fontSize: 14, marginVertical: 4 },
});
