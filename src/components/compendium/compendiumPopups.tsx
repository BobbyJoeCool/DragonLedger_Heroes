/**
 * The Compendium's popups: choose a character, add an entry to them (a spell
 * asks which class when they have more than one place for it), and the
 * result notice.
 */

import React from "react";
import type { PopupController } from "../ui";
import { ActionList } from "../notes/notesShared";
import { PopupText } from "../rolls/RollViews";
import { addFeatTo, addItemTo, addSpellTo, spellTargetsFor, type SpellTarget } from "../../data/addToCharacter";
import type { CompendiumEntry } from "../../engine/compendium";
import type { Character } from "../../types/character";
import type { ContentFeature, ContentItem, ContentSpell } from "../../types/content";
import type { RawRow } from "./useCompendium";

/**
 * Opens a list of characters to choose from. Drafts aren't listed.
 *
 * Side effect: opens a popup (a notice when there are no characters).
 *
 * @param popup - The popup controller.
 * @param characters - Every character, in Home's order.
 * @param title - The popup title ("Add Bless to…").
 * @param onPick - Called with the character chosen.
 */
export function openPickCharacter(popup: PopupController, characters: Character[], title: string, onPick: (c: Character) => void): void {
	const playable = characters.filter((c) => !c.isDraft);
	if (playable.length === 0) {
		popup.open({
			title,
			testID: "compendium-pick-character",
			children: <PopupText testID="compendium-no-characters">Create a character first.</PopupText>,
			actions: [{ label: "OK" }],
		});
		return;
	}
	let close = () => {};
	close = popup.open({
		title,
		testID: "compendium-pick-character",
		children: (
			<ActionList
				testID="compendium-pick-character"
				rows={playable.map((c) => ({ key: c.id, icon: "›", label: c.name || "Unnamed hero", run: () => onPick(c) }))}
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
 * Shows what an add did (or why it couldn't).
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param title - The title.
 * @param message - The message.
 */
export function showNotice(popup: PopupController, title: string, message: string): void {
	popup.open({
		title,
		testID: "compendium-notice",
		children: <PopupText testID="compendium-notice-text">{message}</PopupText>,
		actions: [{ label: "OK" }],
	});
}

/**
 * Adds an entry to a character: a spell (asking which class when there's a
 * choice), an item, or a feat. Shows the result.
 *
 * Side effects: opens popups; saves the character's spells, inventory or features.
 *
 * @param popup - The popup controller.
 * @param entry - The entry.
 * @param row - Its row, raw from the database.
 * @param character - The character.
 * @returns Resolves when done (after the class is chosen, for a spell with several).
 */
export async function addEntryToCharacter(popup: PopupController, entry: CompendiumEntry, row: RawRow, character: Character): Promise<void> {
	const name = character.name || "Unnamed hero";
	try {
		if (entry.category === "spells") {
			const targets = await spellTargetsFor(character.id);
			const classes = targets.filter((t) => t.kind === "class");
			// One spellcasting class: add there. None: the species. Several: ask.
			if (classes.length <= 1) {
				const target = classes[0] ?? targets[targets.length - 1];
				showNotice(popup, entry.name, await addSpellTo(character.id, name, row as unknown as ContentSpell, target));
				return;
			}
			openPickSpellTarget(popup, entry, row, character.id, name, targets);
			return;
		}
		if (entry.category === "equipment" || entry.category === "magicItems") {
			showNotice(popup, entry.name, await addItemTo(character.id, name, row as unknown as ContentItem));
			return;
		}
		if (entry.category === "feats") {
			showNotice(popup, entry.name, await addFeatTo(character.id, name, row as unknown as ContentFeature));
		}
	} catch {
		showNotice(popup, "Something went wrong", `Couldn't add ${entry.name} to ${name}. Try again.`);
	}
}

/**
 * Asks which of a character's spell sources a spell goes to, then adds it.
 *
 * Side effects: opens a popup; choosing saves the character's known spells and shows the result.
 *
 * @param popup - The popup controller.
 * @param entry - The spell's entry.
 * @param row - The spell row.
 * @param characterId - The character.
 * @param name - Their name.
 * @param targets - Their spellcasting classes and species.
 */
function openPickSpellTarget(popup: PopupController, entry: CompendiumEntry, row: RawRow, characterId: string, name: string, targets: SpellTarget[]): void {
	let close = () => {};
	close = popup.open({
		title: `Add ${entry.name} to`,
		subtitle: name,
		testID: "compendium-spell-target",
		children: (
			<ActionList
				testID="compendium-spell-target"
				rows={targets.map((t) => ({
					key: t.id,
					icon: t.kind === "species" ? "✧" : "✦",
					label: t.kind === "species" ? `${t.name} (species, 1 free cast)` : t.name,
					/**
					 * Adds the spell to this target, then shows what happened.
					 *
					 * Side effects: saves the character's spells (addSpellTo); opens a notice
					 * popup saying it was added or already there, or that saving failed.
					 */
					run: () => {
						addSpellTo(characterId, name, row as unknown as ContentSpell, t)
							.then((m) => showNotice(popup, entry.name, m))
							.catch(() => showNotice(popup, "Something went wrong", `Couldn't add ${entry.name} to ${name}. Try again.`));
					},
				}))}
				onPick={(r) => {
					close();
					r.run();
				}}
			/>
		),
		actions: [{ label: "Cancel", variant: "secondary" }],
	});
}
