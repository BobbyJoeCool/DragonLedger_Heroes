/** Import's database side: the compendium's names for matching, and saving the finished character. */

import * as charDb from "../../db/characterDb";
import { getAll, getContentNames, type ContentTableName } from "../../db/contentDb";
import { addImportedEntry } from "../../db/customEntryDb";
import { inTransaction } from "../../db/transaction";
import { newId } from "../../utils/uuid";
import type { CharacterBundle } from "../characterExport";
import { deletePortrait, portraitOpens, savePortrait } from "../portraits";
import { downloadPortrait } from "./portraitLink";
import { containerInfo } from "../../engine/inventory";
import { contentProficiencies, isTool } from "../../engine/skills";
import { useContentStore, type ContentStatus } from "../../store/contentStore";
import type { ContentType } from "../importManager";
import { MAX_LEVEL } from "../../engine/builder";
import { effectiveAbilityScores, abilityModifier, withoutScoreIncreases } from "../../engine/abilities";
import { characterEffects } from "../../engine/featureText";
import { shiftHpRolls, maxHp } from "../../engine/hp";
import { countingItemEffects } from "../../engine/itemEffects";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { loadRuleFeatures } from "../ruleFeatures";
import { loadGear } from "../gear";
import { featureResourceKey, featuresUpTo, speciesTraitIds } from "../../engine/features";
import type { InventoryEntry } from "../../types/character";
import type { ContentBackground, ContentClass, ContentItem, ContentRace, ContentSubclass } from "../../types/content";
import type { Catalog, CatalogEntry, ImportSource, Portrait, RefKind } from "./types";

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

/** The download each kind of reference comes with. */
export const DOWNLOADS: Record<RefKind, ContentType> = {
	class: "classes",
	subclass: "classes",
	species: "races",
	background: "backgrounds",
	spell: "spells",
	item: "items",
	condition: "conditions",
	creature: "monsters",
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
				const info = containerInfo({ itemContentId: entry.id } as InventoryEntry, item);
			return { ...entry, container: info !== null, weightless: !!info?.contentsWeightless, tool: isTool(item) };
			}),
		]),
	) as Catalog;
}

/**
 * Adds which features each class, subclass, species and background gives, and each background's skills.
 * Only needed for files that carry features of their own and for a class or subclass
 * that needs a match, so it's read apart from the names.
 *
 * Side effect: reads the content tables.
 *
 * @param catalog - The names from {@link loadCatalog}.
 * @returns A new catalog with `features` and `skills` filled in.
 * @throws When a read fails.
 */
export async function withFeatures(catalog: Catalog): Promise<Catalog> {
	const [names, classes, subclasses, species, backgrounds] = await Promise.all([
		getContentNames("contentFeatures"),
		getAll<ContentClass>("contentClasses"),
		getAll<ContentSubclass>("contentSubclasses"),
		getAll<ContentRace>("contentRaces"),
		getAll<ContentBackground>("contentBackgrounds"),
	]);
	const nameOf = new Map(names.map((f) => [f.id, f.name]));
	const gives = new Map<string, Map<string, number>>([
		...[...classes, ...subclasses].map((c): [string, Map<string, number>] => [c.id, featuresUpTo(c.progression, MAX_LEVEL)]),
		...[...species, ...backgrounds].map((r): [string, Map<string, number>] => [r.id, new Map(speciesTraitIds(r.featureIds, {}).map((id) => [id, 1]))]),
	]);
	/**
	 * Entries with their features.
	 *
	 * @param rows - The entries.
	 * @returns New entries.
	 */
	const fill = (rows: CatalogEntry[]) =>
		rows.map((r) => ({ ...r, features: [...(gives.get(r.id) ?? [])].flatMap(([id, level]) => (nameOf.has(id) ? [{ id, name: nameOf.get(id)!, level }] : [])) }));
	const skills = new Map(backgrounds.map((b) => [b.id, contentProficiencies(null, b).flatMap((p) => (p.category === "skill" ? [p.key] : []))]));
	return {
		...catalog,
		class: fill(catalog.class),
		subclass: fill(catalog.subclass),
		species: fill(catalog.species),
		background: fill(catalog.background).map((b) => ({ ...b, skills: skills.get(b.id) ?? [] })),
	};
}

/**
 * The kinds of content that aren't all on this device yet. Until they are, a
 * valid id looks like one that doesn't exist.
 *
 * @param status - How each download stands.
 * @returns The kinds still downloading or failed; empty once everything is here.
 */
export function pendingKinds(status: ContentStatus): RefKind[] {
	return (Object.keys(DOWNLOADS) as RefKind[]).filter((k) => status[DOWNLOADS[k]] !== "ready");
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
 * Another app's hit points and ability scores, without what the sheet adds from the
 * rules text of features and of items in use, so the sheet shows the file's own numbers. Its scores are final
 * ones, so a level 20 Barbarian's already have Primal Champion's increase. A Fight Club file only has a total, which already has everything the
 * player counted, so a Dwarf's Dwarven Toughness would be in it twice. When
 * the rolls can't make up the difference, the file's maximum is set by hand instead.
 * A DragonLedger file already has what the sheet works with.
 *
 * Side effect: reads the content tables.
 *
 * @param item - The character to save.
 * @returns The base scores, the hit point records and the maximum set by hand, to save.
 */
async function settledNumbers({ bundle, origin }: ImportToSave): Promise<Pick<CharacterBundle["character"], "baseAbilityScores"> & { hpRolls: CharacterBundle["hpRolls"]; maxHpOverride: number | null }> {
	const { character, features, hpRolls, state, settings } = bundle;
	const { maxHpOverride } = state;
	if (origin.source === "dragonLedger") return { baseAbilityScores: character.baseAbilityScores, hpRolls, maxHpOverride };
	const level = character.classes.reduce((sum, c) => sum + c.level, 0);
	const saved = resolveMechanicalEffects(features.flatMap((f) => f.mechanicalEffectsOverride ?? []), level);
	const [rules, gear] = await Promise.all([loadRuleFeatures(character, character.classes), loadGear(state)]);
	const items = countingItemEffects(gear.inventory, gear.items, character.classes, settings.featureOverrides).map((e) => e.effect);
	const all = resolveMechanicalEffects([...characterEffects(features, rules, character.classes), ...items], level);
	const scores = effectiveAbilityScores(character.baseAbilityScores, saved);
	const baseAbilityScores = withoutScoreIncreases(character.baseAbilityScores, scores, all.scoreIncreases);
	if (maxHpOverride !== null) return { baseAbilityScores, hpRolls, maxHpOverride };
	const conMod = abilityModifier(scores.CON);
	// The sheet's Constitution can still be higher than the file's: an Amulet of Health the other app didn't count makes it 19.
	const sheetConMod = abilityModifier(effectiveAbilityScores(baseAbilityScores, all).CON);
	const added = maxHp(hpRolls, sheetConMod, all) - maxHp(hpRolls, conMod, saved);
	// Character Craft's rolls are the real ones and leave features out. They only change when the rules give less than
	// the bonus the file had, which would leave current HP above the maximum.
	if (origin.source === "characterCraft" && added >= 0) return { baseAbilityScores, hpRolls, maxHpOverride };
	const fileMax = maxHp(hpRolls, conMod, saved);
	const shifted = shiftHpRolls(hpRolls, sheetConMod, added);
	const fits = maxHp(shifted, sheetConMod, all) === fileMax;
	return { baseAbilityScores, hpRolls: shifted, maxHpOverride: fits ? null : fileMax };
}

/** How many pictures are fetched at once. Each can take up to 8 MB of memory until it's written to its file. */
const PICTURES_AT_ONCE = 3;

/** A character to save. */
export interface ImportToSave {
	/** The character; all its content ids exist here. */
	bundle: CharacterBundle;
	origin: ImportOrigin;
	/** Its picture, when the file had it. */
	portrait?: Portrait;
	/** Where its picture is, when the file only had a link. */
	portraitLink?: string;
}

/**
 * Puts a character's picture in the app's folder. The character matters more than its picture, so this never fails.
 *
 * Side effects: may download the picture; writes its file.
 *
 * @param id - The character's new id.
 * @param item - The character.
 * @returns What to store as its portrait, or null when it has none or it couldn't be had, written or opened.
 */
async function storePicture(id: string, { portrait, portraitLink }: ImportToSave): Promise<string | null> {
	try {
		const picture = portrait ?? (portraitLink ? await downloadPortrait(portraitLink) : null);
		if (!picture) return null;
		const stored = savePortrait(id, picture);
		if (await portraitOpens(stored)) return stored;
		deletePortrait(stored);
		return null;
	} catch {
		// For example when storage is nearly full.
		return null;
	}
}

/**
 * Saves imported characters as new ones at the end of Home, with their
 * original text. They never replace a character, even one with the same id.
 * Custom entries that came with them and aren't on this device are added to the Compendium.
 *
 * Side effects: downloads linked pictures, writes pictures to the app's folder, and writes every character's rows in one transaction; screens read their content again when entries came along.
 *
 * @param imports - The characters.
 * @returns For each, in order: its new id, and whether it should have had a picture but doesn't.
 * @throws When a write fails (nothing is saved).
 */
export async function saveImports(imports: ImportToSave[]): Promise<{ id: string; pictureLost: boolean }[]> {
	const newIds = imports.map(() => newId());
	// Read before the transaction, which has to have the database to itself.
	const numbers = await Promise.all(imports.map(settledNumbers));
	const portraits: (string | null)[] = [];
	for (let i = 0; i < imports.length; i += PICTURES_AT_ONCE) {
		portraits.push(...(await Promise.all(imports.slice(i, i + PICTURES_AT_ONCE).map((item, j) => storePicture(newIds[i + j], item)))));
	}
	try {
		await inTransaction(async (tx) => {
			for (const [i, { bundle, origin }] of imports.entries()) {
				const id = newIds[i];
				const { character } = bundle;
				const ids = new Map<string, string>();
				for (const entry of bundle.customEntries ?? []) await addImportedEntry(entry, Date.now(), tx);
				await charDb.insertCharacter(id, { ...character, baseAbilityScores: numbers[i].baseAbilityScores, portraitUri: portraits[i] }, tx);
				for (const c of character.classes) await charDb.upsertCharacterClass(id, c.classId, c.level, c.order, c.subclassId, tx);
				for (const h of numbers[i].hpRolls) await charDb.addHpRoll({ ...h, characterId: id }, tx);
				for (const f of bundle.features) ids.set(f.id, await charDb.addCharacterFeature({ ...f, characterId: id }, tx));
				for (const c of bundle.companions) await charDb.addCompanion({ ...c, characterId: id }, tx);
				for (const x of bundle.transforms) ids.set(x.id, await charDb.addTransform({ ...x, characterId: id }, tx));
				for (const n of bundle.notes) await charDb.upsertNote({ ...n, id: newId(), characterId: id }, tx, n.updatedAt || undefined);
				// State and settings go last: they refer to the rows above, whose new ids are known only now.
				const { state, settings } = moveReferences(bundle, ids);
				await charDb.saveCharacterState(id, { ...state, maxHpOverride: numbers[i].maxHpOverride }, tx);
				await charDb.saveCharacterSettings(id, settings, tx);
				await charDb.saveCharacterImport(id, origin, tx);
			}
		});
	} catch (e) {
		// Without the characters nothing would ever delete their pictures.
		portraits.forEach(deletePortrait);
		throw e;
	}
	if (imports.some((i) => i.bundle.customEntries?.length)) useContentStore.getState().bump();
	return newIds.map((id, i) => ({ id, pictureLost: !portraits[i] && !!(imports[i].portrait || imports[i].portraitLink) }));
}
