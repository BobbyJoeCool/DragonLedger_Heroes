/**
 * Opens what a line of a breakdown comes from: a feature with its switches, an
 * item with its actions (Take off, End attunement, Effects), an active spell
 * with its switches and End spell, or a condition with its switches.
 */

import type { PopupController } from "../ui";
import { getById } from "../../db/contentDb";
import { entryOfSource } from "../../engine/itemEffects";
import { conditionOfSource } from "../../engine/conditionEffects";
import type { EffectSource } from "../../engine/mechanicalEffects";
import { spellOfSource } from "../../engine/spellEffects";
import { useCharacterStore } from "../../store/characterStore";
import type { ContentRace } from "../../types/content";
import { openCondition } from "../character/conditionCard";
import { openItemActions } from "../inventory/itemPopups";
import { openActiveSpell } from "../spells/activeSpells";
import { openFeatureEffects } from "./featurePopups";

/**
 * Opens the feature, item, active spell or condition a number's line comes from. The breakdown closes
 * first: what's done there can change its number, and it doesn't update. A
 * popup that does update and still waits for an answer (the Concentration check) stays open under it.
 *
 * Side effects: closes the top popup, unless it stays, and opens another; may read the
 * character's species. Does nothing for an item or a spell that's no longer there.
 *
 * @param popup - The popup controller.
 * @param source - The line's source.
 * @param options.size - The character's size, for the drag limit; read from their species when left out.
 * @param options.over - Keep the popup open underneath.
 */
export function openSource(popup: PopupController, source: EffectSource, { size, over = false }: { size?: string | null; over?: boolean } = {}): void {
	/** Closes the breakdown, unless it stays. */
	const close = () => (over ? undefined : popup.closeTop());
	if (source.kind === "feature") {
		close();
		openFeatureEffects(popup, source);
		return;
	}
	const activeSpellId = spellOfSource(source.key);
	if (activeSpellId !== null) {
		close();
		openActiveSpell(popup, activeSpellId);
		return;
	}
	const conditionId = conditionOfSource(source.key);
	if (conditionId !== null) {
		close();
		openCondition(popup, conditionId);
		return;
	}
	const { activeState, activeCharacter, activeItems } = useCharacterStore.getState();
	const entry = entryOfSource(activeState?.inventory ?? [], source.key);
	if (!entry) return;
	close();
	if (size !== undefined || !activeCharacter?.raceId) {
		openItemActions(popup, entry.id, activeItems, size ?? null);
		return;
	}
	void getById<ContentRace>("contentRaces", activeCharacter.raceId)
		.catch(() => null)
		.then((race) => openItemActions(popup, entry.id, activeItems, race?.size ?? null));
}
