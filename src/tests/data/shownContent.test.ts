/**
 * Unit tests for source-filtered content reads (src/data/shownContent.ts):
 * switched-off sources are left out of new choices, but what a character
 * already has stays available.
 */

import { getAllShown, shownOrOwned, shownRows } from "../../data/shownContent";
import { useSettingsStore } from "../../store/settingsStore";
import type { AppSettings } from "../../types/character";

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => [
		{ id: "srd_wizard", sourceId: "srd2024" },
		{ id: "hb_witch", sourceId: "homebrew-bob" },
	]),
}));

const ROWS = [
	{ id: "srd_wizard", sourceId: "srd2024" },
	{ id: "hb_witch", sourceId: "homebrew-bob" },
];

/**
 * Sets the content source switches.
 *
 * @param srd - SRD 5.2 on.
 * @param homebrew - Homebrew on.
 */
function switches(srd: boolean, homebrew: boolean): void {
	useSettingsStore.setState({ settings: { contentSources: { srd, open5e: true, homebrew, legacy2014: false } } as unknown as AppSettings });
}

describe("shown content", () => {
	it("shows everything but Legacy 2014 before settings load", () => {
		useSettingsStore.setState({ settings: null });
		expect(shownRows(ROWS)).toEqual(ROWS);
	});

	it("leaves out a switched-off source when reading a table", async () => {
		switches(true, false);
		expect(await getAllShown("contentClasses")).toEqual([{ id: "srd_wizard", sourceId: "srd2024" }]);
	});

	it("keeps rows the character already has, even from a switched-off source", () => {
		switches(false, true);
		expect(shownOrOwned(ROWS, ["srd_wizard"]).map((r) => r.id)).toEqual(["srd_wizard", "hb_witch"]);
		expect(shownOrOwned(ROWS, []).map((r) => r.id)).toEqual(["hb_witch"]);
	});
});
