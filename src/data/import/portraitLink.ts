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
 * Joins pieces of a download.
 *
 * @param parts - The pieces.
 * @param size - Their total size.
 * @returns All the bytes.
 */
function join(parts: Uint8Array[], size: number): Uint8Array {
	const all = new Uint8Array(size);
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}

/**
 * Bytes as base64 text.
 *
 * @param bytes - The bytes.
 * @returns The text.
 */
function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
	return btoa(binary);
}

/**
 * Whether a PNG is there to its end. A PNG is a row of parts, each with its length (4 bytes), name (4), data and
 * checksum (4); the last is named IEND.
 *
 * @param bytes - The file.
 * @returns False when it was cut short.
 */
function wholePng(bytes: Uint8Array): boolean {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
	// The first 8 bytes only say that it's a PNG.
	for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) {
		if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === "IEND") return true;
	}
	return false;
}

/**
 * Whether a JPEG is there to its end. It starts with segments that say how long they are, one of which can hold a small
 * preview JPEG with an end of its own, so those are stepped over. The picture itself starts at FF DA and ends with FF D9.
 *
 * @param bytes - The file.
 * @returns False when it was cut short.
 */
function wholeJpeg(bytes: Uint8Array): boolean {
	let at = 2;
	while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
		// FF can be repeated in front of a segment as filling.
		at += bytes[at + 1] === 0xff ? 1 : 2 + bytes[at + 2] * 256 + bytes[at + 3];
	}
	if (bytes[at] !== 0xff || bytes[at + 1] !== 0xda) return false;
	for (let i = bytes.length - 2; i > at; i--) if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return true;
	return false;
}

/**
 * Downloads and checks a picture.
 *
 * @param link - The picture's address.
 * @param signal - Stops the download.
 * @returns The picture, or null when it's too large or not a whole JPEG or PNG.
 * @throws When the site can't be reached or sends the request on to another address.
 */
async function read(link: string, signal: AbortSignal): Promise<Portrait | null> {
	// The player was told which website is contacted, so being sent on to another address counts as a failure.
	const response = await fetch(link, { signal, credentials: "omit", redirect: "error" });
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
	const bytes = join(parts, size);
	const base64 = toBase64(bytes);
	const type = pictureType(base64);
	return type && (type === "png" ? wholePng(bytes) : wholeJpeg(bytes)) ? { base64, type } : null;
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
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Stopping a download doesn't always end the wait for its next piece, so the time limit gives the answer itself.
	const tooLate = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), TIME_LIMIT);
	});
	try {
		return await Promise.race([read(link, stop.signal), tooLate]);
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		// Also ends a download that was given up on halfway.
		stop.abort();
	}
}
