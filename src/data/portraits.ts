/**
 * Character pictures, kept as files in the app's own documents folder.
 *
 * `characters.portraitUri` holds the path inside that folder
 * ("portraits/<character id>.jpg"), not a full address: iOS moves the folder
 * when the app is updated, and a saved full address would stop working.
 */

import { Directory, File, Paths } from "expo-file-system";
import { Image } from "react-native";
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
	new File(Paths.document, stored).writeSync(base64, { encoding: "base64" });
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

/** How long opening a picture may take (ms) before it counts as broken. */
const OPEN_LIMIT = 10_000;

/**
 * Whether a stored picture can really be shown: a file can start and end like a picture with nothing usable in between.
 *
 * Side effect: reads the file.
 *
 * @param stored - `characters.portraitUri`.
 * @returns True when it opens and isn't empty.
 */
export async function portraitOpens(stored: string): Promise<boolean> {
	const address = portraitAddress(stored);
	if (!address) return false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tooLate = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), OPEN_LIMIT);
	});
	try {
		const size = await Promise.race([Image.getSize(address), tooLate]);
		return !!size && size.width > 0 && size.height > 0;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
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
