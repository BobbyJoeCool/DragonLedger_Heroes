/** Unit tests for downloading a linked picture: what's accepted, and that nothing makes it fail. The network is mocked. */

import { downloadPortrait } from "../../data/import/portraitLink";
import { linkSite } from "../../data/import/shared";

const mockFetch = jest.fn();
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));

/** Real pictures of one pixel, in base64. */
const REAL = {
	png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
	jpg: "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAQABAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+L6KKK/lM/38P//Z",
};

const LINK = "https://i.example.com/a.png";
/**
 * One part of a PNG. The checksum isn't checked, so it's left 0.
 *
 * @param name - Its name.
 * @param data - Its data.
 * @returns The bytes.
 */
const chunk = (name: string, data: number[] = []) => [0, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...Buffer.from(name), ...data, 0, 0, 0, 0];
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk("IHDR", [0, 0, 0, 1])];
/** Has the name of the last part inside a text, which must not count as the end. */
const PNG_CUT = [...PNG_START, ...chunk("tEXt", [...Buffer.from("IEND")])];
const PNG = [...PNG_CUT, ...chunk("IEND")];
/** A segment that holds a preview: a small JPEG with its own start and end. */
const PREVIEW = [0xff, 0xe1, 0, 10, 0xff, 0xd8, 0xff, 0xda, 1, 1, 0xff, 0xd9];
const JPEG_CUT = [0xff, 0xd8, ...PREVIEW, 0xff, 0xff, 0xdb, 0, 3, 7, 0xff, 0xda, 0, 2, 5, 6];
const JPEG = [...JPEG_CUT, 0xff, 0xd9];

/**
 * Makes the site answer.
 *
 * @param pieces - The body, in the pieces it arrives in.
 * @param fields - Fields of the answer to change.
 */
function answer(pieces: Uint8Array[], fields: object = {}): void {
	const left = [...pieces];
	const read = async () => (left.length ? { done: false, value: left.shift() } : { done: true });
	mockFetch.mockResolvedValue({ ok: true, body: { getReader: () => ({ read }) }, ...fields });
}

beforeEach(() => mockFetch.mockReset());
afterEach(() => jest.useRealTimers());

it.each(["png", "jpg"] as const)("downloads a real %s", async (type) => {
	answer([new Uint8Array(Buffer.from(REAL[type], "base64"))]);
	expect(await downloadPortrait(LINK)).toEqual({ type, base64: REAL[type] });
});

it("downloads a PNG or JPEG that arrives in pieces, without cookies", async () => {
	answer([new Uint8Array(PNG.slice(0, 3)), new Uint8Array(PNG.slice(3))]);
	expect(await downloadPortrait(LINK)).toEqual({ type: "png", base64: Buffer.from(PNG).toString("base64") });
	expect(mockFetch).toHaveBeenCalledWith(LINK, expect.objectContaining({ credentials: "omit", redirect: "error" }));
	answer([new Uint8Array(JPEG)]);
	expect(await downloadPortrait(LINK)).toMatchObject({ type: "jpg" });
});

it("keeps every byte of a large picture", async () => {
	const bytes = new Uint8Array([...PNG_START, ...chunk("IDAT", Array.from({ length: 100_001 }, (_, i) => i % 256)), ...chunk("IEND")]);
	answer([bytes]);
	expect((await downloadPortrait(LINK))?.base64).toBe(Buffer.from(bytes).toString("base64"));
});

it("gives no picture for a web page, an error, an empty answer or a file cut short", async () => {
	answer([new Uint8Array(Buffer.from("<html>"))]);
	expect(await downloadPortrait(LINK)).toBeNull();
	answer([new Uint8Array(PNG)], { ok: false });
	expect(await downloadPortrait(LINK)).toBeNull();
	answer([], { body: null });
	expect(await downloadPortrait(LINK)).toBeNull();
	for (const cut of [PNG_CUT, PNG_START.slice(0, 14), JPEG_CUT, JPEG.slice(0, 2 + PREVIEW.length)]) {
		answer([new Uint8Array(cut)]);
		expect(await downloadPortrait(LINK)).toBeNull();
	}
});

it("stops at 8 MB and cancels the rest", async () => {
	const piece = new Uint8Array(5 * 1024 * 1024);
	piece.set(PNG);
	answer([piece, piece, piece]);
	expect(await downloadPortrait(LINK)).toBeNull();
	expect(mockFetch.mock.calls[0][1].signal.aborted).toBe(true);
});

it("gives up when offline or after 15 seconds", async () => {
	mockFetch.mockRejectedValue(new Error("offline"));
	expect(await downloadPortrait(LINK)).toBeNull();
	jest.useFakeTimers();
	// A site that starts to answer and then goes quiet, even when the download is cancelled.
	mockFetch.mockResolvedValue({ ok: true, body: { getReader: () => ({ read: () => new Promise(() => {}) }) } });
	const waiting = downloadPortrait(LINK);
	jest.advanceTimersByTime(15_000);
	expect(await waiting).toBeNull();
});

it("never contacts an address that isn't plain https", async () => {
	for (const link of ["http://example.com/a.png", "file:///a.png", "https://good.com@evil.com/a.png", "https://", ""]) {
		expect(linkSite(link)).toBeNull();
		expect(await downloadPortrait(link)).toBeNull();
	}
	expect(mockFetch).not.toHaveBeenCalled();
	expect(linkSite("https://I.Example.com:8443/a.png?x=1")).toBe("i.example.com");
});
