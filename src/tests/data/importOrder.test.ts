/**
 * Tests the content import order and error handling in
 * `src/data/importManager.ts`: the content sample characters need comes
 * first, one failing type is logged and skipped without stopping the rest,
 * and feats (which share contentFeatures) are cached and cleared by their own
 * feature types.
 */

import { transformSkill } from "../../data/srdTransforms";
import {
	CHARACTER_CONTENT_TYPES,
	REMAINING_CONTENT_TYPES,
	SHEET_CONTENT_TYPES,
	fetchPageWithRetry,
	fetchAndCache,
	refreshSrd,
	seedAllIfEmpty,
	seedTypesIfEmpty,
} from "../../data/importManager";
import { deleteBySource, deleteFeaturesByType, isCached, isFeatureTypeCached, isMagicItemCached, upsertMany } from "../../db/contentDb";
import { SRD_SOURCE_ID } from "../../data/srdTransforms";

// Every type reports "already cached", so nothing touches the network; the
// order of isCached calls shows the import order.
jest.mock("../../db/contentDb", () => ({
	isCached: jest.fn(async () => true),
	isFeatureTypeCached: jest.fn(async () => true),
	isMagicItemCached: jest.fn(async () => true),
	deleteBySource: jest.fn(),
	deleteFeaturesByType: jest.fn(async () => {}),
	upsertMany: jest.fn(),
	upsertSource: jest.fn(),
}));

const isCachedMock = isCached as jest.Mock;
const isFeatureTypeCachedMock = isFeatureTypeCached as jest.Mock;

beforeEach(() => {
	isCachedMock.mockReset();
	isCachedMock.mockImplementation(async () => true);
});

describe("content import order", () => {
	it("puts the sample characters' race, background and class content first, and covers every type once", () => {
		expect(CHARACTER_CONTENT_TYPES).toEqual(["races", "backgrounds", "classes"]);
		expect(SHEET_CONTENT_TYPES).toEqual(["items", "conditions", "skills", "spells"]);
		const all = [...CHARACTER_CONTENT_TYPES, ...SHEET_CONTENT_TYPES, ...REMAINING_CONTENT_TYPES];
		expect(all).toHaveLength(9);
		expect(new Set(all).size).toBe(9);
		expect(REMAINING_CONTENT_TYPES).toContain("monsters");
	});

	it("imports types in the order given", async () => {
		await seedAllIfEmpty();
		const tables = isCachedMock.mock.calls.map((c) => c[0]);
		expect(tables.slice(0, 7)).toEqual([
			"contentRaces",
			"contentBackgrounds",
			"contentClasses",
			"contentItems",
			"contentConditions",
			"contentSkills",
			"contentSpells",
		]);
		// Feats are checked by their own feature types, not by the shared contentFeatures table.
		expect(tables).toHaveLength(8);
		expect(tables).not.toContain("contentFeatures");
		expect(isFeatureTypeCachedMock).toHaveBeenCalledWith(SRD_SOURCE_ID, expect.arrayContaining(["FEAT", "FEAT_ORIGIN"]));
	});
});

describe("seedTypesIfEmpty", () => {
	it("reports success when every type is cached", async () => {
		await expect(seedTypesIfEmpty(CHARACTER_CONTENT_TYPES)).resolves.toBe(true);
	});

	it("logs a failing type, keeps going, and reports failure", async () => {
		const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
		isCachedMock.mockImplementation(async (table: string) => {
			if (table === "contentBackgrounds") throw new Error("offline");
			return true;
		});
		await expect(seedTypesIfEmpty(CHARACTER_CONTENT_TYPES)).resolves.toBe(false);
		expect(isCachedMock.mock.calls.map((c) => c[0])).toEqual(["contentRaces", "contentBackgrounds", "contentClasses"]);
		expect(warn).toHaveBeenCalledWith("Content import failed for backgrounds:", "offline");
		warn.mockRestore();
	});
});

describe("refreshSrd for feats", () => {
	it("removes only feat rows from contentFeatures, keeping class, race and background features", async () => {
		const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ results: [], next: null }) }));
		global.fetch = fetchMock as never;
		await refreshSrd("feats");
		expect(deleteBySource).not.toHaveBeenCalledWith("contentFeatures", expect.anything());
		expect(deleteFeaturesByType).toHaveBeenCalledWith(SRD_SOURCE_ID, [
			"FEAT",
			"FEAT_ORIGIN",
			"FEAT_FIGHTING_STYLE",
			"FEAT_EPIC_BOON",
			"FEAT_CLASS",
		]);
	});
});

describe("fetchPageWithRetry", () => {
	const page = { results: [{ key: "srd-2024_club" }], next: null };
	const wait = jest.fn(async () => {});
	const realFetch = global.fetch;

	afterEach(() => {
		global.fetch = realFetch;
		wait.mockClear();
	});

	/**
	 * Builds a fetch response.
	 *
	 * @param ok - Whether the status is OK.
	 * @param json - What json() does: returns the page, or throws like an HTML body.
	 * @returns The response stub.
	 */
	function response(ok: boolean, json: () => Promise<unknown>) {
		return { ok, status: ok ? 200 : 502, json } as unknown as Response;
	}

	it("retries after an HTML error page and returns the next good page", async () => {
		global.fetch = jest
			.fn()
			.mockResolvedValueOnce(response(true, async () => Promise.reject(new SyntaxError("JSON Parse error: Unexpected character: <"))))
			.mockResolvedValueOnce(response(false, async () => ({})))
			.mockResolvedValueOnce(response(true, async () => page)) as never;
		await expect(fetchPageWithRetry("https://x/items/", 3, wait)).resolves.toEqual(page);
		expect(wait).toHaveBeenCalledTimes(2);
	});

	it("throws the last error when every attempt fails", async () => {
		global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as never;
		await expect(fetchPageWithRetry("https://x/items/", 2, wait)).rejects.toThrow("offline");
		expect(global.fetch).toHaveBeenCalledTimes(2);
	});
});

describe("content downloads", () => {
	const realFetch = global.fetch;
	afterEach(() => {
		global.fetch = realFetch;
		(isMagicItemCached as jest.Mock).mockResolvedValue(true);
	});

	/**
	 * Builds a one-page Open5e response.
	 *
	 * @param results - The page's results.
	 * @returns The response stub.
	 */
	function page(results: unknown[]) {
		return { ok: true, status: 200, json: async () => ({ results, next: null }) } as unknown as Response;
	}

	it("re-imports when mundane items are cached but magic items aren't, saving mundane items first", async () => {
		(isMagicItemCached as jest.Mock).mockResolvedValue(false);
		const club = { key: "srd-2024_club", name: "Club", document: { key: "srd-2024" }, weapon: null, armor: null };
		global.fetch = jest.fn(async (url: string) => {
			if (String(url).includes("magicitems")) throw new Error("offline");
			return page([club]);
		}) as never;
		await expect(fetchAndCache("items")).rejects.toThrow("offline");
		const calls = (upsertMany as jest.Mock).mock.calls.filter((c) => c[0] === "contentItems");
		expect(calls).toHaveLength(1);
	});

	it("asks for JSON by address, and follows the next link as Open5e gives it", async () => {
		const next = "https://api.open5e.com/v2/skills/?format=json&page=2";
		(isCached as jest.Mock).mockResolvedValue(false);
		global.fetch = jest
			.fn()
			.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ results: [], next }) })
			.mockResolvedValueOnce(page([])) as never;
		await fetchAndCache("skills");
		expect((global.fetch as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["https://api.open5e.com/v2/skills/?format=json", next]);
	});

	it("skips the import when both kinds are cached", async () => {
		global.fetch = jest.fn() as never;
		await fetchAndCache("items");
		expect(global.fetch).not.toHaveBeenCalled();
	});
});

describe("transformSkill", () => {
	it("keeps the SRD 2024 description and upper-cases the ability", () => {
		expect(
			transformSkill({
				key: "animal-handling",
				name: "Animal Handling",
				ability: "wis",
				descriptions: [
					{ document: "srd-2014", desc: "Old text." },
					{ document: "srd-2024", desc: "Calm or train an animal." },
				],
			}),
		).toEqual({
			id: "animal-handling",
			sourceId: SRD_SOURCE_ID,
			name: "Animal Handling",
			ability: "WIS",
			description: "Calm or train an animal.",
			extraData: null,
		});
	});

	it("skips skills with no SRD 2024 text", () => {
		expect(transformSkill({ key: "a5e-ag_culture", name: "Culture", ability: "int", descriptions: [{ document: "a5e-ag", desc: "x" }] })).toBeNull();
	});
});
