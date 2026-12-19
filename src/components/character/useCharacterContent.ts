/**
 * Loads the content rows the Character pane reads for the active character:
 * its classes (hit dice, weapon training), species (speed), the items in its
 * inventory (armor, weapons, tools), every condition (names, rules text,
 * picker) and every standard skill (what it's used for).
 */

import { useEffect, useState } from "react";
import { getAll, getById } from "../../db/contentDb";
import { useCharacterStore } from "../../store/characterStore";
import { useContentStore } from "../../store/contentStore";
import type { ContentClass, ContentCondition, ContentItem, ContentRace, ContentSkill } from "../../types/content";

/** Content rows for the active character. */
export interface CharacterContent {
	/** Class rows by class id. */
	classes: Record<string, ContentClass>;
	/** The species row, or null when unknown. */
	race: ContentRace | null;
	/** Item rows by item content id, for items in the inventory. */
	items: Record<string, ContentItem>;
	/** Every condition, sorted by name. */
	conditions: ContentCondition[];
	/** Standard skill rows by id ("animal-handling"). */
	skills: Record<string, ContentSkill>;
	/** All rows for the current character have loaded. */
	loaded: boolean;
}

const EMPTY: CharacterContent = { classes: {}, race: null, items: {}, conditions: [], skills: {}, loaded: false };

/**
 * Loads content for the active character, reloading when its classes,
 * species or inventory items change, and after each content import (so rows
 * that arrive while the sheet is open show up).
 *
 * Side effect: reads the content tables.
 *
 * @returns The rows; `loaded` is false until the first load finishes. A failed
 *   lookup leaves that row out rather than throwing.
 */
export function useCharacterContent(): CharacterContent {
	const raceId = useCharacterStore((s) => s.activeCharacter?.raceId ?? null);
	const classKey = useCharacterStore((s) => s.activeClasses.map((c) => c.classId).join("|"));
	const itemKey = useCharacterStore((s) =>
		[...new Set((s.activeState?.inventory ?? []).map((e) => e.itemContentId))].sort().join("|"),
	);
	const revision = useContentStore((s) => s.revision);
	const [content, setContent] = useState<CharacterContent>(EMPTY);

	useEffect(() => {
		let cancelled = false;
		const classIds = classKey ? classKey.split("|") : [];
		const itemIds = itemKey ? itemKey.split("|") : [];
		const safe = <T,>(p: Promise<T | null>) => p.catch(() => null);
		Promise.all([
			Promise.all(classIds.map((id) => safe(getById<ContentClass>("contentClasses", id)))),
			raceId ? safe(getById<ContentRace>("contentRaces", raceId)) : Promise.resolve(null),
			Promise.all(itemIds.map((id) => safe(getById<ContentItem>("contentItems", id)))),
			getAll<ContentCondition>("contentConditions").catch(() => [] as ContentCondition[]),
			getAll<ContentSkill>("contentSkills").catch(() => [] as ContentSkill[]),
		]).then(([classRows, race, itemRows, conditions, skillRows]) => {
			if (cancelled) return;
			setContent({
				classes: byId(classRows),
				race,
				items: byId(itemRows),
				conditions: [...conditions].sort((a, b) => a.name.localeCompare(b.name)),
				skills: byId(skillRows),
				loaded: true,
			});
		});
		return () => {
			cancelled = true;
		};
	}, [raceId, classKey, itemKey, revision]);

	return content;
}

/**
 * Indexes rows by id, skipping missing ones.
 *
 * @param rows - Rows, some possibly null.
 * @returns The rows keyed by id.
 */
function byId<T extends { id: string }>(rows: (T | null)[]): Record<string, T> {
	const out: Record<string, T> = {};
	for (const r of rows) if (r) out[r.id] = r;
	return out;
}
