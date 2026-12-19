/**
 * Tests the content import order and error handling in
 * `src/data/importManager.ts`: the content sample characters need comes
 * first, and one failing type is logged and skipped without stopping the rest.
 */

import {
	CHARACTER_CONTENT_TYPES,
	REMAINING_CONTENT_TYPES,
	seedAllIfEmpty,
	seedTypesIfEmpty,
} from "../../data/importManager";
import { isCached } from "../../db/contentDb";

// Every type reports "already cached", so nothing touches the network; the
// order of isCached calls shows the import order.
jest.mock("../../db/contentDb", () => ({
	isCached: jest.fn(async () => true),
	deleteBySource: jest.fn(),
	upsertMany: jest.fn(),
	upsertSource: jest.fn(),
}));

const isCachedMock = isCached as jest.Mock;

beforeEach(() => {
	isCachedMock.mockReset();
	isCachedMock.mockImplementation(async () => true);
});

describe("content import order", () => {
	it("puts the sample characters' race, background and class content first, and covers every type once", () => {
		expect(CHARACTER_CONTENT_TYPES).toEqual(["races", "backgrounds", "classes"]);
		const all = [...CHARACTER_CONTENT_TYPES, ...REMAINING_CONTENT_TYPES];
		expect(new Set(all).size).toBe(8);
		expect(REMAINING_CONTENT_TYPES).toContain("monsters");
	});

	it("imports types in the order given", async () => {
		await seedAllIfEmpty();
		const tables = isCachedMock.mock.calls.map((c) => c[0]);
		expect(tables.slice(0, 3)).toEqual(["contentRaces", "contentBackgrounds", "contentClasses"]);
		expect(tables).toHaveLength(8);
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
