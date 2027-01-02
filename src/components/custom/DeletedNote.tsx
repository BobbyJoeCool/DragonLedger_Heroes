/** The note on a character's entry that was deleted from the Compendium, with a button that puts it back. */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { putBackEntry } from "../../data/customEntries";
import type { CustomKind } from "../../engine/customEntries";
import { useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/tokens";
import { notesStyles } from "../notes/notesShared";
import { Button } from "../ui";

/**
 * The note. Show it only for a deleted entry: it goes by itself when the entry is back.
 *
 * Side effect: the button puts the entry back in the Compendium.
 *
 * @param props.kind - The entry's kind.
 * @param props.id - The entry's id.
 * @param props.brought - Its name, when the character only has it through another entry.
 * @returns The note.
 */
export function DeletedNote({ kind, id, brought }: { kind: CustomKind; id: string; brought?: string }) {
	const t = useTheme();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);

	/**
	 * Puts the entry back, or says that it didn't work.
	 *
	 * Side effect: updates the entry.
	 */
	const putBack = () => {
		setBusy(true);
		setFailed(false);
		putBackEntry(kind, id)
			.catch(() => setFailed(true))
			.finally(() => setBusy(false));
	};

	return (
		<View style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]} testID="deleted-note">
			<Text style={[notesStyles.body, { color: t.ink }]}>{brought ? `${brought}, which this brings, was deleted from the Compendium. It still works here.` : "Deleted from the Compendium. It still works here."}</Text>
			{failed ? (
				<Text style={[notesStyles.body, { color: t.danger }]} testID="deleted-note-failed">
					Couldn't put it back. Try again.
				</Text>
			) : null}
			<Button label="Put it back" size="sm" variant="secondary" disabled={busy} onPress={putBack} testID="deleted-note-put-back" />
		</View>
	);
}

const styles = StyleSheet.create({
	note: { gap: spacing.sm, borderWidth: 1, borderRadius: radii.sm, padding: spacing.md, marginBottom: spacing.sm, alignItems: "flex-start" },
});
