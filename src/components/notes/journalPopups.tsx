/**
 * The Notes pane's journal popups (docs/UI_DESIGN.md, "Notes pane"; board 24):
 * the note editor (new and edit), reading a note, and the long-press actions
 * (pin, retag, delete).
 */

import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Button, Chip, type PopupController } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { useCharacterStore } from "../../store/characterStore";
import { newId } from "../../utils/uuid";
import { journalTags, newNoteDraft, noteMeta, shortDate, startOfDay, toggleTag, type NoteDraft } from "../../engine/journal";
import type { CharacterNote } from "../../types/character";
import { ActionList, LabelledField, notesStyles, type NotesAction } from "./notesShared";

/**
 * Saves a note: a new one (with a fresh id, sorted last) or changes to an existing one.
 *
 * Side effect: writes characterNotes.
 *
 * @param draft - The note's fields.
 * @param existing - The note being edited, or null for a new one.
 * @returns Resolves when saved.
 */
export async function saveNote(draft: NoteDraft, existing: CharacterNote | null): Promise<void> {
	const store = useCharacterStore.getState();
	const characterId = store.activeCharacterId;
	if (!characterId) return;
	await store.upsertNote({
		id: existing?.id ?? newId(),
		characterId,
		title: draft.title.trim() || "Untitled",
		body: draft.body,
		sortOrder: existing?.sortOrder ?? store.activeNotes.length,
		tags: draft.tags,
		pinned: existing?.pinned ?? false,
		noteDate: draft.noteDate,
		sessionNumber: draft.sessionNumber,
	});
}

/**
 * Saves a note with one field changed (pin).
 *
 * Side effect: writes characterNotes.
 *
 * @param note - The note.
 * @param change - The fields to change.
 * @returns Resolves when saved.
 */
async function updateNote(note: CharacterNote, change: Partial<CharacterNote>): Promise<void> {
	const { updatedAt: _updatedAt, ...rest } = { ...note, ...change };
	await useCharacterStore.getState().upsertNote(rest);
}

/**
 * Opens the note editor: a new note (date, session number and Session tag
 * filled in) or an existing one.
 *
 * Side effects: opens a popup; Save writes the note.
 *
 * @param popup - The popup controller.
 * @param note - The note to edit, or null for a new one.
 */
export function openNoteEditor(popup: PopupController, note: CharacterNote | null): void {
	const notes = useCharacterStore.getState().activeNotes;
	const draft: NoteDraft = note
		? { title: note.title, body: note.body, tags: note.tags, noteDate: note.noteDate ?? startOfDay(note.updatedAt), sessionNumber: note.sessionNumber }
		: newNoteDraft(notes, Date.now());
	let close = () => {};
	close = popup.open({
		title: note ? "Edit note" : "New note",
		subtitle: "Journal",
		testID: "note-editor",
		children: (
			<NoteForm
				initial={draft}
				tags={journalTags(notes)}
				onCancel={() => close()}
				onSave={(d) => {
					close();
					void saveNote(d, note);
				}}
			/>
		),
	});
}

/**
 * The note editor's fields.
 *
 * @param props.initial - The starting fields.
 * @param props.tags - Tags to offer.
 * @param props.onCancel - Called by Cancel.
 * @param props.onSave - Called by Save with the fields.
 * @returns The form.
 */
function NoteForm({ initial, tags, onCancel, onSave }: { initial: NoteDraft; tags: string[]; onCancel: () => void; onSave: (d: NoteDraft) => void }) {
	const t = useTheme();
	const [draft, setDraft] = useState(initial);
	const [newTag, setNewTag] = useState<string | null>(null);
	const offered = [...tags, ...draft.tags.filter((tag) => !tags.some((o) => o.toLowerCase() === tag.toLowerCase()))];
	const today = startOfDay(Date.now()) === draft.noteDate;
	/**
	 * Adds the typed tag and closes the tag field.
	 */
	const addTag = () => {
		if (newTag?.trim()) setDraft((d) => ({ ...d, tags: toggleTag(d.tags.filter((x) => x.toLowerCase() !== newTag.trim().toLowerCase()), newTag) }));
		setNewTag(null);
	};
	return (
		<View style={notesStyles.form}>
			<LabelledField label="Title" value={draft.title} onChangeText={(title) => setDraft((d) => ({ ...d, title }))} testID="note-title" />
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Text style={{ color: t.accent, fontFamily: t.fontDisplay, fontSize: 15, marginBottom: 4 }}>Date</Text>
					<Text style={[notesStyles.body, { color: t.ink }]} testID="note-date">{`${shortDate(draft.noteDate)}${today ? " (today)" : ""}`}</Text>
				</View>
				<View style={notesStyles.flex}>
					<LabelledField
						label="Session"
						value={draft.sessionNumber === null ? "" : String(draft.sessionNumber)}
						onChangeText={(v) => {
							const n = parseInt(v.replace(/\D/g, ""), 10);
							setDraft((d) => ({ ...d, sessionNumber: Number.isFinite(n) ? n : null }));
						}}
						keyboardType="number-pad"
						testID="note-session"
					/>
				</View>
			</View>
			<Text style={{ color: t.accent, fontFamily: t.fontDisplay, fontSize: 15 }}>Tags</Text>
			<View style={notesStyles.tags}>
				{offered.map((tag) => (
					<Chip
						key={tag}
						label={tag}
						size="md"
						variant={draft.tags.some((x) => x.toLowerCase() === tag.toLowerCase()) ? "filled" : "outline"}
						onPress={() => setDraft((d) => ({ ...d, tags: toggleTag(d.tags, tag) }))}
						testID={`note-tag-${tag}`}
					/>
				))}
				{newTag === null ? (
					<Chip label="+ Tag" size="md" variant="outline" onPress={() => setNewTag("")} testID="note-tag-add" />
				) : (
					<TextInput
						value={newTag}
						onChangeText={setNewTag}
						onSubmitEditing={addTag}
						onBlur={addTag}
						autoFocus
						placeholder="New tag"
						placeholderTextColor={t.muted}
						accessibilityLabel="New tag"
						style={{ borderWidth: 1, borderColor: t.border, borderRadius: 16, paddingHorizontal: 10, minWidth: 90, color: t.ink }}
						testID="note-tag-input"
					/>
				)}
			</View>
			<LabelledField
				label="Note"
				value={draft.body}
				onChangeText={(body) => setDraft((d) => ({ ...d, body }))}
				placeholder="Start writing…"
				multiline
				testID="note-body"
			/>
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onCancel} testID="note-cancel" />
				</View>
				<View style={notesStyles.flex}>
					<Button label="Save" onPress={() => onSave(draft)} testID="note-save" />
				</View>
			</View>
		</View>
	);
}

/**
 * Opens a note to read, with Delete and Edit.
 *
 * Side effects: opens a popup; Edit opens the editor, Delete asks first.
 *
 * @param popup - The popup controller.
 * @param note - The note.
 */
export function openNote(popup: PopupController, note: CharacterNote): void {
	popup.open({
		title: note.title,
		subtitle: noteMeta(note).replace(/S(\d+)/, "Session $1") || "Journal",
		testID: "note-view",
		children: <NoteBody note={note} />,
		actions: [
			{ label: "Delete", variant: "secondary", onPress: () => openDeleteNote(popup, note) },
			{ label: "Edit", onPress: () => openNoteEditor(popup, note) },
		],
	});
}

/**
 * A note's tags and text.
 *
 * @param props.note - The note.
 * @returns The body.
 */
function NoteBody({ note }: { note: CharacterNote }) {
	const t = useTheme();
	return (
		<View style={notesStyles.form}>
			{note.tags.length ? (
				<View style={notesStyles.tags}>
					{note.tags.map((tag) => (
						<Chip key={tag} label={tag} size="sm" />
					))}
				</View>
			) : null}
			<Text style={[notesStyles.body, { color: note.body ? t.ink : t.muted }]} testID="note-view-body">
				{note.body || "Nothing written yet."}
			</Text>
		</View>
	);
}

/**
 * Opens a note's long-press actions: pin, retag, delete.
 *
 * Side effects: opens a popup; actions save or delete the note.
 *
 * @param popup - The popup controller.
 * @param note - The note.
 */
export function openNoteActions(popup: PopupController, note: CharacterNote): void {
	const rows: NotesAction[] = [
		{ key: "pin", icon: "📌", label: note.pinned ? "Unpin" : "Pin", hint: note.pinned ? undefined : "lists it first", run: () => void updateNote(note, { pinned: !note.pinned }) },
		{ key: "retag", icon: "#", label: "Retag", run: () => openNoteEditor(popup, note) },
		{ key: "delete", icon: "✕", label: "Delete", danger: true, run: () => openDeleteNote(popup, note) },
	];
	let close = () => {};
	close = popup.open({
		title: note.title,
		subtitle: "Note actions",
		testID: "note-actions",
		children: (
			<ActionList
				rows={rows}
				testID="note-action"
				onPick={(r) => {
					close();
					r.run();
				}}
			/>
		),
	});
}

/**
 * Asks before deleting a note.
 *
 * Side effects: opens a popup; Delete removes the note.
 *
 * @param popup - The popup controller.
 * @param note - The note.
 */
function openDeleteNote(popup: PopupController, note: CharacterNote): void {
	popup.open({
		title: `Delete “${note.title}”?`,
		subtitle: "Journal",
		testID: "note-delete",
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{ label: "Delete", onPress: () => void useCharacterStore.getState().removeNote(note.id) },
		],
	});
}
