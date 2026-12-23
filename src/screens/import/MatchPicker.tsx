/** Import step 3's match picker: a searchable list of compendium entries, closest names first. */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ActionList, LabelledField } from "../../components/notes/notesShared";
import type { PopupController } from "../../components/ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { plainName } from "../../data/import/match";
import type { CatalogEntry } from "../../data/import/types";

/** Rows shown at once; the search reaches the rest (there are hundreds of spells and items). */
const SHOWN = 30;

/** The key of the row that goes without a match. */
const NONE = "none";

/**
 * Opens the picker for one unmatched thing.
 *
 * @param popup - The popup controller.
 * @param options.name - Its name in the file (the popup's title).
 * @param options.entries - What it can be matched to, closest first.
 * @param options.noneLabel - What going without a match is called ("Keep as custom item"), or null when a match is required.
 * @param options.picked - The current answer.
 * @param options.onPick - Called with the new answer (null for no match); the popup closes first.
 */
export function openMatchPicker(
	popup: PopupController,
	options: { name: string; entries: CatalogEntry[]; noneLabel: string | null; picked: string | null; onPick: (id: string | null) => void },
): void {
	let close = () => {};
	close = popup.open({
		title: options.name,
		subtitle: "Match",
		testID: "import-match",
		children: (
			<MatchList
				{...options}
				onPick={(id) => {
					close();
					options.onPick(id);
				}}
			/>
		),
	});
}

/**
 * The picker's search field and rows.
 *
 * @param props.entries - What can be picked, closest first.
 * @param props.noneLabel - The no-match row's label, or null for no such row.
 * @param props.picked - The current answer.
 * @param props.onPick - Called with the row tapped.
 * @returns The list.
 */
function MatchList({ entries, noneLabel, picked, onPick }: { entries: CatalogEntry[]; noneLabel: string | null; picked: string | null; onPick: (id: string | null) => void }) {
	const t = useTheme();
	const [query, setQuery] = useState("");
	const found = entries.filter((e) => plainName(e.name).includes(plainName(query)));
	const rows = [
		...(noneLabel ? [{ key: NONE, icon: picked === null ? "✓" : " ", label: noneLabel, run: () => onPick(null) }] : []),
		...found.slice(0, SHOWN).map((e) => ({ key: e.id, icon: e.id === picked ? "✓" : " ", label: e.name, run: () => onPick(e.id) })),
	];
	return (
		<View style={styles.gap}>
			<LabelledField label="Search" value={query} onChangeText={setQuery} testID="import-match-search" />
			<ActionList rows={rows} onPick={(r) => r.run()} testID="import-match" />
			{found.length > SHOWN ? <Text style={[styles.more, { color: t.muted }]}>{found.length - SHOWN} more. Search to narrow the list.</Text> : null}
			{found.length === 0 ? <Text style={[styles.more, { color: t.muted }]}>No entry has that name.</Text> : null}
		</View>
	);
}

const styles = StyleSheet.create({
	gap: { gap: 10 },
	more: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
});
