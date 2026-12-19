import React, { useCallback } from "react";
import { newId } from "../../../utils/uuid";
import { View, Text, ScrollView, Pressable, TextInput, StyleSheet, Alert } from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { useNoteDraftStore } from "../../../store/noteDraftStore";

/**
 * Lists the character's notes and edits one at a time. The note being edited
 * lives in the note draft store, so it survives switching tabs or moving the
 * Notes tab between panes.
 *
 * Side effects: saving writes the note to the database; a long press on a
 * note offers to delete it.
 *
 * @returns The notes page, or nothing when no character is loaded.
 */
export function NotesScreen() {
	const t = useTheme();
	const charId = useCharacterStore((s) => s.activeCharacterId);
	const notes = useCharacterStore((s) => s.activeNotes);
	const upsertNote = useCharacterStore((s) => s.upsertNote);
	const removeNote = useCharacterStore((s) => s.removeNote);

	const storedDraft = useNoteDraftStore((s) => s.draft);
	const startDraft = useNoteDraftStore((s) => s.start);
	const updateDraft = useNoteDraftStore((s) => s.update);
	const clearDraft = useNoteDraftStore((s) => s.clear);
	// A draft left from another character is not shown here.
	const draft = storedDraft && storedDraft.characterId === charId ? storedDraft : null;
	const editingId = draft?.noteId ?? null;
	const editTitle = draft?.title ?? "";
	const editBody = draft?.body ?? "";

	const handleNew = useCallback(() => {
		if (!charId) return;
		startDraft({ characterId: charId, noteId: newId(), title: "", body: "" });
	}, [charId, startDraft]);

	const handleEdit = useCallback(
		(note: (typeof notes)[number]) => {
			if (!charId) return;
			startDraft({ characterId: charId, noteId: note.id, title: note.title, body: note.body });
		},
		[charId, startDraft],
	);

	const handleSave = useCallback(() => {
		if (!editingId || !charId) return;
		const existing = notes.find((n) => n.id === editingId);
		upsertNote({
			id: editingId,
			characterId: charId,
			title: editTitle || "Untitled",
			body: editBody,
			sortOrder: existing?.sortOrder ?? notes.length,
		});
		clearDraft();
	}, [editingId, editTitle, editBody, charId, notes, upsertNote, clearDraft]);

	const handleDelete = useCallback(
		(id: string, title: string) => {
			Alert.alert("Delete Note", `Delete "${title}"?`, [
				{ text: "Cancel", style: "cancel" },
				{ text: "Delete", style: "destructive", onPress: () => removeNote(id) },
			]);
		},
		[removeNote],
	);

	if (!charId) return null;

	return (
		<ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={styles.content}>
			{editingId ? (
				<Card>
					<TextInput
						style={[typography.h3, styles.titleInput, { color: t.ink, borderColor: t.border }]}
						value={editTitle}
						onChangeText={(title) => updateDraft({ title })}
						placeholder="Title"
						placeholderTextColor={t.muted}
					/>
					<TextInput
						style={[typography.body, styles.bodyInput, { color: t.ink, borderColor: t.border }]}
						value={editBody}
						onChangeText={(body) => updateDraft({ body })}
						placeholder="Write your note..."
						placeholderTextColor={t.muted}
						multiline
					/>
					<View style={styles.editActions}>
						<Pressable style={[styles.btn, { backgroundColor: t.accent }]} onPress={handleSave}>
							<Text style={[typography.bodySmall, { color: t.surface, fontWeight: "600" }]}>Save</Text>
						</Pressable>
						<Pressable style={[styles.btn, { borderColor: t.border, borderWidth: 1 }]} onPress={clearDraft}>
							<Text style={[typography.bodySmall, { color: t.muted }]}>Cancel</Text>
						</Pressable>
					</View>
				</Card>
			) : (
				<Pressable style={[styles.newBtn, { borderColor: t.accent }]} onPress={handleNew}>
					<Text style={[typography.body, { color: t.accent, fontWeight: "600" }]}>+ New Note</Text>
				</Pressable>
			)}

			{notes.map((note) => (
				<Pressable key={note.id} onPress={() => handleEdit(note)} onLongPress={() => handleDelete(note.id, note.title)}>
					<Card style={styles.noteCard}>
						<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>{note.title}</Text>
						{note.body.length > 0 && (
							<Text style={[typography.bodySmall, { color: t.muted, marginTop: spacing.xs }]} numberOfLines={3}>
								{note.body}
							</Text>
						)}
					</Card>
				</Pressable>
			))}

			{notes.length === 0 && !editingId && (
				<Text style={[typography.body, styles.empty, { color: t.muted }]}>
					No notes yet. Tap + to add one.
				</Text>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	titleInput: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.sm, marginBottom: spacing.sm },
	bodyInput: { minHeight: 120, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, padding: spacing.sm, textAlignVertical: "top" },
	editActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
	btn: { flex: 1, alignItems: "center", paddingVertical: spacing.md, borderRadius: radii.md },
	newBtn: { alignItems: "center", paddingVertical: spacing.md, borderRadius: radii.md, borderWidth: 1, marginBottom: spacing.lg },
	noteCard: { marginBottom: spacing.sm },
	empty: { textAlign: "center", marginTop: 64 },
});
