/**
 * Home's popups: the card ⋮ menu, Edit (name and tagline), Card color (live
 * mini-card, swatches, custom hex, marble switch), Delete, and the
 * Create New menu.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Chip, Switch, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { ActionList, LabelledField, notesStyles, type NotesAction } from "../notes/notesShared";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { CARD_SWATCHES, cardColorOf, cardMarbleOf, normalizeHex, type CardText } from "../../engine/home";
import type { Character } from "../../types/character";
import { CharacterCard } from "./CharacterCard";
import { CARD_GOLD } from "./cardArt";

/** What the card menu's rows do. */
export interface CardMenuHandlers {
	onEdit: () => void;
	onColor: () => void;
	onExport: () => void;
	/** Imports the character's kept file again; left out for characters that weren't imported. */
	onImportAgain?: () => void;
	onReorder: () => void;
	onDelete: () => void;
}

/**
 * Opens a card's ⋮ menu: Edit, Card color, Export as JSON, Import again (imported characters), Reorder, Delete.
 *
 * @param popup - The popup controller.
 * @param name - The character's name (the popup title).
 * @param handlers - What each row does; the menu closes first.
 */
export function openCardMenu(popup: PopupController, name: string, handlers: CardMenuHandlers): void {
	const rows: NotesAction[] = [
		{ key: "edit", icon: "✎", label: "Edit", hint: "name and tagline", run: handlers.onEdit },
		{ key: "color", icon: "◆", label: "Card color", run: handlers.onColor },
		{ key: "export", icon: "⇪", label: "Export as JSON", run: handlers.onExport },
		...(handlers.onImportAgain ? [{ key: "import-again", icon: "⤓", label: "Import again", hint: "as a new character", run: handlers.onImportAgain }] : []),
		{ key: "reorder", icon: "⇄", label: "Reorder", run: handlers.onReorder },
		{ key: "delete", icon: "✕", label: "Delete", danger: true, run: handlers.onDelete },
	];
	let close = () => {};
	close = popup.open({
		title: name,
		subtitle: "Card",
		testID: "card-menu",
		children: (
			<ActionList
				rows={rows}
				testID="card-menu"
				onPick={(r) => {
					close();
					r.run();
				}}
			/>
		),
	});
}

/**
 * Opens the Edit popup for a card's name and tagline.
 *
 * Side effect: Save writes the character's name and details.
 *
 * @param popup - The popup controller.
 * @param character - The character.
 * @param onError - Called with a message if the save fails.
 */
export function openEditCard(popup: PopupController, character: Character, onError: (message: string) => void): void {
	let close = () => {};
	close = popup.open({
		title: "Edit card",
		subtitle: character.name,
		testID: "edit-card",
		children: (
			<EditCardForm
				name={character.name}
				tagline={character.details.tagline ?? ""}
				onCancel={() => close()}
				onSave={(name, tagline) => {
					close();
					const details = { ...character.details };
					if (tagline.trim()) details.tagline = tagline.trim();
					else delete details.tagline;
					useCharacterStore
						.getState()
						.updateListedCharacter(character.id, { name: name.trim(), details })
						.catch(() => onError("Couldn't save the card. Try again."));
				}}
			/>
		),
	});
}

/**
 * The Edit popup's fields and buttons.
 *
 * @param props.name - The saved name.
 * @param props.tagline - The saved tagline.
 * @param props.onCancel - Called by Cancel.
 * @param props.onSave - Called by Save with the name and tagline (Save is off while the name is blank).
 * @returns The form.
 */
function EditCardForm({ name, tagline, onCancel, onSave }: { name: string; tagline: string; onCancel: () => void; onSave: (name: string, tagline: string) => void }) {
	const [nameText, setNameText] = useState(name);
	const [taglineText, setTaglineText] = useState(tagline);
	return (
		<View style={notesStyles.form}>
			<LabelledField label="Name" value={nameText} onChangeText={setNameText} testID="edit-card-name" />
			<LabelledField label="Tagline" value={taglineText} onChangeText={setTaglineText} placeholder="One line about them" testID="edit-card-tagline" />
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onCancel} testID="edit-card-cancel" />
				</View>
				<View style={notesStyles.flex}>
					<Button label="Save" disabled={!nameText.trim()} onPress={() => onSave(nameText, taglineText)} testID="edit-card-save" />
				</View>
			</View>
		</View>
	);
}

/**
 * Opens the Card color popup. Each change saves at once and shows on the mini card.
 *
 * Side effect: changes write the character's details.
 *
 * @param popup - The popup controller.
 * @param characterId - The character.
 * @param text - What the mini card says.
 * @param classKey - Icon key of the primary class.
 * @param onError - Called with a message if a save fails.
 */
export function openCardColor(popup: PopupController, characterId: string, text: CardText, classKey: string, onError: (message: string) => void): void {
	popup.open({
		title: "Card color",
		testID: "card-color",
		children: <CardColorEditor characterId={characterId} text={text} classKey={classKey} onError={onError} />,
		actions: [{ label: "Done", variant: "secondary" }],
	});
}

/**
 * The Card color popup's body: live mini card, 8 swatches, custom hex and the
 * marble switch. Reads the character from the store so the preview follows saves.
 *
 * Side effect: each change writes the character's details.
 *
 * @param props.characterId - The character.
 * @param props.text - What the mini card says.
 * @param props.classKey - Icon key of the primary class.
 * @param props.onError - Called with a message if a save fails.
 * @returns The editor, or nothing once the character is gone.
 */
function CardColorEditor({ characterId, text, classKey, onError }: { characterId: string; text: CardText; classKey: string; onError: (message: string) => void }) {
	const t = useTheme();
	const character = useCharacterStore((s) => s.characters.find((c) => c.id === characterId));
	const [hex, setHex] = useState("");
	if (!character) return null;
	const color = cardColorOf(character);
	const marble = cardMarbleOf(character);

	/**
	 * Saves new card details on top of the current ones.
	 *
	 * @param change - The fields to change.
	 */
	const save = (change: { cardColor?: string; cardMarble?: boolean }) => {
		useCharacterStore
			.getState()
			.updateListedCharacter(characterId, { details: { ...character.details, ...change } })
			.catch(() => onError("Couldn't save the card color. Try again."));
	};

	const typed = normalizeHex(hex);
	return (
		<View style={styles.colorBody}>
			<View style={styles.preview} testID="card-color-preview">
				<CharacterCard id={character.id} name={character.name} text={text} classKey={classKey} color={color} marble={marble} width={150} />
			</View>
			<View style={styles.colorSide}>
				<View style={styles.swatches}>
					{CARD_SWATCHES.map((s) => {
						const hexValue = normalizeHex(s.hex) ?? s.hex;
						const selected = hexValue === color;
						return (
							<Touchable
								key={s.key}
								onPress={() => save({ cardColor: hexValue })}
								accessibilityRole="radio"
								// iOS reports a radio's checked state only as spoken text; selected is a real trait.
								accessibilityState={{ checked: selected, selected }}
								accessibilityLabel={s.label}
								style={[styles.swatch, { backgroundColor: s.hex, borderColor: selected ? t.ink : t.border, borderWidth: selected ? 3 : 1 }]}
								testID={`card-color-${s.key}`}
							>
								{selected ? <Text style={styles.check}>✓</Text> : null}
							</Touchable>
						);
					})}
				</View>
				<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Custom</Text>
				<View style={styles.hexRow}>
					<View style={[styles.hexDot, { backgroundColor: typed ?? color, borderColor: t.border }]} />
					<TextInput
						value={hex}
						onChangeText={setHex}
						placeholder={color}
						placeholderTextColor={t.muted}
						autoCapitalize="none"
						autoCorrect={false}
						accessibilityLabel="Custom hex color"
						style={[styles.hexInput, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
						testID="card-color-hex"
					/>
					<Button label="Use" size="sm" disabled={!typed} onPress={() => typed && save({ cardColor: typed })} testID="card-color-hex-use" />
				</View>
				{hex && !typed ? <Text style={[styles.hint, { color: t.danger }]}>Use 3 or 6 hex digits, like #1f4e8c.</Text> : null}
				<View style={[notesStyles.row, styles.marbleRow]}>
					<Text style={[styles.marbleLabel, { color: t.ink }]}>Marble texture</Text>
					<Switch value={marble} onValueChange={(v) => save({ cardMarble: v })} accessibilityLabel="Marble texture" testID="card-color-marble" />
				</View>
			</View>
		</View>
	);
}

/**
 * Asks before deleting a character.
 *
 * Side effect: Delete removes the character and everything that belongs to it.
 *
 * @param popup - The popup controller.
 * @param character - The character.
 * @param onError - Called with a message if the delete fails.
 */
export function openDeleteCharacter(popup: PopupController, character: Character, onError: (message: string) => void): void {
	popup.open({
		title: `Delete ${character.name}?`,
		testID: "delete-character",
		children: <DeleteBody />,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Delete",
				onPress: () => {
					useCharacterStore
						.getState()
						.deleteCharacter(character.id)
						.catch(() => onError(`Couldn't delete ${character.name}. Try again.`));
				},
			},
		],
	});
}

/**
 * The Delete popup's warning text, in the theme's muted ink.
 *
 * @returns The text.
 */
function DeleteBody() {
	const t = useTheme();
	return (
		<Text style={[notesStyles.body, { color: t.muted }]}>
			This removes the character, their notes and their roll history from this device. It can't be undone.
		</Text>
	);
}

/**
 * Opens the Create New menu: Character Builder, Import character, or Custom content.
 *
 * @param popup - The popup controller.
 * @param onBuilder - Opens the Character Builder; the menu closes first.
 * @param onImport - Opens Import; the menu closes first.
 * @param onCustom - Asks what kind of custom content to write; the menu closes first.
 */
export function openCreateNew(popup: PopupController, onBuilder: () => void, onImport: () => void, onCustom: () => void): void {
	let close = () => {};
	close = popup.open({
		title: "Create new",
		testID: "create-new",
		children: (
			<CreateNewBody
				onBuilder={() => {
					close();
					onBuilder();
				}}
				onImport={() => {
					close();
					onImport();
				}}
				onCustom={() => {
					close();
					onCustom();
				}}
			/>
		),
	});
}

/**
 * The Create New menu's three rows.
 *
 * @param props.onBuilder - Called by the Character Builder row.
 * @param props.onImport - Called by the Import character row.
 * @param props.onCustom - Called by the Custom content row.
 * @returns The rows.
 */
function CreateNewBody({ onBuilder, onImport, onCustom }: { onBuilder: () => void; onImport: () => void; onCustom: () => void }) {
	const t = useTheme();
	return (
		<View style={[styles.createList, { backgroundColor: t.surface }]}>
			<Touchable onPress={onBuilder} accessibilityLabel="Character Builder" style={[styles.createRow, { borderBottomColor: t.border }]} testID="create-new-builder">
				<Text style={[styles.createIcon, { color: t.accent }]}>👤</Text>
				<View style={styles.flex}>
					<Text style={[styles.createTitle, { color: t.ink }]}>Character Builder</Text>
					<Text style={[styles.createText, { color: t.muted }]}>Step by step: species, class, background, scores</Text>
				</View>
			</Touchable>
			<Touchable onPress={onImport} accessibilityLabel="Import character" style={[styles.createRow, { borderBottomColor: t.border }]} testID="create-new-import">
				<Text style={[styles.createIcon, { color: t.accent }]}>⤓</Text>
				<View style={styles.flex}>
					<Text style={[styles.createTitle, { color: t.ink }]}>Import character</Text>
					<View style={styles.badges}>
						<Chip label="Dragon Ledger JSON" />
						<Chip label="Fight Club 5e" />
						<Chip label="Character Craft" />
					</View>
					<Text style={[styles.more, { color: t.muted }]}>More apps coming soon</Text>
				</View>
			</Touchable>
			<Touchable onPress={onCustom} accessibilityLabel="Custom content" style={styles.createRow} testID="create-new-custom">
				<Text style={[styles.createIcon, { color: t.accent }]}>✎</Text>
				<View style={styles.flex}>
					<Text style={[styles.createTitle, { color: t.ink }]}>Custom content…</Text>
					<Text style={[styles.createText, { color: t.muted }]}>Write your own entry for the Compendium</Text>
				</View>
			</Touchable>
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	colorBody: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
	preview: { alignItems: "center" },
	colorSide: { flex: 1, minWidth: 220, gap: 8 },
	swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
	swatch: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
	check: { color: "#FFFFFF", fontSize: 20, fontFamily: FONTS.bodyBold },
	label: { fontSize: 15, marginTop: 6 },
	hexRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	hexDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1 },
	hexInput: { flex: 1, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 6, fontFamily: FONTS.body, fontSize: 17 },
	hint: { fontFamily: FONTS.body, fontSize: 14 },
	marbleRow: { marginTop: 8 },
	marbleLabel: { fontFamily: FONTS.body, fontSize: 18 },
	createList: { borderRadius: radii.sm },
	createRow: { flexDirection: "row", gap: 12, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "transparent" },
	createIcon: { fontSize: 22, width: 28, textAlign: "center", color: CARD_GOLD },
	createTitle: { fontFamily: FONTS.bodySemiBold, fontSize: 19 },
	createText: { fontFamily: FONTS.body, fontSize: 15 },
	badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
	more: { fontFamily: FONTS.bodyItalic, fontSize: 15, marginTop: 6 },
});
