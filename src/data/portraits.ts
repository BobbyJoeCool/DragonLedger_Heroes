/**
 * Character pictures, kept as files in the app's own documents folder.
 *
 * `characters.portraitUri` holds the path inside that folder
 * ("portraits/<character id>.jpg"), not a full address: iOS moves the folder
 * when the app is updated, and a saved full address would stop working.
 */

import { Directory, File, Paths } from "expo-file-system";
import type { Portrait } from "./import/types";

/** The folder inside the documents folder. */
const FOLDER = "portraits";

/**
 * Saves a character's picture.
 *
 * Side effect: writes the file (and the folder, the first time).
 *
 * @param characterId - The character.
 * @param portrait - The picture.
 * @returns What to store in `characters.portraitUri`.
 * @throws When the file can't be written.
 */
export function savePortrait(characterId: string, { base64, type }: Portrait): string {
	new Directory(Paths.document, FOLDER).create({ intermediates: true, idempotent: true });
	const stored = `${FOLDER}/${characterId}.${type}`;
	new File(Paths.document, stored).write(base64, { encoding: "base64" });
	return stored;
}

/**
 * The address to show a stored picture from.
 *
 * @param stored - `characters.portraitUri`.
 * @returns The full address on this device, or null when there is no picture.
 */
export function portraitAddress(stored: string | null | undefined): string | null {
	if (!stored) return null;
	return stored.startsWith(`${FOLDER}/`) ? new File(Paths.document, stored).uri : stored;
}

/**
 * Deletes a stored picture. Never fails: a file left behind only takes up space.
 *
 * Side effect: deletes the file.
 *
 * @param stored - `characters.portraitUri`. Anything outside the app's portraits folder is left alone.
 */
export function deletePortrait(stored: string | null | undefined): void {
	if (!stored?.startsWith(`${FOLDER}/`)) return;
	try {
		const file = new File(Paths.document, stored);
		if (file.exists) file.delete();
	} catch {
		// Nothing depends on the file being gone.
	}
}
