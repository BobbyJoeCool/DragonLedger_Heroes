/**
 * The Notes pane's Character box: background, details edited inline
 * (alignment, age, height · weight, eyes · hair · skin, faith) and the
 * Personality, Ideals, Bonds, Flaws, Appearance and Backstory cards, each
 * opening an editor.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, SubBox, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import type { CharacterDetails } from "../../types/character";
import { LabelledField, notesStyles } from "./notesShared";

type DetailKey = "alignment" | "age" | "height" | "weight" | "eyes" | "hair" | "skin" | "faith";
type CardKey = "personality" | "ideals" | "bonds" | "flaws" | "appearance" | "backstory";

/** Detail lines: a label and the fields on that line. */
const DETAIL_LINES: { label: string; keys: DetailKey[] }[] = [
	{ label: "Alignment", keys: ["alignment"] },
	{ label: "Age", keys: ["age"] },
	{ label: "Height · Weight", keys: ["height", "weight"] },
	{ label: "Eyes · Hair · Skin", keys: ["eyes", "hair", "skin"] },
	{ label: "Faith", keys: ["faith"] },
];

const CARDS: { key: CardKey; label: string; placeholder: (name: string) => string }[] = [
	{ key: "personality", label: "Personality", placeholder: () => "[trait]" },
	{ key: "ideals", label: "Ideals", placeholder: () => "[ideal]" },
	{ key: "bonds", label: "Bonds", placeholder: () => "[bond]" },
	{ key: "flaws", label: "Flaws", placeholder: () => "[flaw]" },
	{ key: "appearance", label: "Appearance", placeholder: (name) => `[Tap to write how ${name} looks]` },
	{ key: "backstory", label: "Backstory", placeholder: (name) => `[Tap to write ${name}’s story]` },
];

/** What the editor prompts for each card. */
const PROMPTS: Record<CardKey, (name: string) => string> = {
	personality: (name) => `[Describe how ${name} acts]`,
	ideals: (name) => `[Write what ${name} believes in]`,
	bonds: (name) => `[Write what ties ${name} to the world]`,
	flaws: (name) => `[Write ${name}’s weakness]`,
	appearance: (name) => `[Write how ${name} looks]`,
	backstory: (name) => `[Write ${name}’s story]`,
};

/** Detail saves run one after another, so they reach the database in order. */
let detailQueue: Promise<void> = Promise.resolve();

/** Details with saves still queued, by character id: later edits build on these. */
const pendingDetails = new Map<string, CharacterDetails>();

/**
 * Saves one field of the active character's details. The new details are
 * worked out at once (on top of any save still queued for that character) and
 * written in order, against the character the edit was made on, so quick
 * edits all stick and switching characters can't move one to another.
 *
 * Side effect: writes characters.details.
 *
 * @param key - The field.
 * @param value - Its new text.
 * @returns Resolves when this save is done; at once with no active character.
 */
export function saveDetail(key: Exclude<keyof CharacterDetails, "cardMarble">, value: string): Promise<void> {
	const character = useCharacterStore.getState().activeCharacter;
	if (!character) return Promise.resolve();
	const id = character.id;
	const details = { ...(pendingDetails.get(id) ?? character.details ?? {}) };
	if (value.trim()) details[key] = value.trim();
	else delete details[key];
	pendingDetails.set(id, details);
	detailQueue = detailQueue
		.catch(() => {})
		.then(() => useCharacterStore.getState().saveDetails(details, id))
		.finally(() => {
			if (pendingDetails.get(id) === details) pendingDetails.delete(id);
		});
	return detailQueue;
}

/**
 * Renders the box.
 *
 * @param props.backgroundName - The background's name, or null.
 * @returns The box, or nothing before the character loads.
 */
export function CharacterBox({ backgroundName }: { backgroundName: string | null }) {
	const t = useTheme();
	const popup = usePopup();
	const character = useCharacterStore((s) => s.activeCharacter);
	if (!character) return null;
	const details = character.details ?? {};
	const name = character.name;
	return (
		<SubBox label="Character" testID="character-box" style={styles.box}>
			<View style={styles.line}>
				<Text style={[styles.label, { color: t.muted, fontFamily: t.fontDisplay }]}>Background</Text>
				<Text style={[styles.value, { color: t.ink }]} testID="character-background">
					{backgroundName ?? "—"}
				</Text>
			</View>
			{DETAIL_LINES.map((line) => (
				<View key={line.label} style={styles.line}>
					<Text style={[styles.label, { color: t.muted, fontFamily: t.fontDisplay }]}>{line.label}</Text>
					<View style={styles.fields}>
						{line.keys.map((key, i) => (
							<React.Fragment key={key}>
								{i > 0 ? <Text style={[styles.value, { color: t.muted }]}>·</Text> : null}
								<DetailField field={key} value={details[key] ?? ""} />
							</React.Fragment>
						))}
					</View>
				</View>
			))}
			<View style={styles.cards}>
				{CARDS.map((card) => (
					<Touchable
						key={card.key}
						onPress={() => openCardEditor(popup, card.key, card.label, details[card.key] ?? "", name)}
						accessibilityLabel={`${card.label}: ${details[card.key] || "empty"}`}
						style={[styles.card, card.key === "appearance" || card.key === "backstory" ? styles.wide : styles.half, { borderColor: t.border, backgroundColor: t.surface }]}
						testID={`character-card-${card.key}`}
					>
						<Text style={[styles.cardLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>{card.label}</Text>
						<Text style={[styles.cardText, { color: details[card.key] ? t.ink : t.muted }]} numberOfLines={card.key === "backstory" ? 6 : 3}>
							{details[card.key] || card.placeholder(name)}
						</Text>
					</Touchable>
				))}
			</View>
		</SubBox>
	);
}

/**
 * One inline detail field: saves when editing ends.
 *
 * @param props.field - The detail it edits.
 * @param props.value - The saved text.
 * @returns The field.
 */
function DetailField({ field, value }: { field: DetailKey; value: string }) {
	const t = useTheme();
	const [text, setText] = useState(value);
	useEffect(() => setText(value), [value]);
	return (
		<TextInput
			value={text}
			onChangeText={setText}
			onEndEditing={() => {
				if (text.trim() !== value) void saveDetail(field, text);
			}}
			placeholder={`[${field}]`}
			placeholderTextColor={t.muted}
			accessibilityLabel={field[0].toUpperCase() + field.slice(1)}
			style={[styles.input, { color: t.ink }]}
			testID={`character-detail-${field}`}
		/>
	);
}

/**
 * Opens a card's editor.
 *
 * Side effects: opens a popup; Save writes the character's details.
 *
 * @param popup - The popup controller.
 * @param key - The card.
 * @param label - Its name.
 * @param value - Its saved text.
 * @param name - The character's name (for the prompt).
 */
export function openCardEditor(popup: PopupController, key: CardKey, label: string, value: string, name: string): void {
	let close = () => {};
	close = popup.open({
		title: label,
		subtitle: "Character",
		testID: "card-editor",
		children: (
			<CardForm
				label={label}
				initial={value}
				placeholder={PROMPTS[key](name)}
				onCancel={() => close()}
				onSave={(text) => {
					close();
					void saveDetail(key, text);
				}}
			/>
		),
	});
}

/**
 * The card editor's field and buttons.
 *
 * @param props.label - The card's name.
 * @param props.initial - The saved text.
 * @param props.placeholder - The prompt shown when empty.
 * @param props.onCancel - Called by Cancel.
 * @param props.onSave - Called by Save with the text.
 * @returns The form.
 */
function CardForm({ label, initial, placeholder, onCancel, onSave }: { label: string; initial: string; placeholder: string; onCancel: () => void; onSave: (text: string) => void }) {
	const [text, setText] = useState(initial);
	return (
		<View style={notesStyles.form}>
			<LabelledField label={label} value={text} onChangeText={setText} placeholder={placeholder} multiline autoFocus testID="card-editor-text" />
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onCancel} testID="card-editor-cancel" />
				</View>
				<View style={notesStyles.flex}>
					<Button label="Save" onPress={() => onSave(text)} testID="card-editor-save" />
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	box: { gap: 4 },
	line: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
	label: { width: 130, fontSize: 15 },
	value: { fontFamily: FONTS.body, fontSize: 17 },
	fields: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
	input: { flex: 1, fontFamily: FONTS.body, fontSize: 17, paddingVertical: 4 },
	cards: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
	card: { borderWidth: 1, borderRadius: radii.sm, padding: 10, minHeight: 64 },
	half: { width: "48%", flexGrow: 1 },
	wide: { width: "100%" },
	cardLabel: { fontSize: 15 },
	cardText: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
});
