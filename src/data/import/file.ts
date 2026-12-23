/** Picks a file with the system file picker and reads its text. */

import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ImportError } from "./types";

/** Largest file read (bytes). Real exports are at most a few MB; anything bigger is the wrong file and could exhaust memory. */
const MAX_BYTES = 25 * 1024 * 1024;

/** A file the player picked. */
export interface PickedFile {
	name: string;
	text: string;
}

/**
 * Opens the system file picker and reads the file chosen.
 *
 * Every file type is offered: apps save exports with types the system doesn't
 * always recognize as JSON or XML (text saved from a share sheet is .txt).
 *
 * Side effects: opens the picker, copies the file to the app's cache and deletes the copy after reading it.
 *
 * @returns The file, or null when the picker was cancelled.
 * @throws ImportError when the file is too large or can't be read.
 */
export async function pickFile(): Promise<PickedFile | null> {
	const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
	if (result.canceled) return null;
	const { uri, name } = result.assets[0];
	const file = new File(uri);
	try {
		if (file.size > MAX_BYTES) throw new ImportError("This file is too large to be a character export.");
		return { name, text: await file.text() };
	} catch (e) {
		if (e instanceof ImportError) throw e;
		throw new ImportError("This file couldn't be read. Try saving it to the device first.");
	} finally {
		try {
			file.delete();
		} catch {
			// Only a cached copy: the system clears it later if this fails.
		}
	}
}
