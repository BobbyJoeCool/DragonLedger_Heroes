/**
 * Unit tests for the pane layout rules in `src/components/sheet/paneLayout.ts`
 * the tab drag payload guard, and the header's class badge lookup.
 */

import {
	DEFAULT_PANE_TABS,
	TABLET_MIN_SIDE,
	layoutKindFor,
	normalizePaneTabs,
	paneCount,
	paneNames,
	paneOfTab,
	placeTab,
	type TabId,
} from "../../../components/sheet/paneLayout";
import { isTabPayload } from "../../../components/sheet/tabPayload";
import { classIconKey } from "../../../components/sheet/SheetHeader";

describe("layoutKindFor", () => {
	it("treats anything with a short side under 600 pt as a phone, in either orientation", () => {
		expect(layoutKindFor(390, 844)).toBe("phone");
		expect(layoutKindFor(844, 390)).toBe("phone");
		expect(layoutKindFor(TABLET_MIN_SIDE - 1, 1000)).toBe("phone");
	});

	it("splits tablets by orientation, with a square window counting as portrait", () => {
		expect(layoutKindFor(1366, 1024)).toBe("tabletLandscape");
		expect(layoutKindFor(1024, 1366)).toBe("tabletPortrait");
		expect(layoutKindFor(TABLET_MIN_SIDE, TABLET_MIN_SIDE)).toBe("tabletPortrait");
	});
});

describe("pane counts and names", () => {
	it("matches the spec's table: 3 / 2 / 1 panes with their default tabs", () => {
		expect(paneCount("tabletLandscape")).toBe(3);
		expect(paneCount("tabletPortrait")).toBe(2);
		expect(paneCount("phone")).toBe(1);
		expect(DEFAULT_PANE_TABS.tabletLandscape).toEqual(["character", "spells", "stats"]);
		expect(DEFAULT_PANE_TABS.tabletPortrait).toEqual(["character", "stats"]);
		expect(DEFAULT_PANE_TABS.phone).toEqual(["character"]);
	});

	it("names panes by position", () => {
		expect(paneNames(1)).toEqual(["Main"]);
		expect(paneNames(2)).toEqual(["Left", "Right"]);
		expect(paneNames(3)).toEqual(["Left", "Middle", "Right"]);
	});
});

describe("normalizePaneTabs", () => {
	it("keeps a valid saved layout", () => {
		expect(normalizePaneTabs(["notes", "inventory", "character"], "tabletLandscape")).toEqual([
			"notes",
			"inventory",
			"character",
		]);
	});

	it.each([
		["missing", undefined],
		["the old {left, right} shape", { left: "spells", right: "stats" }],
		["the wrong length", ["character", "stats"]],
		["an unknown tab", ["character", "combat", "stats"]],
		["a duplicate tab", ["character", "character", "stats"]],
	])("falls back to the defaults when the saved value is %s", (_label, saved) => {
		expect(normalizePaneTabs(saved, "tabletLandscape")).toEqual(["character", "spells", "stats"]);
	});

	it("returns a fresh array the caller can change", () => {
		const result = normalizePaneTabs(undefined, "phone");
		result[0] = "notes";
		expect(DEFAULT_PANE_TABS.phone).toEqual(["character"]);
	});
});

describe("placeTab", () => {
	const tabs: TabId[] = ["character", "spells", "stats"];

	it("replaces the pane's tab when the tab is not open", () => {
		expect(placeTab(tabs, 1, "inventory")).toEqual(["character", "inventory", "stats"]);
	});

	it("swaps the two panes when the tab is open in another pane", () => {
		expect(placeTab(tabs, 2, "character")).toEqual(["stats", "spells", "character"]);
	});

	it("returns the same array when the tab is already in that pane or the pane does not exist", () => {
		expect(placeTab(tabs, 0, "character")).toBe(tabs);
		expect(placeTab(tabs, 3, "notes")).toBe(tabs);
		expect(placeTab(tabs, -1, "notes")).toBe(tabs);
	});

	it("does not change the input", () => {
		placeTab(tabs, 2, "character");
		expect(tabs).toEqual(["character", "spells", "stats"]);
	});

	it("works with a single pane", () => {
		expect(placeTab(["character"], 0, "spells")).toEqual(["spells"]);
	});
});

describe("paneOfTab and isTabPayload", () => {
	it("finds a tab's pane or -1", () => {
		expect(paneOfTab(["character", "stats"], "stats")).toBe(1);
		expect(paneOfTab(["character", "stats"], "notes")).toBe(-1);
	});

	it("accepts only tab payloads", () => {
		expect(isTabPayload({ kind: "tab", tab: "spells" })).toBe(true);
		expect(isTabPayload({ kind: "tab", tab: "combat" })).toBe(false);
		expect(isTabPayload({ kind: "item", tab: "spells" })).toBe(false);
		expect(isTabPayload("item:potion")).toBe(false);
		expect(isTabPayload(null)).toBe(false);
	});
});

describe("classIconKey", () => {
	it("finds the badge for plain and source-prefixed class ids", () => {
		expect(classIconKey("paladin")).toBe("paladin");
		expect(classIconKey("srd_paladin")).toBe("paladin");
		expect(classIconKey("SRD-2024_Wizard")).toBe("wizard");
		expect(classIconKey("homebrew-warlock")).toBe("warlock");
	});

	it("falls back to the plain badge for no class or an unknown one", () => {
		expect(classIconKey(null)).toBe("_none");
		expect(classIconKey(undefined)).toBe("_none");
		expect(classIconKey("blood-hunter")).toBe("_none");
		expect(classIconKey("paladinish")).toBe("_none");
	});
});
