/**
 * Component tests for the Settings page (Phase 9.8a): every working setting
 * saves at once, settings not built yet say "coming soon", content source
 * switches, Export all, About, and the section list. The settings table and
 * the export are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { SettingsPage, sectionKey } from "../../screens/settings/SettingsPage";
import { CustomContentHelpScreen, EQUIPMENT_HELP } from "../../screens/settings/CustomContentHelpScreen";
import { useSettingsStore } from "../../store/settingsStore";
import { useCharacterStore } from "../../store/characterStore";
import type { AppSettings, Character } from "../../types/character";
import * as contentDb from "../../db/contentDb";
import { NO_CHARACTER_LIMIT } from "../../purchases/entitlements";

jest.mock("../../db/contentDb", () => ({
	...jest.requireActual("../../db/contentDb"),
	updateAppSettings: jest.fn(async () => {}),
	getContentSources: jest.fn(async () => [{ id: "srd2024", name: "SRD 2024 (Open5e)" }]),
}));

const mockShare = jest.fn((_ids: string[], _title: string) => Promise.resolve());
jest.mock("../../data/characterExport", () => ({
	...jest.requireActual("../../data/characterExport"),
	shareCharacters: (ids: string[], title: string) => mockShare(ids, title),
}));

let mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
	__esModule: true,
	default: () => mockWindow,
}));

/** Settings as the app starts with them. */
const DEFAULTS = {
	id: "s",
	characterCapOverride: null,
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
} as AppSettings;

/**
 * Builds a character for Export all.
 *
 * @param id - Its id.
 * @param isDraft - Whether it is a draft.
 * @returns The character.
 */
function char(id: string, isDraft = false): Character {
	return { id, name: id, isDraft, classes: [], details: {}, sortOrder: 0 } as unknown as Character;
}

const onImport = jest.fn();
const onContentHelp = jest.fn();

/** Renders the page in a popup host. */
function renderPage() {
	render(
		<PopupProvider>
			<SettingsPage onImport={onImport} onContentHelp={onContentHelp} />
		</PopupProvider>,
	);
}

/**
 * The current settings in the store.
 *
 * @returns The settings.
 */
function current(): AppSettings {
	return useSettingsStore.getState().settings!;
}

beforeEach(() => {
	mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
	mockShare.mockClear();
	jest.mocked(contentDb.updateAppSettings).mockClear();
	useSettingsStore.setState({ settings: { ...DEFAULTS, contentSources: { ...DEFAULTS.contentSources } } });
	useCharacterStore.setState({ characters: [char("a"), char("b"), char("draft", true)] } as never);
});

describe("Settings page", () => {
	it("shows every section with its heading", () => {
		renderPage();
		for (const s of ["Appearance", "Rules", "Rolling", "Sheet", "Money", "Carrying", "Content sources", "Backup & data", "About"]) {
			expect(screen.getByTestId(`settings-section-${sectionKey(s)}`)).toBeTruthy();
		}
		expect(sectionKey("Backup & data")).toBe("backup-data");
	});

	it("saves switches at once and writes only the changed field", async () => {
		renderPage();
		const cases: [string, keyof AppSettings, boolean][] = [
			["settings-match-device", "matchDevice", true],
			["settings-auto-advantage", "fastRollAutoAdvantage", false],
			["settings-remember-panes", "rememberPaneLayout", false],
			["settings-haptics", "hapticsOnLongPress", false],
			["settings-platinum", "usePlatinum", false],
			["settings-electrum", "useElectrum", true],
			["settings-coin-weight", "trackCoinWeight", true],
			["settings-over-capacity", "overCapacityRule", false],
		];
		for (const [id, key, value] of cases) {
			await act(async () => fireEvent.press(screen.getByTestId(id)));
			expect(current()[key]).toBe(value);
			expect(contentDb.updateAppSettings).toHaveBeenLastCalledWith({ [key]: value });
		}
	});

	it("opens the custom content help, which shows every rule with its example", () => {
		renderPage();
		fireEvent.press(screen.getByTestId("settings-content-help"));
		expect(onContentHelp).toHaveBeenCalledTimes(1);
		screen.unmount();
		render(<CustomContentHelpScreen />);
		for (const h of EQUIPMENT_HELP) {
			expect(screen.getByText(h.title)).toBeTruthy();
			expect(screen.getByText(h.example)).toBeTruthy();
		}
	});

	it("lifts the character limit in development builds and puts it back", async () => {
		renderPage();
		await act(async () => fireEvent.press(screen.getByTestId("settings-no-character-limit")));
		expect(current().characterCapOverride).toBe(NO_CHARACTER_LIMIT);
		expect(contentDb.updateAppSettings).toHaveBeenLastCalledWith({ characterCapOverride: NO_CHARACTER_LIMIT });
		await act(async () => fireEvent.press(screen.getByTestId("settings-no-character-limit")));
		expect(current().characterCapOverride).toBeNull();
	});

	it("chooses the theme, crit rule, skill order and coin handling", async () => {
		renderPage();
		await act(async () => fireEvent.press(screen.getByTestId("settings-theme-grimoire")));
		expect(current().theme).toBe("grimoire");
		await act(async () => fireEvent.press(screen.getByTestId("settings-crit-double")));
		expect(current().critRule).toBe("double");
		await act(async () => fireEvent.press(screen.getByTestId("settings-skill-order-byAbility")));
		expect(current().skillOrder).toBe("byAbility");
		await act(async () => fireEvent.press(screen.getByTestId("settings-coins-keep")));
		expect(current().coinHandling).toBe("keep");
		expect(screen.getByLabelText("Keep coins, Exactly the coins entered").props.accessibilityState).toMatchObject({ checked: true });
	});

	it("opens Import", () => {
		renderPage();
		fireEvent.press(screen.getByTestId("settings-import"));
		expect(onImport).toHaveBeenCalledTimes(1);
	});

	it("says the 2014 rules, Larger text, Dice animation and Back up now are coming soon, and changes nothing", async () => {
		renderPage();
		fireEvent.press(screen.getByTestId("settings-rules-2014"));
		expect(screen.getByText("2014 rules isn't ready yet. It's planned for a later update.")).toBeTruthy();
		fireEvent.press(screen.getByLabelText("OK"));
		expect(screen.getByTestId("settings-larger-text").props.accessibilityState).toMatchObject({ disabled: true });
		expect(screen.getByTestId("settings-dice-animation").props.accessibilityState).toMatchObject({ disabled: true });
		expect(screen.getByTestId("settings-source-legacy2014").props.accessibilityState).toMatchObject({ disabled: true, checked: false });
		fireEvent.press(screen.getByTestId("settings-backup"));
		expect(screen.getByText("Backups isn't ready yet. It's planned for a later update.")).toBeTruthy();
		expect(contentDb.updateAppSettings).not.toHaveBeenCalled();
		expect(current().rulesVersion).toBe("2024");
	});

	it("keeps the SRD 5.2 switch working before anything downloads (its rules glossary is bundled)", async () => {
		jest.mocked(contentDb.getContentSources).mockResolvedValueOnce([]);
		useSettingsStore.setState({ settings: { ...DEFAULTS, contentSources: { srd: true, open5e: false, homebrew: false, legacy2014: false } } });
		renderPage();
		await waitFor(() => expect(screen.getByTestId("settings-source-srd").props.accessibilityState).toMatchObject({ checked: true, disabled: false }));
		expect(screen.getByTestId("settings-source-open5e").props.accessibilityState).toMatchObject({ disabled: true });
	});

	it("lets the SRD 5.2 switch hide its content, and keeps sources with no entries switched off", async () => {
		useSettingsStore.setState({ settings: { ...DEFAULTS, contentSources: { srd: true, open5e: false, homebrew: true, legacy2014: false } } });
		renderPage();
		await waitFor(() => expect(screen.getByTestId("settings-source-srd").props.accessibilityState).toMatchObject({ checked: true, disabled: false }));
		expect(screen.getByTestId("settings-source-open5e").props.accessibilityState).toMatchObject({ checked: false, disabled: true });
		expect(screen.getByTestId("settings-source-homebrew").props.accessibilityState).toMatchObject({ checked: false, disabled: true });
		expect(screen.getByText("Your own entries · no entries yet")).toBeTruthy();
		expect(screen.getByText(/Downloaded conditions can still be added to a character/)).toBeTruthy();
		expect(screen.getByTestId("settings-source-legacy2014").props.accessibilityState).toMatchObject({ disabled: true });
		await act(async () => fireEvent.press(screen.getByTestId("settings-source-homebrew")));
		expect(contentDb.updateAppSettings).not.toHaveBeenCalled();
		await act(async () => fireEvent.press(screen.getByTestId("settings-source-srd")));
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ contentSources: { srd: false, open5e: false, homebrew: true, legacy2014: false } });
		expect(current().contentSources.srd).toBe(false);
	});

	it("puts a setting back and says so when the save fails", async () => {
		jest.mocked(contentDb.updateAppSettings).mockRejectedValueOnce(new Error("disk"));
		renderPage();
		await act(async () => fireEvent.press(screen.getByTestId("settings-electrum")));
		expect(current().useElectrum).toBe(false);
		expect(screen.getByText("The setting wasn't saved. Try again.")).toBeTruthy();
	});

	it("exports every finished character", () => {
		renderPage();
		fireEvent.press(screen.getByTestId("settings-export-all"));
		expect(mockShare).toHaveBeenCalledWith(["a", "b"], "DragonLedger characters.json");
	});

	it("turns Export all off when there are no finished characters", () => {
		useCharacterStore.setState({ characters: [char("draft", true)] } as never);
		renderPage();
		expect(screen.getByTestId("settings-export-all").props.accessibilityState).toMatchObject({ disabled: true });
	});

	it("shows the version and content license", () => {
		renderPage();
		expect(screen.getByTestId("settings-about").props.children.join("")).toMatch(/^DragonLedger Heroes \d+\.\d+\.\d+ · Rules content from SRD 5\.2 \(CC-BY-4\.0\)$/);
	});

	it("lists sections down the side on a tablet and as chips on a phone", () => {
		renderPage();
		expect(screen.getByTestId("settings-jump-money")).toBeTruthy();
		expect(screen.queryByRole("tablist")).toBeNull();
		screen.unmount();
		mockWindow = { width: 1180, height: 820, scale: 2, fontScale: 1 };
		renderPage();
		fireEvent.press(screen.getByTestId("settings-jump-money"));
		expect(screen.getByRole("tab", { name: "Money" })).toBeTruthy();
	});

	it("shows a loading line before settings are read", () => {
		useSettingsStore.setState({ settings: null });
		renderPage();
		expect(screen.getByText("Loading settings…")).toBeTruthy();
	});
});
