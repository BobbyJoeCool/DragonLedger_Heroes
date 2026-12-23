/** Import's database side: the compendium's names for matching, and saving the finished character. */

import * as charDb from "../../db/characterDb";
import { getContentNames, isMagicItemCached, type ContentTableName } from "../../db/contentDb";
import { inTransaction } from "../../db/transaction";
import { newId } from "../../utils/uuid";
import type { CharacterBundle } from "../characterExport";
import { containerInfo } from "../../engine/inventory";
import { isTool } from "../../engine/skills";
import { SRD_SOURCE_ID } from "../srdTransforms";
import { featureResourceKey } from "../../engine/features";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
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
	return Object.fromEntries(
		kinds.map((k, i) => [
			k,
			rows[i].map(({ description, type, ...entry }) => {
				if (k !== "item") return entry;
				const item = { weight: 0, type, description } as ContentItem;
				return { ...entry, container: containerInfo({ itemContentId: entry.id } as InventoryEntry, item) !== null, tool: isTool(item) };
			}),
		]),
	) as Catalog;
}

/**
 * Whether the content some kinds need is all on this device. A first launch
 * downloads it type by type, creatures and magic items last, and until then a
 * valid id looks like one that doesn't exist.
 *
 * Side effect: may read the item table.
 *
 * @param kinds - The kinds something wasn't found in.
 * @param catalog - What's on this device.
 * @returns True when anything still missing really isn't in the compendium.
 * @throws When the read fails.
 */
export async function contentReady(kinds: readonly RefKind[], catalog: Catalog): Promise<boolean> {
	if (kinds.some((k) => !catalog[k].length)) return false;
	return !kinds.includes("item") || isMagicItemCached(SRD_SOURCE_ID);
}

/**
 * Points play state and settings at the new feature rows and forms. Only the
 * places that hold a row id are changed, never text the player wrote.
 *
 * @param bundle - The character, with the file's row ids.
 * @param ids - New ids by the file's id.
 * @returns Its state and settings with the new ids.
 */
export function moveReferences({ state, settings }: Pick<CharacterBundle, "state" | "settings">, ids: ReadonlyMap<string, string>): Pick<CharacterBundle, "state" | "settings"> {
	/**
	 * A feature's key with its row id swapped ("custom:<id>", "saved:<id>"); other keys are content ids and stay.
	 *
	 * @param key - The key.
	 * @returns The new key.
	 */
	const moveKey = (key: string) => {
		const [, kind, id] = /^(custom|saved):(.+)$/.exec(key) ?? [];
		return kind && ids.has(id) ? `${kind}:${ids.get(id)}` : key;
	};
	const overrides = Object.entries(settings.featureOverrides ?? {});
	// A feature's tracked uses are a pool named after its key.
	const pools = new Map(overrides.map(([key]) => [featureResourceKey(key), featureResourceKey(moveKey(key))]));
	return {
		state: {
			...state,
			activeTransformId: state.activeTransformId === null ? null : (ids.get(state.activeTransformId) ?? state.activeTransformId),
			classResources: Object.fromEntries(Object.entries(state.classResources).map(([key, pool]) => [pools.get(key) ?? key, pool])),
			quickAccessPins: state.quickAccessPins.map((p) => (p.pinType === "feature" ? { ...p, referenceId: ids.get(p.referenceId) ?? moveKey(p.referenceId) } : p)),
		},
		settings: settings.featureOverrides ? { ...settings, featureOverrides: Object.fromEntries(overrides.map(([key, o]) => [moveKey(key), o])) } : settings,
	};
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
			const ids = new Map<string, string>();
			await charDb.insertCharacter(id, character, tx);
			for (const c of character.classes) await charDb.upsertCharacterClass(id, c.classId, c.level, c.order, c.subclassId, tx);
			for (const h of bundle.hpRolls) await charDb.addHpRoll({ ...h, characterId: id }, tx);
			for (const f of bundle.features) ids.set(f.id, await charDb.addCharacterFeature({ ...f, characterId: id }, tx));
			for (const c of bundle.companions) await charDb.addCompanion({ ...c, characterId: id }, tx);
			for (const x of bundle.transforms) ids.set(x.id, await charDb.addTransform({ ...x, characterId: id }, tx));
			for (const n of bundle.notes) await charDb.upsertNote({ ...n, id: newId(), characterId: id }, tx, n.updatedAt || undefined);
			// State and settings go last: they refer to the rows above, whose new ids are known only now.
			const { state, settings } = moveReferences(bundle, ids);
			await charDb.saveCharacterState(id, state, tx);
			await charDb.saveCharacterSettings(id, settings, tx);
			await charDb.saveCharacterImport(id, origin, tx);
		}
	});
	return newIds;
}
