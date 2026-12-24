/** Unit tests for downloading a linked picture: what's accepted, and that nothing makes it fail. The network is mocked. */

import { downloadPortrait } from "../../data/import/portraitLink";
import { linkSite } from "../../data/import/shared";

const mockFetch = jest.fn();
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));

const LINK = "https://i.example.com/a.png";
/** The first bytes of a PNG (with the length of its first part) and a JPEG. */
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
/** What a whole file of each has at its end. */
const PNG_END = [...Buffer.from("IEND")];
const JPEG_END = [0xff, 0xd9];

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

it("downloads a PNG or JPEG that arrives in pieces, without cookies", async () => {
	answer([new Uint8Array(PNG.slice(0, 3)), new Uint8Array([...PNG.slice(3), ...PNG_END])]);
	expect(await downloadPortrait(LINK)).toEqual({ type: "png", base64: Buffer.from([...PNG, ...PNG_END]).toString("base64") });
	expect(mockFetch).toHaveBeenCalledWith(LINK, expect.objectContaining({ credentials: "omit", redirect: "error" }));
	answer([new Uint8Array([...JPEG, ...JPEG_END])]);
	expect(await downloadPortrait(LINK)).toMatchObject({ type: "jpg" });
});

it("keeps every byte of a large picture", async () => {
	const bytes = Uint8Array.from({ length: 100_001 }, (_, i) => PNG[i] ?? i % 256);
	bytes.set(PNG_END, bytes.length - 4);
	answer([bytes]);
	expect((await downloadPortrait(LINK))?.base64).toBe(Buffer.from(bytes).toString("base64"));
});

it("gives no picture for a web page, an error, an empty answer or a file cut short", async () => {
	answer([new Uint8Array(Buffer.from("<html>"))]);
	expect(await downloadPortrait(LINK)).toBeNull();
	answer([new Uint8Array([...PNG, ...PNG_END])], { ok: false });
	expect(await downloadPortrait(LINK)).toBeNull();
	answer([], { body: null });
	expect(await downloadPortrait(LINK)).toBeNull();
	for (const start of [PNG, JPEG]) {
		answer([new Uint8Array(start)]);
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
	// A site that never answers, until the download is cancelled.
	mockFetch.mockImplementation((_link, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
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
