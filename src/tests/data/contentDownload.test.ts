/**
 * Tests for the content download (`src/data/contentDownload.ts`): its order,
 * each type's status, retrying, and when the sample characters are added. The
 * downloads, the samples and the character store are mocked; the content store
 * is real. Each test loads the module afresh, as opening the app does.
 */

import type { ContentType } from "../../data/importManager";
import type { ContentStatus } from "../../store/contentStore";

const mockCached = new Set<string>();
const mockFetch = jest.fn(async (_type: string): Promise<void> => {});
const mockIsCached = jest.fn(async (type: string) => mockCached.has(type));
jest.mock("../../data/importManager", () => ({
	CHARACTER_CONTENT_TYPES: ["races", "backgrounds", "classes"],
	SHEET_CONTENT_TYPES: ["items", "conditions", "skills", "spells"],
	REMAINING_CONTENT_TYPES: ["feats", "monsters"],
	fetchAndCache: (type: string) => mockFetch(type),
	isTypeCached: (type: string) => mockIsCached(type),
}));
const mockSeed = jest.fn(async () => true);
jest.mock("../../data/seedCharacters", () => ({ seedCharactersIfEmpty: () => mockSeed() }));
const mockLoadList = jest.fn(async (_options: { startOver: boolean }) => {});
jest.mock("../../store/characterStore", () => ({ useCharacterStore: { getState: () => ({ loadCharacterList: mockLoadList }) } }));

const ALL: ContentType[] = ["races", "backgrounds", "classes", "items", "conditions", "skills", "spells", "feats", "monsters"];

let download: typeof import("../../data/contentDownload");
let store: typeof import("../../store/contentStore").useContentStore;
let warn: jest.SpyInstance;

/** @returns Every type's status now. */
const status = (): ContentStatus => store.getState().status;

/**
 * Makes some downloads fail.
 *
 * @param types - The types that fail; none makes all succeed.
 */
function failing(...types: ContentType[]): void {
	mockFetch.mockImplementation(async (type) => {
		if (types.includes(type as ContentType)) throw new Error("offline");
	});
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.resetModules();
	mockCached.clear();
	mockSeed.mockResolvedValue(true);
	failing();
	warn = jest.spyOn(console, "warn").mockImplementation(() => {});
	download = require("../../data/contentDownload");
	store = require("../../store/contentStore").useContentStore;
});
afterEach(() => warn.mockRestore());

it("downloads every type in order, adding the samples before the large ones", async () => {
	const order: string[] = [];
	mockFetch.mockImplementation(async (type) => void order.push(type));
	mockSeed.mockImplementation(async () => {
		order.push("samples");
		return true;
	});
	expect(status().races).toBe("checking");
	await download.downloadContent();
	expect(order).toEqual([...ALL.slice(0, 7), "samples", "feats", "monsters"]);
	expect(mockLoadList).toHaveBeenCalledWith({ startOver: true });
	expect(new Set(Object.values(status()))).toEqual(new Set(["ready"]));
});

it("never says it's downloading on a device that has everything", async () => {
	ALL.forEach((t) => mockCached.add(t));
	const seen = new Set<string>();
	store.subscribe((s) => Object.values(s.status).forEach((v) => seen.add(v)));
	mockSeed.mockResolvedValue(false);
	await download.downloadContent();
	expect(mockFetch).not.toHaveBeenCalled();
	expect([...seen]).toEqual(["ready"]);
	expect(mockLoadList).toHaveBeenCalledWith({ startOver: false });
});

it("marks a failed type, logs it and goes on with the rest", async () => {
	failing("items");
	const before = store.getState().revision;
	await download.downloadContent();
	expect(status()).toMatchObject({ items: "failed", conditions: "ready", monsters: "ready" });
	expect(warn).toHaveBeenCalledWith("Content import failed for items:", "offline");
	// Screens read again even after a failure: some of its rows may have been saved.
	expect(store.getState().revision).toBe(before + ALL.length);
	expect(mockSeed).toHaveBeenCalledTimes(1);
});

it("retries only what failed, and then adds the samples a new install missed", async () => {
	failing("classes");
	await download.downloadContent();
	expect(mockSeed).not.toHaveBeenCalled();
	failing();
	mockFetch.mockClear();
	await download.retryDownloads();
	expect(mockFetch.mock.calls).toEqual([["classes"]]);
	expect(status().classes).toBe("ready");
	expect(mockSeed).toHaveBeenCalledTimes(1);
});

it("doesn't add the samples a second time on a later retry", async () => {
	failing("monsters");
	await download.downloadContent();
	await download.retryDownloads();
	expect(status().monsters).toBe("failed");
	expect(mockSeed).toHaveBeenCalledTimes(1);
});

it("puts a failed type back in line while others are still downloading", async () => {
	let finishItems: () => void = () => {};
	let racesTries = 0;
	mockFetch.mockImplementation(async (type) => {
		if (type === "races" && ++racesTries === 1) throw new Error("offline");
		if (type === "items") await new Promise<void>((resolve) => (finishItems = resolve));
	});
	const first = download.downloadContent();
	while (status().items !== "downloading") await Promise.resolve();
	const second = download.retryDownloads();
	expect(second).toBe(first);
	expect(status().races).toBe("waiting");
	finishItems();
	await first;
	expect(mockFetch.mock.calls.map((c) => c[0]).slice(0, 5)).toEqual(["races", "backgrounds", "classes", "items", "races"]);
	expect(status().races).toBe("ready");
	expect(mockFetch).toHaveBeenCalledTimes(ALL.length + 1);
});

it("tries the download when the device can't be checked, and survives failing samples", async () => {
	mockIsCached.mockRejectedValueOnce(new Error("locked"));
	mockSeed.mockRejectedValue(new Error("disk full"));
	await download.downloadContent();
	expect(mockFetch).toHaveBeenCalledWith("races");
	expect(warn).toHaveBeenCalledWith("Seeding sample characters failed:", "disk full");
	expect(status().monsters).toBe("ready");
});

it("sums up statuses, a failure first", () => {
	const { overallStatus } = require("../../store/contentStore") as typeof import("../../store/contentStore");
	expect(overallStatus(["downloading", "failed", "ready"])).toBe("failed");
	expect(overallStatus(["checking", "waiting"])).toBe("downloading");
	expect(overallStatus(["ready", "checking"])).toBe("checking");
	expect(overallStatus([])).toBe("ready");
});
