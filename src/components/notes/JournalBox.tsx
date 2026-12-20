/**
 * The Notes pane's Journal box: search, + New note, tag filters, then the
 * notes (pinned first, newest next). Tap opens a note; long press pins,
 * retags or deletes it.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Chip, EmptyState, SubBox, usePopup } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { journalTags, noteMeta, visibleNotes } from "../../engine/journal";
import type { CharacterNote } from "../../types/character";
import { openNote, openNoteActions, openNoteEditor } from "./journalPopups";
import { notesStyles } from "./notesShared";

/**
 * Renders the box.
 *
 * Side effects: the popups save and delete notes.
 *
 * @returns The box.
 */
export function JournalBox() {
	const t = useTheme();
	const popup = usePopup();
	const notes = useCharacterStore((s) => s.activeNotes);
	const [query, setQuery] = useState("");
	const [tag, setTag] = useState<string | null>(null);
	const shown = visibleNotes(notes, query, tag);
	return (
		<SubBox label="Journal" testID="journal-box" style={styles.box}>
			<View style={notesStyles.row}>
				<TextInput
					value={query}
					onChangeText={setQuery}
					placeholder="Search notes"
					placeholderTextColor={t.muted}
					accessibilityLabel="Search notes"
					style={[styles.search, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
					testID="journal-search"
				/>
				<Button label="+ New note" onPress={() => openNoteEditor(popup, null)} testID="journal-new" />
			</View>
			<View style={notesStyles.tags}>
				<Chip label="All" size="md" variant={tag === null ? "filled" : "outline"} onPress={() => setTag(null)} testID="journal-tag-all" />
				{journalTags(notes).map((name) => (
					<Chip
						key={name}
						label={name}
						size="md"
						variant={tag === name ? "filled" : "outline"}
						onPress={() => setTag(tag === name ? null : name)}
						testID={`journal-tag-${name}`}
					/>
				))}
			</View>
			{notes.length === 0 ? (
				<EmptyState
					title="No notes yet"
					message="Write down sessions, NPCs, quests and loot as you play."
					actions={[{ label: "+ New note", onPress: () => openNoteEditor(popup, null) }]}
					testID="journal-empty"
				/>
			) : shown.length === 0 ? (
				<Text style={[styles.none, { color: t.muted }]} testID="journal-no-match">
					No notes match.
				</Text>
			) : (
				shown.map((note) => <NoteRow key={note.id} note={note} onPress={() => openNote(popup, note)} onLongPress={() => openNoteActions(popup, note)} />)
			)}
		</SubBox>
	);
}

/**
 * One note in the list: title, date and session, first lines and tags.
 *
 * @param props.note - The note.
 * @param props.onPress - Opens it.
 * @param props.onLongPress - Opens its actions.
 * @returns The row.
 */
function NoteRow({ note, onPress, onLongPress }: { note: CharacterNote; onPress: () => void; onLongPress: () => void }) {
	const t = useTheme();
	const meta = note.pinned ? "pinned" : noteMeta(note);
	return (
		<Touchable
			onPress={onPress}
			onLongPress={onLongPress}
			longPressLabel="Pin, retag or delete"
			accessibilityLabel={`${note.pinned ? "Pinned, " : ""}${note.title}`}
			style={[styles.note, { borderBottomColor: t.border }]}
			testID={`journal-note-${note.id}`}
		>
			<View style={notesStyles.row}>
				<Text style={[styles.title, { color: t.ink }]} numberOfLines={1}>
					{note.pinned ? "📌 " : ""}
					{note.title}
				</Text>
				{meta ? <Text style={[styles.meta, { color: t.muted }]}>{meta}</Text> : null}
			</View>
			{note.body ? (
				<Text style={[styles.body, { color: t.ink }]} numberOfLines={2}>
					{note.body}
				</Text>
			) : null}
			{note.tags.length ? (
				<View style={notesStyles.tags}>
					{note.tags.map((name) => (
						<Chip key={name} label={name} size="sm" />
					))}
				</View>
			) : null}
		</Touchable>
	);
}

const styles = StyleSheet.create({
	box: { gap: 10 },
	search: { flex: 1, borderWidth: 1, borderRadius: radii.full, paddingHorizontal: 14, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	none: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	note: { paddingVertical: 10, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
	title: { flex: 1, fontFamily: FONTS.bodyBold, fontSize: 18 },
	meta: { fontFamily: FONTS.body, fontSize: 14 },
	body: { fontFamily: FONTS.body, fontSize: 16 },
});
