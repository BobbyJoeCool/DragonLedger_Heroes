/**
 * Component tests for Import (Phase 9.9b): the four steps with a real file
 * text, and each way it can stop. The file picker and the database are mocked.
 */

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { loadCatalog, withFeatures } from "../../data/import/save";
import { setDownloads } from "../helpers/contentStatus";
import { ImportScreen } from "../../screens/import/ImportScreen";
import { useCharacterStore } from "../../store/characterStore";
import { ImportError, type Catalog } from "../../data/import/types";
import type { CharacterBundle } from "../../data/characterExport";
import type { Character } from "../../types/character";
import { characterCraftSampleText, fightClubSampleText } from "../../data/import/sampleFile";
import { CATALOG, bundle, fileText, state } from "../helpers/importFixtures";

let mockCatalog: Catalog;
const mockSave = jest.fn(async (list: { bundle: CharacterBundle }[]) => list.map((_, i) => ({ id: `new-${i}`, pictureLost: false })));
jest.mock("../../data/import/save", () => ({
	loadCatalog: jest.fn(async () => mockCatalog),
	withFeatures: jest.fn(async (c: Catalog) => c),
	DOWNLOADS: jest.requireActual("../../data/import/save").DOWNLOADS,
	pendingKinds: jest.requireActual("../../data/import/save").pendingKinds,
	saveImports: (list: { bundle: CharacterBundle }[]) => mockSave(list),
}));

const mockRetry = jest.fn();
jest.mock("../../data/contentDownload", () => ({ retryDownloads: () => mockRetry() }));

const mockPick = jest.fn();
jest.mock("../../data/import/file", () => ({ pickFile: () => mockPick() }));

const mockKept = jest.fn();
jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => []),
	getCharacterImport: (id: string) => mockKept(id),
}));

jest.mock("../../db/contentDb", () => ({
	...jest.requireActual("../../db/contentDb"),
	getAll: jest.fn(async (table: string) => (table === "contentClasses" ? [{ id: "srd_paladin", name: "Paladin" }] : table === "contentRaces" ? [{ id: "srd_dwarf", name: "Dwarf" }] : [])),
}));
jest.mock("../../purchases/purchaseManager", () => ({ getCustomerInfo: jest.fn(async () => null) }));

/** What currently listens for the screen being closed. */
const leaveListeners = new Set<(e: { preventDefault: () => void }) => void>();
const navigation = {
	goBack: jest.fn(),
	navigate: jest.fn(),
	popTo: jest.fn(),
	addListener: (_event: string, listener: (e: { preventDefault: () => void }) => void) => {
		leaveListeners.add(listener);
		return () => leaveListeners.delete(listener);
	},
};

/**
 * Tries to close the screen the way Android's Back button does.
 *
 * @returns True when the screen refused.
 */
function leaveBlocked(): boolean {
	const preventDefault = jest.fn();
	leaveListeners.forEach((l) => l({ preventDefault }));
	return preventDefault.mock.calls.length > 0;
}

/**
 * Renders Import.
 *
 * @param redoCharacterId - Set to open "Import again" for a character.
 * @returns Resolves when its first reads settle.
 */
async function renderImport(redoCharacterId?: string): Promise<void> {
	render(<ImportScreen navigation={navigation as never} route={{ key: "i", name: "Import", params: redoCharacterId ? { redoCharacterId } : undefined } as never} />);
	await act(async () => {});
}

/**
 * Taps something and waits for what it starts.
 *
 * @param testID - Its test id.
 * @returns Resolves when settled.
 */
async function tap(testID: string): Promise<void> {
	await act(async () => {
		fireEvent.press(screen.getByTestId(testID));
	});
}

/**
 * Renders Import and picks a file.
 *
 * @param text - The file's text.
 * @returns Resolves when it was read.
 */
async function pick(text: string): Promise<void> {
	mockPick.mockResolvedValue({ name: "Drake.json", text });
	await renderImport();
	await tap("import-choose");
}

/** A character with a pack under another name and a coin nothing matches. */
const WITH_ITEMS = bundle({
	state: state({
		inventory: [
			{ id: "i1", itemContentId: "x_explorers-pack", quantity: 1, equipped: false, attuned: false },
			{ id: "i2", itemContentId: "x_lucky-coin", quantity: 1, equipped: false, attuned: false },
		],
	}),
});

/**
 * Sets how many finished characters Home already has.
 *
 * @param n - The number.
 */
function existing(n: number): void {
	useCharacterStore.setState({ characters: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, isDraft: false }) as Character) });
}

beforeEach(() => {
	jest.clearAllMocks();
	mockCatalog = CATALOG;
	setDownloads();
	leaveListeners.clear();
	existing(0);
});

it("imports a file that matches completely without a fix step, then opens the sheet", async () => {
	await pick(fileText(bundle()));
	expect(screen.getByTestId("import-title").props.children).toBe("Drake.json");
	expect(screen.getByLabelText("Drake, Dwarf • Paladin, level 1")).toBeTruthy();
	expect(screen.queryByTestId("import-check-unmatched")).toBeNull();
	expect(withFeatures).not.toHaveBeenCalled();
	await tap("import-confirm");
	expect(mockSave).toHaveBeenCalledTimes(1);
	expect(mockSave.mock.calls[0][0][0]).toMatchObject({ bundle: { character: { name: "Drake" } }, origin: { source: "dragonLedger", fileName: "Drake.json" } });
	expect(screen.getByText("Drake is ready")).toBeTruthy();
	await tap("import-open");
	// Home first, so a sheet Import was opened from (☰ → Settings) doesn't stay underneath.
	expect(navigation.popTo).toHaveBeenCalledWith("CharacterList", { tab: "characters" });
	expect(navigation.navigate).toHaveBeenCalledWith("CharacterSheet", { characterId: "new-0" });
	expect(navigation.popTo.mock.invocationCallOrder[0]).toBeLessThan(navigation.navigate.mock.invocationCallOrder[0]);
});

it("suggests matches, lets one be changed, and keeps the rest as custom items", async () => {
	await pick(fileText(WITH_ITEMS));
	expect(screen.getByLabelText("Items: 0 / 2")).toBeTruthy();
	expect(screen.getByLabelText("2 things not matched: fix next")).toBeTruthy();
	await tap("import-next");
	expect(screen.getByLabelText("Explorers Pack: Explorer’s Pack. Change match")).toBeTruthy();
	expect(screen.getByLabelText("Lucky Coin: Keep as custom item. Change match")).toBeTruthy();
	await tap("import-fix-item:x_explorers-pack");
	fireEvent.changeText(screen.getByTestId("import-match-search"), "rop");
	expect(screen.queryByTestId("import-match-srd_explorers-pack")).toBeNull();
	await tap("import-match-srd_rope");
	expect(screen.getByLabelText("Explorers Pack: Rope. Change match")).toBeTruthy();
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0][0].bundle.state.inventory).toMatchObject([{ itemContentId: "srd_rope" }, { itemContentId: "custom", customName: "Lucky Coin" }]);
});

it("won't import until an unknown class is matched", async () => {
	await pick(fileText(bundle({ hpRolls: [] }, { classes: [{ id: "c", characterId: "", classId: "x_zzz", subclassId: null, level: 1, order: 0 }] })));
	await tap("import-next");
	expect(screen.getByTestId("import-problem").props.children).toBe("Pick a class to use for Zzz.");
	// What the matched class gives is read, for the changes the player made to its features.
	expect(withFeatures).toHaveBeenCalledTimes(1);
	expect(screen.getByTestId("import-confirm").props.accessibilityState).toMatchObject({ disabled: true });
	await tap("import-fix-class:x_zzz");
	expect(screen.queryByTestId("import-match-none")).toBeNull();
	await tap("import-match-srd_wizard");
	expect(screen.queryByTestId("import-problem")).toBeNull();
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0][0].bundle.character.classes[0].classId).toBe("srd_wizard");
});

it("imports only the characters ticked in a file with several", async () => {
	await pick(fileText(bundle(), bundle({}, { name: "Vigo" })));
	await tap("import-character-0");
	expect(screen.getByTestId("import-character-0").props.accessibilityState).toMatchObject({ checked: false });
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0].map((x) => x.bundle.character.name)).toEqual(["Vigo"]);
});

it("shows several imported characters with only Back to Home", async () => {
	await pick(fileText(bundle(), bundle({}, { name: "Vigo" })));
	await tap("import-confirm");
	expect(screen.getByText("2 characters are ready")).toBeTruthy();
	expect(screen.queryByTestId("import-open")).toBeNull();
	await tap("import-home");
	expect(navigation.popTo).toHaveBeenCalledWith("CharacterList", { tab: "characters" });
});

it("stops at the free tier's 3 characters, counting how many are ticked", async () => {
	existing(2);
	await pick(fileText(bundle(), bundle({}, { name: "Vigo" })));
	expect(screen.getByTestId("import-limit")).toBeTruthy();
	expect(screen.getByTestId("import-confirm").props.accessibilityState).toMatchObject({ disabled: true });
	await tap("import-character-1");
	expect(screen.queryByTestId("import-limit")).toBeNull();
	expect(screen.getByTestId("import-confirm").props.accessibilityState).not.toMatchObject({ disabled: true });
	await tap("import-character-0");
	expect(screen.getByTestId("import-confirm").props.accessibilityState).toMatchObject({ disabled: true });
});

it("explains a file it can't use and stays on step 1", async () => {
	await pick("<pc></pc>");
	expect(screen.getByTestId("import-error").props.children).toContain("isn't Dragon Ledger JSON");
	expect(screen.getByTestId("import-step-source")).toBeTruthy();
});

it("shows the picker's own error, and nothing when it's cancelled", async () => {
	mockPick.mockRejectedValueOnce(new ImportError("This file is too large to be a character export."));
	await renderImport();
	await tap("import-choose");
	expect(screen.getByTestId("import-error").props.children).toContain("too large");
	mockPick.mockResolvedValueOnce(null);
	await tap("import-choose");
	expect(screen.queryByTestId("import-error")).toBeNull();
	expect(screen.getByTestId("import-step-source")).toBeTruthy();
});

it("says content is still downloading, and checks the file again by itself when it's here", async () => {
	setDownloads({ items: "downloading" });
	mockCatalog = { ...CATALOG, item: [] };
	await pick(fileText(WITH_ITEMS, bundle({}, { name: "Vigo" })));
	await tap("import-character-1");
	expect(screen.getByTestId("import-waiting-text")).toHaveTextContent(/still downloading/);
	expect(screen.queryByTestId("import-retry")).toBeNull();
	expect(screen.getByTestId("import-next").props.accessibilityState).toMatchObject({ disabled: true });
	mockCatalog = CATALOG;
	await act(async () => setDownloads());
	expect(screen.queryByTestId("import-waiting")).toBeNull();
	// The ticks stay as the player left them.
	expect(screen.getByTestId("import-character-1").props.accessibilityState).toMatchObject({ checked: false });
	await tap("import-next");
	expect(screen.getByLabelText("Explorers Pack: Explorer’s Pack. Change match")).toBeTruthy();
});

it("says a download failed, and can try again", async () => {
	setDownloads({ items: "failed" });
	await pick(fileText(WITH_ITEMS));
	expect(screen.getByTestId("import-waiting-text")).toHaveTextContent(/for Drake didn’t download/);
	await tap("import-retry");
	expect(mockRetry).toHaveBeenCalledTimes(1);
	await act(async () => setDownloads({ items: "downloading" }));
	expect(screen.getByTestId("import-waiting-text")).toHaveTextContent(/still downloading/);
});

it.each(["failed", "downloading"] as const)("goes on without content that's %s, to match by hand", async (state) => {
	setDownloads({ items: state });
	mockCatalog = { ...CATALOG, item: [] };
	await pick(fileText(WITH_ITEMS));
	await tap("import-go-on");
	expect(screen.queryByTestId("import-go-on")).toBeNull();
	await tap("import-next");
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0][0].bundle.state.inventory).toMatchObject([{ itemContentId: "custom" }, { itemContentId: "custom", customName: "Lucky Coin" }]);
});

it("keeps the player's answers when the file is checked again, and asks no more about what's here now", async () => {
	setDownloads({ items: "downloading" });
	mockCatalog = { ...CATALOG, item: CATALOG.item.filter((i) => i.id === "srd_rope") };
	await pick(fileText(WITH_ITEMS));
	await tap("import-go-on");
	await tap("import-next");
	await tap("import-fix-item:x_lucky-coin");
	await tap("import-match-srd_rope");
	await tap("import-back");
	mockCatalog = CATALOG;
	await act(async () => setDownloads());
	await tap("import-next");
	// The coin stays the rope the player picked; the pack, only suggested, has its new match.
	expect(screen.getByLabelText("Lucky Coin: Rope. Change match")).toBeTruthy();
	expect(screen.getByLabelText("Explorers Pack: Explorer’s Pack. Change match")).toBeTruthy();
});

it("checks the file again when a download fails, for the part of it that arrived", async () => {
	setDownloads({ items: "downloading" });
	mockCatalog = { ...CATALOG, item: [] };
	await pick(fileText(WITH_ITEMS));
	jest.mocked(loadCatalog).mockClear();
	mockCatalog = CATALOG;
	await act(async () => setDownloads({ items: "failed" }));
	// Once, not over and over.
	expect(loadCatalog).toHaveBeenCalledTimes(1);
	expect(screen.getByTestId("import-waiting-text")).toHaveTextContent(/didn’t download/);
	await tap("import-go-on");
	await tap("import-next");
	expect(screen.getByLabelText("Explorers Pack: Explorer’s Pack. Change match")).toBeTruthy();
});

it("can't go on without any classes, because a character needs one", async () => {
	setDownloads({ classes: "failed" });
	mockCatalog = { ...CATALOG, class: [] };
	await pick(fileText(bundle()));
	expect(screen.getByTestId("import-waiting-help")).toHaveTextContent(/needs a class/);
	expect(screen.queryByTestId("import-go-on")).toBeNull();
	expect(screen.getByTestId("import-retry")).toBeTruthy();
	expect(screen.getByTestId("import-next").props.accessibilityState).toMatchObject({ disabled: true });
});

it("doesn't keep checking the file when reading it again fails", async () => {
	setDownloads({ items: "failed" });
	await pick(fileText(WITH_ITEMS));
	jest.mocked(loadCatalog).mockClear().mockRejectedValueOnce(new Error("locked"));
	await act(async () => setDownloads());
	expect(loadCatalog).toHaveBeenCalledTimes(1);
	expect(screen.getByTestId("import-error")).toHaveTextContent(/couldn't be checked again/);
});

it("reports a failed save and can try again", async () => {
	mockSave.mockRejectedValueOnce(new Error("disk full"));
	await pick(fileText(bundle()));
	await tap("import-confirm");
	expect(screen.getByTestId("import-error").props.children).toContain("Nothing was added");
	await tap("import-confirm");
	expect(screen.getByText("Drake is ready")).toBeTruthy();
});

it("starts Import again at step 2 with the kept file, and Cancel closes it", async () => {
	mockKept.mockResolvedValue({ source: "dragonLedger", fileName: "Old Drake.json", original: fileText(bundle()) });
	await renderImport("d");
	expect(mockKept).toHaveBeenCalledWith("d");
	expect(screen.getByText("Old Drake.json")).toBeTruthy();
	expect(screen.getByTestId("import-step-check")).toBeTruthy();
	await tap("import-back");
	expect(navigation.goBack).toHaveBeenCalled();
});

it("says so when the kept file is gone", async () => {
	mockKept.mockResolvedValue(null);
	await renderImport("d");
	expect(screen.getByTestId("import-error").props.children).toContain("isn't here any more");
});

it("offers all three apps, one ticked at a time", async () => {
	await renderImport();
	await tap("import-source-characterCraft");
	expect(screen.getByLabelText("Character Craft").props.accessibilityState).toMatchObject({ checked: true });
	expect(screen.getByLabelText("Fight Club 5e").props.accessibilityState).toMatchObject({ checked: false });
	expect(screen.getByText(/tap the share icon on the character.s card, then Share\. Save the \.json file/)).toBeTruthy();
	expect(screen.getByText("More apps coming soon")).toBeTruthy();
});

it("locks the pick list while saving, so Done shows exactly who was saved", async () => {
	let finish: (saved: { id: string; pictureLost: boolean }[]) => void = () => {};
	mockSave.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
	await pick(fileText(bundle(), bundle({}, { name: "Vigo" })));
	await tap("import-confirm");
	await tap("import-character-0");
	expect(screen.getByTestId("import-character-0").props.accessibilityState).toMatchObject({ checked: true, disabled: true });
	expect(leaveBlocked()).toBe(true);
	await act(async () => finish(["new-0", "new-1"].map((id) => ({ id, pictureLost: false }))));
	expect(leaveBlocked()).toBe(false);
	expect(screen.getByText("2 characters are ready")).toBeTruthy();
});

it("warns when two classes are matched to the same one, instead of crashing", async () => {
	const classes = [
		{ id: "a", characterId: "", classId: "srd_paladin", subclassId: null, level: 2, order: 0 },
		{ id: "b", characterId: "", classId: "x_paladins", subclassId: null, level: 1, order: 1 },
	];
	await pick(fileText(bundle({}, { classes })));
	await tap("import-next");
	expect(screen.getByTestId("import-problem").props.children).toContain("same class");
	await tap("import-fix-class:x_paladins");
	await tap("import-match-srd_wizard");
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0][0].bundle.hpRolls.map((r) => r.classId)).toEqual(["srd_paladin", "srd_paladin", "srd_wizard"]);
});

it("names the characters in a backup that can't be imported", async () => {
	await pick(fileText(bundle(), bundle({}, { name: "Vigo", classes: [] })));
	expect(screen.getByTestId("import-unusable-0")).toHaveTextContent("Left out: Vigo has no class in this file, so it can't be imported.");
	await tap("import-confirm");
	expect(screen.getByText("Drake is ready")).toBeTruthy();
});

it("lets the others be imported while one character's content is still downloading", async () => {
	setDownloads({ items: "downloading" });
	await pick(fileText(bundle({ state: WITH_ITEMS.state }, { name: "Vigo" }), bundle()));
	expect(screen.getByTestId("import-waiting")).toHaveTextContent(/content for Vigo is still downloading/);
	expect(screen.getByTestId("import-next").props.accessibilityState).toMatchObject({ disabled: true });
	await tap("import-character-0");
	expect(screen.queryByTestId("import-waiting")).toBeNull();
	await tap("import-confirm");
	expect(mockSave.mock.calls[0][0].map((x) => x.bundle.character.name)).toEqual(["Drake"]);
});

it("imports a character that has everything while other content is still downloading", async () => {
	setDownloads({ items: "downloading", monsters: "waiting" });
	await pick(fileText(bundle()));
	await tap("import-confirm");
	expect(screen.getByText("Drake is ready")).toBeTruthy();
});

it("keeps the Done buttons off until Home's list is refreshed", async () => {
	let refreshed: () => void = () => {};
	const load = jest.spyOn(useCharacterStore.getState(), "loadCharacterList").mockImplementationOnce(() => new Promise<void>((resolve) => (refreshed = resolve)));
	await pick(fileText(bundle()));
	await tap("import-confirm");
	expect(screen.getByText("Drake is ready")).toBeTruthy();
	await tap("import-open");
	expect(navigation.navigate).not.toHaveBeenCalled();
	await act(async () => refreshed());
	await tap("import-open");
	expect(navigation.navigate).toHaveBeenCalledWith("CharacterSheet", { characterId: "new-0" });
	load.mockRestore();
});

it("imports a Fight Club file: names are matched, covered features left out, the picture passed on", async () => {
	mockCatalog = {
		...CATALOG,
		class: [...CATALOG.class, { id: "srd_monk", name: "Monk", hitDie: 8, features: [{ id: "f_arts", name: "Martial Arts", level: 1 }] }],
		species: [{ id: "srd_dwarf", name: "Dwarf", features: [{ id: "f_dark", name: "Darkvision", level: 1 }] }],
		item: [...CATALOG.item, { id: "srd_quarterstaff", name: "Quarterstaff" }],
	};
	mockPick.mockResolvedValue({ name: "Brawler.xml", text: fightClubSampleText() });
	await renderImport();
	await tap("import-source-fightClub");
	expect(screen.getByText(/export it as an \.xml file/)).toBeTruthy();
	await tap("import-choose");
	// 8 features in the file; Martial Arts and Darkvision come with the Monk and the Dwarf.
	expect(screen.getByTestId("import-check-features").props.accessibilityLabel).toContain("6");
	await tap("import-next");
	expect(screen.getByLabelText(/^Hill Dwarf: Dwarf/)).toBeTruthy();
	await tap("import-confirm");
	const [[saved]] = mockSave.mock.calls as unknown as [[{ bundle: CharacterBundle; origin: { source: string; fileName: string }; portrait: { type: string } }[]]];
	expect(saved[0].bundle.character).toMatchObject({ name: "Maestro Brawler", raceId: "srd_dwarf", backgroundId: null, classes: [{ classId: "srd_monk", subclassId: null }] });
	expect(saved[0].bundle.features.map((f) => f.name)).not.toContain("Martial Arts");
	expect(saved[0]).toMatchObject({ origin: { source: "fightClub", fileName: "Brawler.xml" }, portrait: { type: "png" } });
});

describe("a Character Craft file with a linked picture", () => {
	/** Picks the sample character, with a picture link, and goes to the step before Import. */
	const pickLinked = async () => {
		mockCatalog = { ...CATALOG, class: [...CATALOG.class, { id: "srd_bard", name: "Bard", hitDie: 8 }] };
		mockPick.mockResolvedValue({ name: "Tinker.json", text: JSON.stringify({ ...JSON.parse(characterCraftSampleText()), image: "https://i.example.com/a.png" }) });
		await renderImport();
		await tap("import-source-characterCraft");
		await tap("import-choose");
	};

	it("names the website first, and passes the link on only when Import is tapped", async () => {
		await pickLinked();
		expect(screen.getByTestId("import-picture-site")).toHaveTextContent("The picture will be downloaded from i.example.com.");
		await tap("import-next");
		expect(mockSave).not.toHaveBeenCalled();
		await tap("import-confirm");
		expect(mockSave.mock.calls[0][0][0]).toMatchObject({ bundle: { character: { name: "Maestro Tinker" } }, origin: { source: "characterCraft" }, portraitLink: "https://i.example.com/a.png" });
		expect(screen.queryByTestId("import-no-picture")).toBeNull();
	});

	it("says so when the picture couldn't be had", async () => {
		mockSave.mockResolvedValueOnce([{ id: "new-0", pictureLost: true }]);
		await pickLinked();
		await tap("import-next");
		await tap("import-confirm");
		expect(screen.getByText("Maestro Tinker is ready")).toBeTruthy();
		expect(screen.getByTestId("import-no-picture")).toHaveTextContent("The picture for Maestro Tinker couldn’t be added, so the card has none.");
	});
});

it("warns about features of subclasses the character doesn't have", async () => {
	const tinker = JSON.parse(characterCraftSampleText());
	const type = "Bard Class Feature";
	tinker.class[0].subClasses = { "3": [{ subClassId: "lore", name: "College of Lore" }, { subClassId: "swords", name: "College of Swords" }] };
	tinker.class[0].selectedSubclassId = "lore";
	tinker.featuresAndTraits.push({ name: "Blade Flourish (College of Swords)", type });
	mockCatalog = { ...CATALOG, class: [...CATALOG.class, { id: "srd_bard", name: "Bard", hitDie: 8 }] };
	mockPick.mockResolvedValue({ name: "Tinker.json", text: JSON.stringify(tinker) });
	await renderImport();
	await tap("import-source-characterCraft");
	await tap("import-choose");
	expect(screen.getByTestId("import-left-out-0")).toHaveTextContent("Left out 1 feature from subclasses Maestro Tinker doesn’t have: Blade Flourish (College of Swords).");
});
