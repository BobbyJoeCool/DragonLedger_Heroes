/**
 * Opens what a line of a breakdown comes from: a feature with its switches, an
 * item with its actions (Take off, End attunement, Effects), or an active spell
 * with its switches and End spell.
 */

import type { PopupController } from "../ui";
import { getById } from "../../db/contentDb";
import { entryOfSource } from "../../engine/itemEffects";
import type { EffectSource } from "../../engine/mechanicalEffects";
import { spellOfSource } from "../../engine/spellEffects";
import { useCharacterStore } from "../../store/characterStore";
import type { ContentRace } from "../../types/content";
import { openItemActions } from "../inventory/itemPopups";
import { openActiveSpell } from "../spells/activeSpells";
import { openFeatureEffects } from "./featurePopups";

/**
 * Opens the feature, item or active spell a number's line comes from. The breakdown closes
 * first: what's done there can change its number, and it doesn't update.
 *
 * Side effects: closes the top popup and opens another; may read the
 * character's species. Does nothing for an item or a spell that's no longer there.
 *
 * @param popup - The popup controller.
 * @param source - The line's source.
 * @param size - The character's size, for the drag limit; read from their species when left out.
 */
export function openSource(popup: PopupController, source: EffectSource, size?: string | null): void {
	if (source.kind === "feature") {
		popup.closeTop();
		openFeatureEffects(popup, source);
		return;
	}
	const spellId = spellOfSource(source.key);
	if (spellId !== null) {
		popup.closeTop();
		openActiveSpell(popup, spellId);
		return;
	}
	const { activeState, activeCharacter, activeItems } = useCharacterStore.getState();
	const entry = entryOfSource(activeState?.inventory ?? [], source.key);
	if (!entry) return;
	popup.closeTop();
	if (size !== undefined || !activeCharacter?.raceId) {
		openItemActions(popup, entry.id, activeItems, size ?? null);
		return;
	}
	void getById<ContentRace>("contentRaces", activeCharacter.raceId)
		.catch(() => null)
		.then((race) => openItemActions(popup, entry.id, activeItems, race?.size ?? null));
}
