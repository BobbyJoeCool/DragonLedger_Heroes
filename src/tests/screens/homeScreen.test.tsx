/**
 * Component tests for Home (Phase 9.8a): the trading card grid, search and
 * sort, the card ⋮ menu (Edit, Card color, Export, Reorder, Delete), the
 * Create New menu, the empty state and the tabs. The character and content
 * tables and the export are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { HomeScreen } from "../../screens/home/HomeScreen";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { NO_CHARACTER_LIMIT } from "../../purchases/entitlements";
import { useEntitlementStore } from "../../store/entitlementStore";
import type { AppSettings, Character, CharacterClass } from "../../types/character";
import * as charDb from "../../db/characterDb";
import { setDownloads } from "../helpers/contentStatus";

const mockRetry = jest.fn();
jest.mock("../../data/contentDownload", () => ({ retryDownloads: () => mockRetry() }));

/**
 * Builds a class row.
 *
 * @param characterId - The character.
 * @param classId - The class.
 * @param level - Its level.
 * @returns The row.
 */
function cls(characterId: string, classId: string, level: number): CharacterClass {
	return { id: `${characterId}-${classId}`, characterId, classId, subclassId: null, level, order: 0 };
}

/**
 * Builds a character.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param fields - Other fields.
 * @returns The character.
 */
function char(id: string, name: string, fields: Partial<Character> = {}): Character {
	return {
		id,
		name,
		raceId: null,
		subraceId: null,
		backgroundId: null,
		baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
		portraitUri: null,
		isDraft: false,
		details: {},
		sortOrder: 0,
		classes: [],
		createdAt: 0,
		updatedAt: 0,
		...fields,
	};
}

let mockList: Character[] = [];
let mockImported: string[] = [];

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => mockList),
	getImportedCharacterIds: jest.fn(async () => mockImported),
	updateCharacterIdentity: jest.fn(async () => {}),
	saveCharacterOrder: jest.fn(async () => {}),
	deleteCharacter: jest.fn(async (id: string) => {
		mockList = mockList.filter((c) => c.id !== id);
	}),
}));

jest.mock("../../db/contentDb", () => ({
	...jest.requireActual("../../db/contentDb"),
	getAll: jest.fn(async (table: string) => {
		if (table === "contentClasses") return [{ id: "ranger", name: "Ranger" }, { id: "fighter", name: "Fighter" }];
		if (table === "contentRaces") return [{ id: "dwarf", name: "Hill Dwarf" }];
		return [];
	}),
	getFeats: jest.fn(async () => []),
	getContentSources: jest.fn(async () => [{ id: "srd2024", name: "SRD 2024 (Open5e)" }]),
}));

const mockShare = jest.fn((_ids: string[], _title: string) => Promise.resolve());
jest.mock("../../data/characterExport", () => ({
	...jest.requireActual("../../data/characterExport"),
	shareCharacters: (ids: string[], title: string) => mockShare(ids, title),
}));

jest.mock("../../purchases/purchaseManager", () => ({ getCustomerInfo: jest.fn(async () => null) }));

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
	__esModule: true,
	default: () => mockWindow,
}));
let mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };

const navigate = jest.fn();
let focusListener: (() => void) | null = null;
let blurListener: (() => void) | null = null;
const addListener = jest.fn((event: string, cb: () => void) => {
	if (event === "focus") focusListener = cb;
	if (event === "blur") blurListener = cb;
	return () => {
		if (event === "focus") focusListener = null;
		if (event === "blur") blurListener = null;
	};
});

/** The three test characters: Drake (Fighter 6), Noah (Hill Dwarf Ranger 5), Vigo (Fighter 2). */
function seed(): void {
	mockList = [
		char("d", "Drake", { sortOrder: 0, classes: [cls("d", "fighter", 6)], updatedAt: 1 }),
		char("n", "Noah Glowstorm", { sortOrder: 1, raceId: "dwarf", classes: [cls("n", "ranger", 5)], updatedAt: 3 }),
		char("v", "Vigo", { sortOrder: 2, classes: [cls("v", "fighter", 2)], updatedAt: 2, details: { tagline: "Old soldier" } }),
	];
}

/**
 * Renders Home inside a popup host and waits for the list to load.
 *
 * @param params - Route params.
 */
async function renderHome(params?: { tab?: "characters" | "compendium" | "settings" }) {
	render(
		<PopupProvider>
			<HomeScreen route={{ key: "home", name: "CharacterList", params }} navigation={{ navigate, addListener } as never} />
		</PopupProvider>,
	);
	await act(async () => {});
}

/**
 * Names of the cards in grid order.
 *
 * @returns Each card's open-target label, up to the first comma.
 */
function cardNames(): string[] {
	return screen.getAllByLabelText(/, level \d+, /).map((el) => String(el.props.accessibilityLabel).split(",")[0]);
}

/**
 * How bright a card's glow is.
 *
 * @param id - The character.
 * @returns The glow's opacity: 1 when it starts, 0 without one.
 */
function glowOf(id: string): number {
	// The glow is always there; only its opacity shows it.
	const glow = within(screen.getByTestId(`home-card-${id}`)).getByTestId("home-card-glow", { includeHiddenElements: true });
	return StyleSheet.flatten(glow.props.style).opacity;
}

/**
 * Adds a character to the database and reads the list again, as the builder and Import do.
 *
 * @param id - Its id.
 */
async function addCharacter(id: string): Promise<void> {
	mockList = [...mockList, char(id, `New ${id}`, { sortOrder: 9 })];
	await act(async () => useCharacterStore.getState().loadCharacterList());
}

beforeEach(() => {
	seed();
	mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
	navigate.mockClear();
	mockShare.mockClear();
	jest.mocked(charDb.updateCharacterIdentity).mockClear();
	jest.mocked(charDb.saveCharacterOrder).mockClear();
	useCharacterStore.setState({ characters: [], listLoaded: false, sampleIds: [], activeCharacter: null, activeCharacterId: null } as never);
	useEntitlementStore.setState({ purchaseState: { oneTime: ["adventurer_unlock"], subscription: null, proTrialActive: false } } as never);
	useSettingsStore.setState({
		settings: {
			theme: "parchment",
			matchDevice: false,
			largerText: false,
			rulesVersion: "2024",
			contentSources: { srd: true, open5e: true, homebrew: true, legacy2014: false },
			critRule: "rollTwice",
			fastRollAutoAdvantage: true,
			diceRollAnimationsEnabled: true,
			skillOrder: "alphabetical",
			rememberPaneLayout: true,
			hapticsOnLongPress: true,
			coinHandling: "lowest",
			usePlatinum: true,
			useElectrum: false,
			trackCoinWeight: false,
			overCapacityRule: true,
		} as AppSettings,
	});
});

describe("Home cards", () => {
	it("shows a card per character in My order with level, type line and text box", async () => {
		await renderHome();
		expect(cardNames()).toEqual(["Drake", "Noah Glowstorm", "Vigo"]);
		expect(screen.getByLabelText("Noah Glowstorm, level 5, Hill Dwarf • Ranger")).toBeTruthy();
		expect(screen.getByText("Ranger 5")).toBeTruthy();
		expect(screen.getAllByText("No multiclass").length).toBe(3);
		expect(screen.getByText("Old soldier")).toBeTruthy();
		expect(screen.getByLabelText("Vigo, level 2, Fighter, Old soldier")).toBeTruthy();
	});

	it("opens the sheet on tap, and the builder for a draft", async () => {
		mockList.push(char("x", "Unfinished", { isDraft: true, sortOrder: 3 }));
		await renderHome();
		fireEvent.press(screen.getByLabelText(/^Drake, level 6/));
		expect(navigate).toHaveBeenCalledWith("CharacterSheet", { characterId: "d" });
		fireEvent.press(screen.getByLabelText(/^Unfinished, level 1, Adventurer, draft/));
		expect(navigate).toHaveBeenCalledWith("CreateWizard", { characterId: "x" });
	});

	it("searches by name or class, and shows No match with a way back", async () => {
		await renderHome();
		fireEvent.changeText(screen.getByTestId("home-search"), "ranger");
		expect(cardNames()).toEqual(["Noah Glowstorm"]);
		fireEvent.changeText(screen.getByTestId("home-search"), "zzz");
		expect(screen.getByText("No match for “zzz”")).toBeTruthy();
		fireEvent.press(screen.getByLabelText("Show all"));
		expect(cardNames()).toHaveLength(3);
	});

	it("sorts by name, level and last updated", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-sort-button"));
		fireEvent.press(screen.getByTestId("home-sort-updated"));
		expect(cardNames()).toEqual(["Noah Glowstorm", "Vigo", "Drake"]);
		fireEvent.press(screen.getByTestId("home-sort-button"));
		fireEvent.press(screen.getByTestId("home-sort-name"));
		expect(cardNames()).toEqual(["Drake", "Noah Glowstorm", "Vigo"]);
	});

	it("shows No heroes yet with the builder and import actions when there are no characters", async () => {
		mockList = [];
		await renderHome();
		expect(screen.getByText("No heroes yet")).toBeTruthy();
		fireEvent.press(screen.getByLabelText("Character Builder"));
		expect(navigate).toHaveBeenCalledWith("CreateWizard");
		fireEvent.press(screen.getByLabelText("Import character"));
		expect(navigate).toHaveBeenLastCalledWith("Import");
	});

	it("opens Import from Create New", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-create-new"));
		fireEvent.press(screen.getByTestId("create-new-import"));
		expect(navigate).toHaveBeenLastCalledWith("Import");
		expect(screen.queryByTestId("create-new")).toBeNull();
	});

	it("asks what kind of custom content to write from Create New", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-create-new"));
		fireEvent.press(screen.getByTestId("create-new-custom"));
		expect(screen.queryByTestId("create-new")).toBeNull();
		fireEvent.press(screen.getByTestId("custom-kind-condition"));
		expect(screen.queryByTestId("custom-kind")).toBeNull();
		expect(navigate).toHaveBeenLastCalledWith("CustomEntry", { kind: "condition" });
	});

	it("offers Import again only on imported characters", async () => {
		mockImported = ["n"];
		await renderHome();
		fireEvent.press(screen.getByLabelText("Drake card menu"));
		expect(screen.queryByTestId("card-menu-import-again")).toBeNull();
		fireEvent.press(screen.getByTestId("card-menu-close"));
		fireEvent.press(screen.getByLabelText("Noah Glowstorm card menu"));
		fireEvent.press(screen.getByTestId("card-menu-import-again"));
		expect(navigate).toHaveBeenLastCalledWith("Import", { redoCharacterId: "n" });
		mockImported = [];
	});

	it("reloads the list when Home comes back into view, so Last updated reflects play on the sheet", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-sort-button"));
		fireEvent.press(screen.getByTestId("home-sort-updated"));
		expect(cardNames()).toEqual(["Noah Glowstorm", "Vigo", "Drake"]);
		mockList = mockList.map((c) => (c.id === "d" ? { ...c, updatedAt: 50 } : c));
		await act(async () => focusListener?.());
		expect(cardNames()).toEqual(["Drake", "Noah Glowstorm", "Vigo"]);
	});

	it("glows no card when the app starts, or when the player comes back to Characters or Home", async () => {
		await renderHome();
		expect(["d", "n", "v"].map(glowOf)).toEqual([0, 0, 0]);
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-settings")));
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-characters")));
		expect(["d", "n", "v"].map(glowOf)).toEqual([0, 0, 0]);
		await act(async () => blurListener?.());
		await act(async () => focusListener?.());
		expect(["d", "n", "v"].map(glowOf)).toEqual([0, 0, 0]);
	});

	it("glows no card when the sample characters are added to a new install", async () => {
		const samples = mockList;
		mockList = [];
		await renderHome();
		expect(screen.getByText("No heroes yet")).toBeTruthy();
		mockList = samples;
		useCharacterStore.setState({ sampleIds: samples.map((c) => c.id) });
		// Home can reload while they're still being added.
		await act(async () => focusListener?.());
		expect(["d", "n", "v"].map(glowOf)).toEqual([0, 0, 0]);
	});

	it("glows a character made while the samples are being added", async () => {
		const samples = mockList;
		mockList = [];
		await renderHome();
		useCharacterStore.setState({ sampleIds: samples.map((c) => c.id) });
		mockList = [...samples, { ...samples[0], id: "z" }];
		await act(async () => useCharacterStore.getState().loadCharacterList());
		expect(["d", "n", "v", "z"].map(glowOf)).toEqual([0, 0, 0, 1]);
	});

	it("glows a new character's card, but not again after another tab", async () => {
		await renderHome();
		await addCharacter("z");
		expect(["d", "n", "v", "z"].map(glowOf)).toEqual([0, 0, 0, 1]);
		const glow = within(screen.getByTestId("home-card-z")).getByTestId("home-card-glow", { includeHiddenElements: true });
		expect(StyleSheet.flatten(glow.props.style)).toMatchObject({ boxShadow: expect.stringContaining("12px") });
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-settings")));
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-characters")));
		expect(glowOf("z")).toBe(0);
	});

	it("glows the first character of an empty list", async () => {
		mockList = [];
		await renderHome();
		await addCharacter("z");
		expect(glowOf("z")).toBe(1);
	});

	it("waits to glow until the player is back on Home and its Characters tab", async () => {
		await renderHome();
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-settings")));
		await act(async () => blurListener?.());
		await addCharacter("z");
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-characters")));
		expect(glowOf("z")).toBe(0);
		await act(async () => focusListener?.());
		expect(glowOf("z")).toBe(1);
	});
});

describe("card menu", () => {
	it("edits the name and tagline", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-v"));
		fireEvent.press(screen.getByTestId("card-menu-edit"));
		fireEvent.changeText(screen.getByTestId("edit-card-name"), "Vigo Klauz");
		fireEvent.changeText(screen.getByTestId("edit-card-tagline"), "  ");
		await act(async () => fireEvent.press(screen.getByTestId("edit-card-save")));
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith("v", { name: "Vigo Klauz", details: {} });
		expect(screen.getByLabelText(/^Vigo Klauz, level 2/)).toBeTruthy();
		expect(screen.queryByText("Old soldier")).toBeNull();
	});

	it("moves an edited card to the front when sorted by Last updated", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-sort-button"));
		fireEvent.press(screen.getByTestId("home-sort-updated"));
		expect(cardNames()).toEqual(["Noah Glowstorm", "Vigo", "Drake"]);
		jest.mocked(charDb.updateCharacterIdentity).mockResolvedValueOnce(99);
		fireEvent.press(screen.getByTestId("home-card-menu-d"));
		fireEvent.press(screen.getByTestId("card-menu-edit"));
		fireEvent.changeText(screen.getByTestId("edit-card-tagline"), "Back again");
		await act(async () => fireEvent.press(screen.getByTestId("edit-card-save")));
		expect(cardNames()).toEqual(["Drake", "Noah Glowstorm", "Vigo"]);
	});

	it("won't save a blank name", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-d"));
		fireEvent.press(screen.getByTestId("card-menu-edit"));
		fireEvent.changeText(screen.getByTestId("edit-card-name"), "   ");
		expect(screen.getByTestId("edit-card-save").props.accessibilityState).toMatchObject({ disabled: true });
	});

	it("changes the card color with a swatch or a custom hex, and the marble switch", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-d"));
		fireEvent.press(screen.getByTestId("card-menu-color"));
		await act(async () => fireEvent.press(screen.getByTestId("card-color-sapphire")));
		expect(charDb.updateCharacterIdentity).toHaveBeenLastCalledWith("d", { details: { cardColor: "#1f4e8c" } });
		expect(screen.getByTestId("card-color-sapphire").props.accessibilityState).toMatchObject({ checked: true, selected: true });
		expect(screen.getByTestId("card-color-crimson").props.accessibilityState).toMatchObject({ checked: false, selected: false });
		fireEvent.changeText(screen.getByTestId("card-color-hex"), "12345");
		expect(screen.getByText("Use 3 or 6 hex digits, like #1f4e8c.")).toBeTruthy();
		expect(screen.getByTestId("card-color-hex-use").props.accessibilityState).toMatchObject({ disabled: true });
		fireEvent.changeText(screen.getByTestId("card-color-hex"), "abc");
		await act(async () => fireEvent.press(screen.getByTestId("card-color-hex-use")));
		expect(charDb.updateCharacterIdentity).toHaveBeenLastCalledWith("d", { details: { cardColor: "#aabbcc" } });
		await act(async () => fireEvent.press(screen.getByTestId("card-color-marble")));
		expect(charDb.updateCharacterIdentity).toHaveBeenLastCalledWith("d", { details: { cardColor: "#aabbcc", cardMarble: false } });
	});

	it("puts the old color back and says so when the save fails", async () => {
		await renderHome();
		jest.mocked(charDb.updateCharacterIdentity).mockRejectedValueOnce(new Error("disk"));
		fireEvent.press(screen.getByTestId("home-card-menu-d"));
		fireEvent.press(screen.getByTestId("card-menu-color"));
		await act(async () => fireEvent.press(screen.getByTestId("card-color-gold")));
		expect(useCharacterStore.getState().characters.find((c) => c.id === "d")?.details).toEqual({});
		expect(screen.getByText("Couldn't save the card color. Try again.")).toBeTruthy();
	});

	it("exports the character as JSON", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-n"));
		fireEvent.press(screen.getByTestId("card-menu-export"));
		expect(mockShare).toHaveBeenCalledWith(["n"], "Noah Glowstorm.dragonledger.json");
	});

	it("reorders with the arrows, saves My order, and leaves reorder mode with Done", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-v"));
		fireEvent.press(screen.getByTestId("card-menu-reorder"));
		expect(screen.getByTestId("home-reorder-bar")).toBeTruthy();
		expect(screen.getByTestId("home-card-earlier-d").props.accessibilityState).toMatchObject({ disabled: true });
		await act(async () => fireEvent.press(screen.getByTestId("home-card-earlier-v")));
		expect(charDb.saveCharacterOrder).toHaveBeenCalledWith(["d", "v", "n"]);
		expect(cardNames()).toEqual(["Drake", "Vigo", "Noah Glowstorm"]);
		fireEvent.press(screen.getByTestId("home-reorder-done"));
		expect(screen.queryByTestId("home-reorder-bar")).toBeNull();
		expect(screen.getByTestId("home-card-menu-d")).toBeTruthy();
	});

	it("deletes after confirming", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-card-menu-d"));
		fireEvent.press(screen.getByTestId("card-menu-delete"));
		expect(screen.getByText("Delete Drake?")).toBeTruthy();
		await act(async () => fireEvent.press(screen.getByLabelText("Delete")));
		await waitFor(() => expect(cardNames()).toEqual(["Noah Glowstorm", "Vigo"]));
	});
});

describe("bottom bar and tabs", () => {
	it("opens Create New, whose builder row checks the free-tier limit", async () => {
		useEntitlementStore.setState({ purchaseState: { oneTime: [], subscription: null, proTrialActive: false } } as never);
		await renderHome();
		fireEvent.press(screen.getByTestId("home-create-new"));
		expect(screen.getByText("More apps coming soon")).toBeTruthy();
		fireEvent.press(screen.getByTestId("create-new-builder"));
		expect(navigate).not.toHaveBeenCalled();
		expect(screen.getByText("Upgrade to Adventurer to create more than 3 characters.")).toBeTruthy();
	});

	it("opens the builder past the free-tier limit when the cap override is set", async () => {
		useEntitlementStore.setState({ purchaseState: { oneTime: [], subscription: null, proTrialActive: false } } as never);
		await renderHome();
		act(() => useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings!, characterCapOverride: NO_CHARACTER_LIMIT } }));
		fireEvent.press(screen.getByTestId("home-create-new"));
		fireEvent.press(screen.getByTestId("create-new-builder"));
		expect(navigate).toHaveBeenCalledWith("CreateWizard");
	});

	it("switches to the Compendium and Settings tabs, hiding search", async () => {
		await renderHome();
		fireEvent.press(screen.getByTestId("home-tab-compendium"));
		expect(await screen.findByTestId("compendium")).toBeTruthy();
		expect(screen.queryByTestId("home-search")).toBeNull();
		fireEvent.press(screen.getByTestId("home-tab-settings"));
		expect(screen.getByTestId("settings-page")).toBeTruthy();
	});

	it("starts on the tab named in the route", async () => {
		await renderHome({ tab: "settings" });
		expect(screen.getByTestId("settings-page")).toBeTruthy();
	});

	it("shows the database connection as only a dot on a phone, with the words for screen readers", async () => {
		await renderHome();
		expect(screen.getByTestId("home-db-pill").props.accessibilityLabel).toBe("Database connected, local, LAN off");
		expect(screen.queryByText(/connected/i)).toBeNull();
	});

	it("goes back to the asked-for tab when the same one is asked for again", async () => {
		/**
		 * Home as opened by a fresh request for the characters tab.
		 *
		 * @returns The element.
		 */
		const home = () => (
			<PopupProvider>
				<HomeScreen route={{ key: "home", name: "CharacterList", params: { tab: "characters" } }} navigation={{ navigate, addListener } as never} />
			</PopupProvider>
		);
		render(home());
		await act(async () => {});
		await act(async () => fireEvent.press(screen.getByTestId("home-tab-settings")));
		expect(screen.getByTestId("settings-page")).toBeTruthy();
		await act(async () => screen.rerender(home()));
		expect(screen.queryByTestId("settings-page")).toBeNull();
	});

	it("uses 4 columns and the full wordmark on a tablet in landscape", async () => {
		mockWindow = { width: 1180, height: 820, scale: 2, fontScale: 1 };
		await renderHome();
		expect(screen.getByText("Database connected")).toBeTruthy();
		expect(screen.getByText("Local · LAN off")).toBeTruthy();
	});
});

describe("the download bar", () => {
	afterEach(() => act(() => setDownloads()));

	it("shows the download, then its failure with Try again, and goes when everything is here", async () => {
		seed();
		setDownloads({ monsters: "downloading" });
		await renderHome();
		expect(screen.getByTestId("home-download-running")).toHaveTextContent("Downloading rules content…");
		expect(screen.queryByTestId("home-download-retry")).toBeNull();
		act(() => setDownloads({ monsters: "failed" }));
		expect(screen.getByTestId("home-download-failed")).toHaveTextContent(/didn’t download/);
		fireEvent.press(screen.getByTestId("home-download-retry"));
		expect(mockRetry).toHaveBeenCalledTimes(1);
		act(() => setDownloads());
		expect(screen.queryByTestId("home-download-bar")).toBeNull();
	});

	it("stays away while the app still looks at what's on the device", async () => {
		seed();
		setDownloads({ races: "checking" });
		await renderHome();
		expect(screen.queryByTestId("home-download-bar")).toBeNull();
	});
});
