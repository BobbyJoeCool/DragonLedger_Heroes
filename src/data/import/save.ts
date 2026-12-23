/** Import's database side: the compendium's names for matching, and saving the finished character. */

import * as charDb from "../../db/characterDb";
import { getContentNames, type ContentTableName } from "../../db/contentDb";
import { inTransaction } from "../../db/transaction";
import { newId } from "../../utils/uuid";
import type { CharacterBundle } from "../characterExport";
import type { Catalog, ImportSource, RefKind } from "./types";

/** The content table each kind of reference lives in. */
const TABLES: Record<RefKind, ContentTableName> = {
	class: "contentClasses",
	subclass: "contentSubclasses",
	species: "contentRaces",
	background: "contentBackgrounds",
	spell: "contentSpells",
	item: "contentItems",
	condition: "contentConditions",
	creature: "contentMonsters",
};

/** Matches a UUID, the only kind of row id the app makes. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Reads the names of everything a character can be matched to, from every
 * source (a source switched off in Settings still counts: characters keep
 * what they have).
 *
 * Side effect: reads the content tables.
 *
 * @returns The names by kind.
 * @throws When a read fails.
 */
export async function loadCatalog(): Promise<Catalog> {
	const kinds = Object.keys(TABLES) as RefKind[];
	const rows = await Promise.all(kinds.map((k) => getContentNames(TABLES[k])));
	return Object.fromEntries(kinds.map((k, i) => [k, rows[i]])) as Catalog;
}

/**
 * Swaps old row ids for new ones anywhere inside a value. Settings and play
 * state refer to feature rows and forms by id, inside keys as well as values
 * ("custom:<id>"), so the swap works on the JSON text. Only whole UUIDs are
 * swapped: a short id in a hand-edited file could match ordinary text.
 *
 * @param value - Any JSON value.
 * @param ids - New ids by old id.
 * @returns The value with the ids swapped.
 */
export function swapIds<T>(value: T, ids: ReadonlyMap<string, string>): T {
	return JSON.parse(JSON.stringify(value).replace(UUID, (id) => ids.get(id) ?? id)) as T;
}

/** Where an imported character came from. */
export interface ImportOrigin {
	source: ImportSource;
	/** The file's name, or null when there was no file. */
	fileName: string | null;
	/** The text to keep so the import can be redone. */
	original: string;
}

/**
 * Saves imported characters as new ones at the end of Home, with their
 * original text. They never replace a character, even one with the same id.
 *
 * Side effect: writes every character's rows in one transaction.
 *
 * @param imports - Characters whose content ids all exist here, and where each came from.
 * @returns The new characters' ids, in order.
 * @throws When a write fails (nothing is saved).
 */
export async function saveImports(imports: { bundle: CharacterBundle; origin: ImportOrigin }[]): Promise<string[]> {
	const newIds = imports.map(() => newId());
	await inTransaction(async (tx) => {
		for (const [i, { bundle, origin }] of imports.entries()) {
			const id = newIds[i];
			const { character } = bundle;
			const ids = new Map<string, string>([[character.id, id]]);
			await charDb.insertCharacter(id, character, tx);
			for (const c of character.classes) await charDb.upsertCharacterClass(id, c.classId, c.level, c.order, c.subclassId, tx);
			for (const h of bundle.hpRolls) await charDb.addHpRoll({ ...h, characterId: id }, tx);
			for (const f of bundle.features) ids.set(f.id, await charDb.addCharacterFeature({ ...f, characterId: id }, tx));
			for (const c of bundle.companions) await charDb.addCompanion({ ...c, characterId: id }, tx);
			for (const x of bundle.transforms) ids.set(x.id, await charDb.addTransform({ ...x, characterId: id }, tx));
			for (const n of bundle.notes) await charDb.upsertNote({ ...n, id: newId(), characterId: id }, tx);
			// State and settings go last: they refer to the rows above, whose new ids are known only now.
			await charDb.saveCharacterState(id, swapIds(bundle.state, ids), tx);
			await charDb.saveCharacterSettings(id, swapIds(bundle.settings, ids), tx);
			await charDb.saveCharacterImport(id, origin, tx);
		}
	});
	return newIds;
}
