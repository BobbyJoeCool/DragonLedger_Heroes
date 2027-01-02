/**
 * Writing a custom entry: the page around each kind's form. It opens blank, as
 * a copy of an entry, or to edit one of the player's own; nothing is saved
 * before Save, and leaving with changes asks first. A new kind needs its form
 * in FORMS, its details in engine/customEntries and its table in db/customEntryDb.
 */

import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ConditionForm, type EntryFormProps } from "../../components/custom/ConditionForm";
import { notesStyles } from "../../components/notes/notesShared";
import { PopupText } from "../../components/rolls/RollViews";
import { Button, usePopup } from "../../components/ui";
import { createEntry, editEntry, readEntry, type EntryRow } from "../../data/customEntries";
import type { EntryFields } from "../../db/customEntryDb";
import { DEFAULT_SOURCE_TOGGLES } from "../../engine/compendium";
import { copyName, customKindInfo, type CustomKind } from "../../engine/customEntries";
import type { RootStackProps } from "../../navigation/types";
import { useSettingsStore } from "../../store/settingsStore";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";

/** Each kind's form, and the columns it fills in. */
const FORMS: Record<CustomKind, { Form: (props: EntryFormProps) => React.ReactElement; columns: readonly string[] }> = {
	condition: { Form: ConditionForm, columns: ["name", "description"] },
};

/**
 * What a form starts with.
 *
 * @param kind - The kind.
 * @param row - The entry it edits or copies; null for a blank one.
 * @param copying - The entry is being copied, so its name says so.
 * @returns The form's columns, with "" where there's nothing.
 */
function startValues(kind: CustomKind, row: EntryRow | null, copying: boolean): EntryFields {
	const values: EntryFields = Object.fromEntries(FORMS[kind].columns.map((c) => [c, row?.[c] ?? ""]));
	return row && copying ? { ...values, name: copyName(row.name) } : values;
}

/**
 * What a form says, ready to save: text without spaces around it, and null where it's empty.
 *
 * @param values - The form's columns.
 * @returns The columns.
 */
function toSave(values: EntryFields): EntryFields {
	return Object.fromEntries(Object.entries(values).map(([c, v]) => [c, typeof v === "string" ? v.trim() || null : v]));
}

/**
 * The page.
 *
 * Side effects: reads the entry it edits or copies; Save writes the entry and
 * goes back (to the new entry in the Compendium, when it's new).
 *
 * @param props.navigation - Stack navigation.
 * @param props.route - Route params: the kind, and the entry to edit or copy.
 * @returns The screen.
 */
export function CustomEntryScreen({ navigation, route }: RootStackProps<"CustomEntry">) {
	const { kind, editId, copyOfId } = route.params;
	const fromId = editId ?? copyOfId ?? null;
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const popup = usePopup();
	const homebrewOn = useSettingsStore((s) => (s.settings?.contentSources ?? DEFAULT_SOURCE_TOGGLES).homebrew);
	const [original, setOriginal] = useState<EntryRow | null>(null);
	/** What the form started with; null until the entry is read. */
	const [start, setStart] = useState<EntryFields | null>(fromId ? null : startValues(kind, null, false));
	const [values, setValues] = useState<EntryFields>(start ?? {});
	const [missing, setMissing] = useState(false);
	const [saving, setSaving] = useState(false);
	const [failed, setFailed] = useState(false);
	/** The saved entry's id, once it's saved. */
	const [savedId, setSavedId] = useState<string | null>(null);
	const { Form } = FORMS[kind];

	useEffect(() => {
		if (!fromId) return;
		let cancelled = false;
		readEntry(kind, fromId)
			.catch(() => null)
			.then((row) => {
				if (cancelled) return;
				if (!row) return setMissing(true);
				const first = startValues(kind, row, !editId);
				setOriginal(row);
				setStart(first);
				setValues(first);
			});
		return () => {
			cancelled = true;
		};
	}, [kind, fromId, editId]);

	const changed = !!start && JSON.stringify(values) !== JSON.stringify(start);
	// Once it's saved there's nothing to lose, so leaving doesn't ask.
	usePreventRemove(changed && !savedId, ({ data }) => {
		// Leaving while the save runs would show the question for changes that are about to be saved.
		if (saving) return;
		popup.open({
			title: "Leave without saving?",
			testID: "custom-leave",
			children: <PopupText>What changed here is lost.</PopupText>,
			actions: [
				{ label: "Keep editing", variant: "secondary" },
				{ label: "Leave", onPress: () => navigation.dispatch(data.action) },
			],
		});
	});

	// Goes back in an effect, so the line above has already let go of the page.
	useEffect(() => {
		if (!savedId) return;
		if (editId) navigation.goBack();
		else navigation.popTo("CharacterList", { tab: "compendium", entry: { category: customKindInfo(kind).category, id: savedId } });
	}, [savedId, editId, kind, navigation]);

	/**
	 * Saves the entry; a failure keeps the page open with everything in it.
	 *
	 * Side effect: writes the entry.
	 */
	const save = () => {
		setSaving(true);
		setFailed(false);
		const fields = toSave(values);
		(editId ? editEntry(kind, editId, fields).then(() => editId) : createEntry(kind, fields, original)).then(setSavedId, () => {
			setSaving(false);
			setFailed(true);
		});
	};

	if (missing) {
		return (
			<View style={[styles.flex, styles.page, { backgroundColor: t.background }]} testID="custom-missing">
				<Text style={[notesStyles.body, { color: t.ink }]}>This entry couldn't be read. Go back and try again.</Text>
			</View>
		);
	}
	return (
		<ScrollView
			style={[styles.flex, { backgroundColor: t.background }]}
			contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + spacing.xl, paddingLeft: insets.left + spacing.lg, paddingRight: insets.right + spacing.lg }]}
			keyboardShouldPersistTaps="handled"
			keyboardDismissMode="on-drag"
			automaticallyAdjustKeyboardInsets
			testID="custom-entry"
		>
			{start ? <Form values={values} locked={saving} onChange={(change) => setValues((now) => ({ ...now, ...change }))} /> : null}
			{homebrewOn ? null : (
				<Text style={[notesStyles.body, { color: t.ink }]} testID="custom-homebrew-off">
					Homebrew is switched off in Settings → Content sources, so the Compendium won't list this until it's on.
				</Text>
			)}
			{failed ? (
				<Text style={[notesStyles.body, { color: t.danger }]} testID="custom-failed">
					That didn't save. Try again.
				</Text>
			) : null}
			<View style={notesStyles.buttons}>
				<Button label="Cancel" variant="secondary" grow disabled={saving} onPress={() => navigation.goBack()} testID="custom-cancel" />
				<Button label="Save" grow disabled={saving || !start || !String(values.name ?? "").trim()} onPress={save} testID="custom-save" />
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	page: { paddingTop: spacing.lg, gap: spacing.md, maxWidth: 760, width: "100%", alignSelf: "center" },
});
