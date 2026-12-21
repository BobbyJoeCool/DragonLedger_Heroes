/**
 * @jest-environment node
 *
 * Round-trips the Compendium's bookmarks and recently viewed lists through
 * the real appSettings table (better-sqlite3 standing in for expo-sqlite).
 */

import Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";

let mockDb: Database.Database;

jest.mock("../../db/schema", () => ({
	/**
	 * Wraps the in-memory database in the expo-sqlite calls contentDb uses.
	 *
	 * @returns The adapter.
	 */
	getDb: () => ({
		getFirstAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).get(...params) ?? null,
		getAllAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).all(...params),
		runAsync: async (sql: string, params: unknown[] = []) => mockDb.prepare(sql).run(...params),
	}),
}));

import { getAppSettings, getByIds, getContentSources, getFeats, updateAppSettings } from "../../db/contentDb";

beforeEach(() => {
	mockDb = new Database(":memory:");
	mockDb.exec(CREATE_TABLES_SQL);
	mockDb.prepare(`INSERT INTO appSettings (id) VALUES ('settings')`).run();
});

afterEach(() => mockDb.close());

describe("Compendium settings", () => {
	it("start empty and keep what is saved", async () => {
		expect(await getAppSettings()).toMatchObject({ compendiumBookmarks: [], compendiumRecent: [] });
		await updateAppSettings({
			compendiumBookmarks: [{ category: "spells", id: "bless" }],
			compendiumRecent: [
				{ category: "monsters", id: "owlbear" },
				{ category: "spells", id: "bless" },
			],
		});
		const s = await getAppSettings();
		expect(s.compendiumBookmarks).toEqual([{ category: "spells", id: "bless" }]);
		expect(s.compendiumRecent).toEqual([
			{ category: "monsters", id: "owlbear" },
			{ category: "spells", id: "bless" },
		]);
	});
});

describe("content reads", () => {
	beforeEach(() => {
		mockDb.prepare(`INSERT INTO contentSources (id, name, importedAt) VALUES ('srd2024', 'SRD 2024 (Open5e)', 0)`).run();
		const feature = mockDb.prepare(`INSERT INTO contentFeatures (id, sourceId, name, featureType) VALUES (?, 'srd2024', ?, ?)`);
		feature.run("alert", "Alert", "FEAT_ORIGIN");
		feature.run("archery", "Archery", "FEAT_FIGHTING_STYLE");
		feature.run("rage", "Rage", "CLASS");
	});

	it("reads feats only, not other features", async () => {
		expect((await getFeats<{ id: string }>()).map((f) => f.id).sort()).toEqual(["alert", "archery"]);
	});

	it("reads rows by id, and nothing for no ids", async () => {
		expect((await getByIds<{ id: string }>("contentFeatures", ["rage", "missing"])).map((f) => f.id)).toEqual(["rage"]);
		expect(await getByIds("contentFeatures", [])).toEqual([]);
	});

	it("lists the imported sources", async () => {
		expect(await getContentSources()).toEqual([{ id: "srd2024", name: "SRD 2024 (Open5e)" }]);
	});
});
