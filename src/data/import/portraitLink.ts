/** Downloads a character's picture when its file only has a link to it. */

import { fetch } from "expo/fetch";
import { linkSite, pictureType } from "./shared";
import type { Portrait } from "./types";

/** The largest picture kept (bytes). Card pictures are far smaller; anything bigger would only fill the storage. */
const MAX_BYTES = 8 * 1024 * 1024;

/** How long the whole download may take (ms), so a slow site doesn't hold up the import. */
const TIME_LIMIT = 15_000;

/** How many bytes are turned into text at a time: a function can't take millions of arguments. */
const CHUNK = 0x8000;

/**
 * Bytes as text with one character per byte, which is what btoa takes.
 *
 * @param parts - The bytes, in pieces.
 * @returns The text.
 */
function toBinary(parts: Uint8Array[]): string {
	let binary = "";
	for (const part of parts) for (let i = 0; i < part.length; i += CHUNK) binary += String.fromCharCode(...part.subarray(i, i + CHUNK));
	return binary;
}

/**
 * Downloads a picture. The character matters more than its picture, so this never fails.
 *
 * Side effect: contacts the picture's website, without cookies.
 *
 * @param link - The picture's address.
 * @returns The picture, or null when it can't be had: offline, too slow, too large, not secure, sent on to another address, or not a whole JPEG or PNG.
 */
export async function downloadPortrait(link: string): Promise<Portrait | null> {
	if (!linkSite(link)) return null;
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), TIME_LIMIT);
	try {
		// The player was told which website is contacted, so being sent on to another address counts as a failure.
		const response = await fetch(link, { signal: stop.signal, credentials: "omit", redirect: "error" });
		if (!response.ok || !response.body) return null;
		const parts: Uint8Array[] = [];
		let size = 0;
		// Read piece by piece, so a file that's too large is given up on before it fills the memory.
		const reader = response.body.getReader();
		for (let next = await reader.read(); !next.done; next = await reader.read()) {
			size += next.value.length;
			if (size > MAX_BYTES) return null;
			parts.push(next.value);
		}
		const binary = toBinary(parts);
		const base64 = btoa(binary);
		const type = pictureType(base64);
		// Every whole PNG has an IEND part and every whole JPEG the bytes FF D9 at its end. Without them the file was cut short.
		return type && binary.includes(type === "png" ? "IEND" : "\xff\xd9") ? { base64, type } : null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		// Also ends a download that was given up on halfway.
		stop.abort();
	}
}
