/**
 * Pieces the Notes pane's sections and popups share: the action list used by
 * long presses, a labelled text field, and form styles.
 */

import React from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";

/** One row of an action list. */
export interface NotesAction {
	key: string;
	icon: string;
	label: string;
	/** Short text on the right ("stays at the top of Notes"). */
	hint?: string;
	/** Draws the row in the danger color. */
	danger?: boolean;
	run: () => void;
}

/**
 * A list of actions, one per row (long-press menus).
 *
 * @param props.rows - The actions.
 * @param props.onPick - Called with the action tapped.
 * @param props.testID - Test id prefix; each row gets `${testID}-${key}`.
 * @returns The list.
 */
export function ActionList({ rows, onPick, testID }: { rows: NotesAction[]; onPick: (r: NotesAction) => void; testID: string }) {
	const t = useTheme();
	return (
		<View style={[styles.actions, { backgroundColor: t.surface }]}>
			{rows.map((r) => (
				<Touchable
					key={r.key}
					onPress={() => onPick(r)}
					accessibilityLabel={r.hint ? `${r.label}, ${r.hint}` : r.label}
					style={[styles.actionRow, { borderBottomColor: t.border }]}
					testID={`${testID}-${r.key}`}
				>
					<Text style={[styles.actionIcon, { color: r.danger ? t.danger : t.accent }]}>{r.icon}</Text>
					<Text style={[styles.actionLabel, { color: r.danger ? t.danger : t.ink }]}>{r.label}</Text>
					{r.hint ? (
						<Text style={[styles.actionHint, { color: t.muted }]} numberOfLines={1}>
							{r.hint}
						</Text>
					) : null}
				</Touchable>
			))}
		</View>
	);
}

/**
 * A small-caps label over a text field.
 *
 * @param props.label - The label (also the field's screen reader label).
 * @param props.multiline - A tall field for longer text.
 * @param props - Other TextInput props (value, onChangeText, placeholder, testID…); the label gets `${testID}-label`.
 *   Tapping the label closes the keyboard (the popup's scroll view does that for taps outside a field).
 * @returns The field.
 */
export function LabelledField({ label, multiline, ...props }: { label: string; multiline?: boolean } & TextInputProps) {
	const t = useTheme();
	return (
		<View>
			<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]} testID={props.testID ? `${props.testID}-label` : undefined}>
				{label}
			</Text>
			<TextInput
				placeholderTextColor={t.muted}
				accessibilityLabel={label}
				multiline={multiline}
				textAlignVertical={multiline ? "top" : "center"}
				{...props}
				style={[styles.input, multiline && styles.tall, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
			/>
		</View>
	);
}

export const notesStyles = StyleSheet.create({
	form: { gap: 10 },
	buttons: { flexDirection: "row", gap: 10, marginTop: 4 },
	flex: { flex: 1 },
	body: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24 },
	tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
});

const styles = StyleSheet.create({
	actions: { borderRadius: radii.sm },
	actionRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
	actionIcon: { fontSize: 18, width: 22, textAlign: "center" },
	actionLabel: { fontFamily: FONTS.body, fontSize: 18 },
	actionHint: { flex: 1, textAlign: "right", fontFamily: FONTS.body, fontSize: 14 },
	label: { fontSize: 15, marginBottom: 4 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	tall: { minHeight: 110 },
});
