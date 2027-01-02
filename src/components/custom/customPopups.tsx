/** Popups about custom entries: picking what kind to write, and the question before deleting one. */

import React from "react";
import { CUSTOM_KINDS, customKindInfo, deleteText, type CustomKind } from "../../engine/customEntries";
import { deleteEntry, getEntryUsers } from "../../data/customEntries";
import { showNotice } from "../compendium/compendiumPopups";
import { ActionList } from "../notes/notesShared";
import { PopupText } from "../rolls/RollViews";
import type { PopupController } from "../ui";

/**
 * Asks what kind of entry to write.
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param onPick - Called with the kind, after the popup closes.
 */
export function openPickKind(popup: PopupController, onPick: (kind: CustomKind) => void): void {
	let close = () => {};
	close = popup.open({
		title: "Custom content",
		subtitle: "What kind?",
		testID: "custom-kind",
		children: (
			<ActionList
				testID="custom-kind"
				rows={CUSTOM_KINDS.map((k) => ({ key: k.kind, icon: "✎", label: k.label, hint: k.about, run: () => onPick(k.kind) }))}
				onPick={(r) => {
					close();
					r.run();
				}}
			/>
		),
		actions: [{ label: "Cancel", variant: "secondary" }],
	});
}

/**
 * Asks before deleting an entry, saying which characters have it.
 *
 * Side effects: reads who has it; opens a popup; Delete hides or removes the entry.
 *
 * @param popup - The popup controller.
 * @param kind - The entry's kind.
 * @param entry - The entry.
 * @param onDeleted - Called once it's deleted.
 * @returns Resolves once the question (or an error) is open.
 */
export async function openDeleteEntry(popup: PopupController, kind: CustomKind, entry: { id: string; name: string }, onDeleted: () => void): Promise<void> {
	let users: string[];
	try {
		users = (await getEntryUsers(entry.id)).map((u) => u.name);
	} catch {
		showNotice(popup, "Something went wrong", `Couldn't check who has ${entry.name}. Try again.`);
		return;
	}
	popup.open({
		title: `Delete ${entry.name}?`,
		subtitle: customKindInfo(kind).label,
		testID: "custom-delete",
		children: <PopupText testID="custom-delete-text">{deleteText(users)}</PopupText>,
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Delete",
				onPress: () => {
					deleteEntry(kind, entry.id).then(onDeleted, () => showNotice(popup, "Something went wrong", `Couldn't delete ${entry.name}. Try again.`));
				},
			},
		],
	});
}
