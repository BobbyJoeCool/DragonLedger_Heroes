/**
 * Dragon Ledger JSON export: one character, or every character, with
 * everything that belongs to it (state, classes, features, HP rolls,
 * companions, transforms, notes, settings and the custom entries it has), handed to the system share
 * sheet: a .json file on iOS, text on Android. Import reads the same format
 * (src/data/import/dragonLedger.ts).
 */

import { Platform, Share } from "react-native";
import { File, Paths } from "expo-file-system";
import * as charDb from "../db/characterDb";
import { getConditionDefinitions } from "../db/customEntryDb";
import type { EntryDefinition } from "../engine/customEntries";
import type {
	Character,
	CharacterCompanion,
	CharacterFeature,
	CharacterHpRoll,
	CharacterNote,
	CharacterSettings,
	CharacterState,
	CharacterTransform,
} from "../types/character";

/** Format name written into every export, so import can recognise the file. */
export const EXPORT_FORMAT = "dragonledger-heroes";

/**
 * Format version; bump when the shape changes. Import still reads every older one.
 * Version 2: a spell's free casts are a list with names, and a feat's spells name the feat.
 */
export const EXPORT_VERSION = 2;

/** One character and everything that belongs to it. */
export interface CharacterBundle {
	character: Character;
	state: CharacterState;
	features: CharacterFeature[];
	hpRolls: CharacterHpRoll[];
	companions: CharacterCompanion[];
	transforms: CharacterTransform[];
	notes: CharacterNote[];
	settings: CharacterSettings;
	/** The player's own Compendium entries the character has, so another device can add them. Missing when there are none. */
	customEntries?: EntryDefinition[];
}

/** A whole export file. */
export interface ExportFile {
	format: typeof EXPORT_FORMAT;
	version: number;
	/** When the file was made (ms since 1970). */
	exportedAt: number;
	characters: CharacterBundle[];
}

/**
 * Reads one character and everything that belongs to it.
 *
 * Side effect: reads the database.
 *
 * @param id - The character.
 * @returns The bundle (classes are inside `character`).
 * @throws When the character doesn't exist.
 */
export async function loadCharacterBundle(id: string): Promise<CharacterBundle> {
	const [character, state, features, hpRolls, companions, transforms, notes, settings] = await Promise.all([
		charDb.getCharacter(id),
		charDb.getCharacterState(id),
		charDb.getCharacterFeatures(id),
		charDb.getCharacterHpRolls(id),
		charDb.getCharacterCompanions(id),
		charDb.getCharacterTransforms(id),
		charDb.getCharacterNotes(id),
		charDb.getCharacterSettings(id),
	]);
	const customEntries = await getConditionDefinitions([...state.conditions, ...companions.flatMap((c) => c.conditions)].map((c) => c.conditionContentId));
	return { character, state, features, hpRolls, companions, transforms, notes, settings, ...(customEntries.length ? { customEntries } : {}) };
}

/**
 * Wraps character bundles in the export file shape.
 *
 * @param bundles - The characters to include.
 * @param now - The export time (ms).
 * @returns The file.
 */
export function buildExportFile(bundles: CharacterBundle[], now: number): ExportFile {
	return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: now, characters: bundles };
}

/**
 * A file-name-like title for an export.
 *
 * @param name - The character's name, or null for every character.
 * @returns "Drake.dragonledger.json" (characters a file name can't hold become
 *   single spaces, and a very long name is cut so the file name stays legal), or "DragonLedger characters.json".
 */
export function exportTitle(name: string | null): string {
	if (name === null) return "DragonLedger characters.json";
	const legal = name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
	// File names hold 255 bytes and a character takes up to 4. Array.from keeps emoji whole.
	const safe = Array.from(legal).slice(0, 50).join("").trim() || "Character";
	return `${safe}.dragonledger.json`;
}

/**
 * Exports characters as Dragon Ledger JSON through the system share sheet.
 *
 * React Native's share sheet can only take a file on iOS; Android gets the
 * JSON as text.
 *
 * Side effects: reads the database, writes the file to the cache folder (iOS)
 * and opens the share sheet.
 *
 * @param ids - The characters to export, in order.
 * @param title - The share sheet title (see {@link exportTitle}).
 * @returns Resolves when the share sheet closes.
 * @throws When a character can't be read, the file can't be written or the share sheet fails.
 */
export async function shareCharacters(ids: string[], title: string): Promise<void> {
	const bundles = await Promise.all(ids.map(loadCharacterBundle));
	const json = JSON.stringify(buildExportFile(bundles, Date.now()), null, 2);
	if (Platform.OS === "ios") {
		const file = new File(Paths.cache, title);
		// Replaces the file left by an earlier export with the same name.
		file.create({ overwrite: true });
		file.writeSync(json);
		await Share.share({ url: file.uri });
		return;
	}
	await Share.share({ title, message: json });
}
