/**
 * The spell slots a character's classes give, for a pool that goes back to
 * them when its number is no longer set by hand. Slots are stored, unlike the
 * sheet's other numbers, so they have to be worked out again.
 */

import { getByIds } from "../db/contentDb";
import { spellSlotsFor } from "../engine/builder";
import type { CharacterClass, CharacterState, NumberOverrides } from "../types/character";
import type { ContentClass } from "../types/content";

/**
 * The slots the classes give, when a change to the numbers set by hand needs them.
 *
 * Side effect: reads the class rows, only when a pool stops being set by hand.
 *
 * @param classes - The character's classes.
 * @param before - The numbers set by hand before the change.
 * @param after - The numbers after it.
 * @returns The slots, none used; empty when no pool goes back to them.
 * @throws When the read fails.
 */
export async function classSlotsFor(classes: Pick<CharacterClass, "classId" | "level">[], before: NumberOverrides, after: NumberOverrides): Promise<CharacterState["spellSlots"]> {
	if (!Object.keys(before).some((key) => key.startsWith("slots:") && !(key in after))) return {};
	const rows = await getByIds<ContentClass>("contentClasses", classes.map((c) => c.classId));
	return spellSlotsFor(classes.map((c) => ({ casterType: rows.find((r) => r.id === c.classId)?.casterType ?? null, level: c.level })), {});
}
