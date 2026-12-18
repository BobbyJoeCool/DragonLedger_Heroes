import React, { useCallback, useState } from "react";
import { newId } from "../../../utils/uuid";
import { View, Text, ScrollView, Pressable, TextInput, StyleSheet, Alert } from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";

export function NotesScreen() {
	const t = useTheme();
	const charId = useCharacterStore((s) => s.activeCharacterId);
	const notes = useCharacterStore((s) => s.activeNotes);
	const upsertNote = useCharacterStore((s) => s.upsertNote);
	const removeNote = useCharacterStore((s) => s.removeNote);

	const [editingId, setEditingId] = useState<string | null>(null);
	const [editTitle, setEditTitle] = useState("");
	const [editBody, setEditBody] = useState("");

	if (!charId) return null;

	const handleNew = useCallback(() => {
		const id = newId();
		setEditingId(id);
		setEditTitle("");
		setEditBody("");
	}, []);

	const handleEdit = useCallback(
		(note: (typeof notes)[number]) => {
			setEditingId(note.id);
			setEditTitle(note.title);
			setEditBody(note.body);
		},
		[],
	);

	const handleSave = useCallback(() => {
		if (!editingId) return;
		upsertNote({
			id: editingId,
			characterId: charId,
			title: editTitle || "Untitled",
			body: editBody,
			sortOrder: notes.length,
		});
		setEditingId(null);
	}, [editingId, editTitle, editBody, charId, notes.length, upsertNote]);

	const handleDelete = useCallback(
		(id: string, title: string) => {
			Alert.alert("Delete Note", `Delete "${title}"?`, [
				{ text: "Cancel", style: "cancel" },
				{ text: "Delete", style: "destructive", onPress: () => removeNote(id) },
			]);
		},
		[removeNote],
	);

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			{editingId ? (
				<Card>
					<TextInput
						style={[typography.h3, styles.titleInput, { color: t.text, borderColor: t.border }]}
						value={editTitle}
						onChangeText={setEditTitle}
						placeholder="Title"
						placeholderTextColor={t.textMuted}
					/>
					<TextInput
						style={[typography.body, styles.bodyInput, { color: t.text, borderColor: t.border }]}
						value={editBody}
						onChangeText={setEditBody}
						placeholder="Write your note..."
						placeholderTextColor={t.textMuted}
						multiline
					/>
					<View style={styles.editActions}>
						<Pressable style={[styles.btn, { backgroundColor: t.accent }]} onPress={handleSave}>
							<Text style={[typography.bodySmall, { color: t.accentText, fontWeight: "600" }]}>Save</Text>
						</Pressable>
						<Pressable style={[styles.btn, { borderColor: t.border, borderWidth: 1 }]} onPress={() => setEditingId(null)}>
							<Text style={[typography.bodySmall, { color: t.textSecondary }]}>Cancel</Text>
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
						<Text style={[typography.body, { color: t.text, fontWeight: "600" }]}>{note.title}</Text>
						{note.body.length > 0 && (
							<Text style={[typography.bodySmall, { color: t.textSecondary, marginTop: spacing.xs }]} numberOfLines={3}>
								{note.body}
							</Text>
						)}
					</Card>
				</Pressable>
			))}

			{notes.length === 0 && !editingId && (
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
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
