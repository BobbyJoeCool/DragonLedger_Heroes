/** The form for a custom condition: its name, and its text, which the sheet reads its effects from. */

import React from "react";
import { Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import type { EntryFields } from "../../db/customEntryDb";
import { LabelledField, notesStyles } from "../notes/notesShared";

/** What a custom entry's form gets, whatever its kind. */
export interface EntryFormProps {
	/** What the form says now, by column. */
	values: EntryFields;
	/** Called with the columns that change. */
	onChange: (change: EntryFields) => void;
	/** Nothing can be typed: what the form says is being saved. */
	locked: boolean;
}

/**
 * The condition form.
 *
 * @param props - See {@link EntryFormProps}.
 * @returns The fields.
 */
export function ConditionForm({ values, onChange, locked }: EntryFormProps) {
	const t = useTheme();
	return (
		<View style={notesStyles.form}>
			<LabelledField label="Name" value={String(values.name ?? "")} onChangeText={(name) => onChange({ name })} placeholder="Hexed" editable={!locked} testID="custom-name" />
			<LabelledField
				label="What it does"
				value={String(values.description ?? "")}
				onChangeText={(description) => onChange({ description })}
				placeholder="You have Disadvantage on ability checks."
				multiline
				editable={!locked}
				testID="custom-description"
			/>
			<Text style={[notesStyles.body, { color: t.muted }]}>
				Write it the way the rules do and the sheet counts it: “You have Disadvantage on attack rolls.” “Your Speed is 0.” “You have the Incapacitated condition.”
			</Text>
		</View>
	);
}
