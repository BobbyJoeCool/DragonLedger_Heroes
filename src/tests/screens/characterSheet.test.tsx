/**
 * Component tests for the character sheet shell (CharacterSheetScreen):
 * header, panes per layout, tab bar (tap, swap, long-press pane picker),
 * dropping a dragged tab, per-character layout memory, the ☰ menu and the
 * dice button. The pane contents are stubbed; they have their own screens.
 */

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { DragProvider, useDrag, type DragController } from "../../components/gestures";
import { PopupProvider } from "../../components/ui/Popup";
import { CharacterSheetScreen } from "../../screens/sheet/CharacterSheetScreen";
import { useCharacterStore } from "../../store/characterStore";
import { useSessionStore } from "../../store/sessionStore";
import { useSettingsStore } from "../../store/settingsStore";
import type { AppSettings, CharacterSettings } from "../../types/character";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";

/** Window size the sheet sees; changed per test. */
let mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
	__esModule: true,
	default: () => mockWindow,
}));

/**
 * Builds a stub pane page that just prints its name.
 *
 * @param label - Text the stub shows.
 * @returns A module factory result for jest.mock.
 */
function mockPage(label: string) {
	const { Text: MockText } = require("react-native");
	return () => <MockText>{label}</MockText>;
}
jest.mock("../../screens/sheet/CharacterPane", () => ({ CharacterPane: mockPage("Character page") }));
jest.mock("../../screens/sheet/StatsPane", () => ({ StatsPane: mockPage("Stats page") }));
jest.mock("../../screens/sheet/SpellsPane", () => ({ SpellsPane: mockPage("Spells page") }));
jest.mock("../../screens/sheet/InventoryPane", () => ({ InventoryPane: mockPage("Inventory page") }));
const mockShareCharacters = jest.fn((_ids: string[], _title: string) => Promise.resolve());
jest.mock("../../data/characterExport", () => ({
	...jest.requireActual("../../data/characterExport"),
	shareCharacters: (ids: string[], title: string) => mockShareCharacters(ids, title),
}));
jest.mock("../../screens/sheet/NotesPane", () => ({ NotesPane: mockPage("Notes page") }));

/** A node in the rendered test tree. */
type TestNode = ReturnType<typeof screen.getByText>;

const navigate = jest.fn();
const popTo = jest.fn();
const saveSettings = jest.fn(async (settings: CharacterSettings) => {
	useCharacterStore.setState({ activeSettings: settings });
});
let drag: DragController;

/** Captures the drag controller so a test can drop a tab without a real gesture. */
function Capture() {
	drag = useDrag();
	return null;
}

/**
 * Puts a character, its settings and the app settings in the stores.
 *
 * @param opts.remember - The "remember pane layout" setting.
 * @param opts.saved - The character's saved pane layouts.
 */
function seedStores({ remember = true, saved }: { remember?: boolean; saved?: Record<string, unknown> } = {}) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake" } as never,
		activeState: {} as never,
		characterLevel: 6,
		activeClasses: [
			{ id: "k2", characterId: "c1", classId: "srd_fighter", subclassId: null, level: 1, order: 1 },
			{ id: "k1", characterId: "c1", classId: "srd_paladin", subclassId: null, level: 5, order: 0 },
		],
		activeSettings: saved ? { paneLayout: saved } : {},
		loadCharacter: jest.fn(async () => {}),
		clearActiveCharacter: jest.fn(),
		saveSettings,
	} as never);
	useSessionStore.setState({ loadRollHistory: jest.fn(async () => {}) } as never);
	useSettingsStore.setState({
		settings: { theme: "parchment", rememberPaneLayout: remember, hapticsOnLongPress: false } as AppSettings,
	});
}

/**
 * Renders the sheet inside the providers the app root gives it.
 */
function renderSheet() {
	render(
		<DragProvider>
			<PopupProvider>
				<Capture />
				<CharacterSheetScreen
					route={{ key: "sheet", name: "CharacterSheet", params: { characterId: "c1" } }}
					navigation={{ navigate, popTo } as never}
				/>
			</PopupProvider>
		</DragProvider>,
	);
}

/**
 * Reads the tab shown in a pane from its title bar.
 *
 * @param index - Pane index.
 * @returns The title bar's tab name.
 */
function paneTitle(index: number): string {
	const bar = screen.getByTestId(`sheet-pane-${index}-title`);
	return within(bar).getAllByText(/.+/)[0].props.children;
}

/**
 * Touches a pane, which makes it active.
 *
 * @param index - Pane index.
 */
function touchPane(index: number): void {
	const name = ["Left", "Middle", "Right"][index];
	fireEvent(screen.getByLabelText(new RegExp(`^${name} pane, `)), "touchStart");
}

beforeEach(() => {
	navigate.mockClear();
	popTo.mockClear();
	saveSettings.mockClear();
});

describe("phone", () => {
	beforeEach(() => {
		mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
		seedStores();
	});

	it("shows the header and a single Character pane", () => {
		renderSheet();
		expect(screen.getByLabelText("Drake, level 6")).toBeTruthy();
		expect(screen.queryByTestId("sheet-pane-1")).toBeNull();
		expect(paneTitle(0)).toBe("Character");
		expect(screen.getByText("Character page")).toBeTruthy();
		expect(screen.queryByText("ACTIVE")).toBeNull();
	});

	it("opens a tapped tab in the only pane", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-tab-spells"));
		expect(paneTitle(0)).toBe("Spells");
		expect(screen.getByText("Spells page")).toBeTruthy();
		expect(screen.queryByText("Character page")).toBeNull();
	});

	it("has no pane picker on a long press", () => {
		renderSheet();
		fireEvent(screen.getByTestId("sheet-tab-spells"), "longPress");
		expect(screen.queryByTestId("pane-picker")).toBeNull();
	});

	it("goes back to the existing Home from the logo instead of pushing another", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-home"));
		expect(popTo).toHaveBeenCalledWith("CharacterList");
		expect(navigate).not.toHaveBeenCalled();
	});
});

describe("tablet landscape", () => {
	beforeEach(() => {
		mockWindow = { width: 1366, height: 1024, scale: 2, fontScale: 1 };
	});

	it("starts with Character, Spells and Stats, the left pane active", () => {
		seedStores();
		renderSheet();
		expect([paneTitle(0), paneTitle(1), paneTitle(2)]).toEqual(["Character", "Spells", "Stats"]);
		expect(screen.getByText("ACTIVE")).toBeTruthy();
		expect(screen.getByText("MIDDLE")).toBeTruthy();
		expect(screen.getByText("RIGHT")).toBeTruthy();
		expect(screen.getByLabelText("Spells, open in Middle pane")).toBeTruthy();
		expect(screen.getByLabelText("Notes")).toBeTruthy();
	});

	it("opens a tab in the pane last touched, and swaps when the tab is open elsewhere", () => {
		seedStores();
		renderSheet();
		touchPane(2);
		expect(screen.getByText("LEFT")).toBeTruthy();
		fireEvent.press(screen.getByTestId("sheet-tab-inventory"));
		expect(paneTitle(2)).toBe("Inventory");

		fireEvent.press(screen.getByTestId("sheet-tab-character"));
		expect([paneTitle(0), paneTitle(1), paneTitle(2)]).toEqual(["Inventory", "Spells", "Character"]);
	});

	it("places a long-pressed tab in the pane picked, showing what it replaces", () => {
		seedStores();
		renderSheet();
		fireEvent(screen.getByTestId("sheet-tab-notes"), "longPress");
		expect(screen.getByText("Open Notes in…")).toBeTruthy();
		expect(screen.getByLabelText("Middle, replaces Spells")).toBeTruthy();
		fireEvent.press(screen.getByTestId("pane-picker-1"));
		expect(screen.queryByTestId("pane-picker")).toBeNull();
		expect(paneTitle(1)).toBe("Notes");
		expect(screen.getByLabelText("Middle pane, Notes, active")).toBeTruthy();
	});

	it("closes the pane picker when the tablet rotates", () => {
		seedStores();
		renderSheet();
		fireEvent(screen.getByTestId("sheet-tab-notes"), "longPress");
		expect(screen.getByTestId("pane-picker")).toBeTruthy();

		mockWindow = { width: 1024, height: 1366, scale: 2, fontScale: 1 };
		act(() => {
			// Any store change re-renders the sheet, which reads the new window size.
			useCharacterStore.setState({ characterLevel: 7 } as never);
		});
		expect(screen.queryByTestId("pane-picker")).toBeNull();
		expect([paneTitle(0), paneTitle(1)]).toEqual(["Character", "Stats"]);
	});

	it("opens a tab dropped on a pane there", async () => {
		seedStores();
		renderSheet();
		const rects: Array<[number, number, number, number]> = [
			[0, 80, 450, 800],
			[460, 80, 450, 800],
			[920, 80, 450, 800],
		];
		rects.forEach((rect, i) => {
			const [node] = screen.UNSAFE_root.findAll(
				(n: TestNode) =>
					n.props.testID === `sheet-pane-${i}` &&
					typeof (n.instance as { measureInWindow?: unknown } | null)?.measureInWindow === "function",
			);
			(node.instance as { measureInWindow: unknown }).measureInWindow = (
				cb: (x: number, y: number, w: number, h: number) => void,
			) => cb(...rect);
		});
		await act(() => drag.beginDrag({ kind: "tab", tab: "inventory" }));
		await act(async () => {
			await drag.endDrag({ x: 1000, y: 300 });
		});
		expect(paneTitle(2)).toBe("Inventory");
	});

	it("saves the layout for this character and layout when remembering", () => {
		seedStores({ saved: { tabletPortrait: ["notes", "stats"] } });
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-tab-notes"));
		expect(saveSettings).toHaveBeenCalledWith({
			paneLayout: { tabletPortrait: ["notes", "stats"], tabletLandscape: ["notes", "spells", "stats"] },
		});
	});

	it("restores a saved layout", () => {
		seedStores({ saved: { tabletLandscape: ["inventory", "notes", "character"] } });
		renderSheet();
		expect([paneTitle(0), paneTitle(1), paneTitle(2)]).toEqual(["Inventory", "Notes", "Character"]);
	});

	it("ignores and does not save layouts when remembering is off", () => {
		seedStores({ remember: false, saved: { tabletLandscape: ["inventory", "notes", "character"] } });
		renderSheet();
		expect([paneTitle(0), paneTitle(1), paneTitle(2)]).toEqual(["Character", "Spells", "Stats"]);
		fireEvent.press(screen.getByTestId("sheet-tab-notes"));
		expect(paneTitle(0)).toBe("Notes");
		expect(saveSettings).not.toHaveBeenCalled();
	});
});

describe("loading", () => {
	it("mounts no pane page until the character has loaded", () => {
		mockWindow = { width: 1366, height: 1024, scale: 2, fontScale: 1 };
		seedStores();
		useCharacterStore.setState({ activeCharacterId: null, activeState: null } as never);
		renderSheet();
		expect(screen.getByTestId("sheet-pane-0-loading")).toBeTruthy();
		expect(screen.getByTestId("sheet-pane-2-loading")).toBeTruthy();
		expect(screen.queryByText("Stats page")).toBeNull();

		act(() => {
			useCharacterStore.setState({ activeCharacterId: "c1", activeState: {} } as never);
		});
		expect(screen.getByText("Stats page")).toBeTruthy();
		expect(screen.queryByTestId("sheet-pane-0-loading")).toBeNull();
	});

	it("does not show another character still in the store", () => {
		mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
		seedStores();
		useCharacterStore.setState({ activeCharacterId: "someone-else" } as never);
		renderSheet();
		expect(screen.queryByText("Character page")).toBeNull();
		expect(screen.getByTestId("sheet-pane-0-loading")).toBeTruthy();
	});
});

describe("tablet portrait", () => {
	it("has two panes, Character and Stats", () => {
		mockWindow = { width: 820, height: 1180, scale: 2, fontScale: 1 };
		seedStores();
		renderSheet();
		expect([paneTitle(0), paneTitle(1)]).toEqual(["Character", "Stats"]);
		expect(screen.queryByTestId("sheet-pane-2")).toBeNull();
	});
});

describe("sheet menu and dice button", () => {
	beforeEach(() => {
		mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
		seedStores();
	});

	it("opens from ☰ with its groups and runs items", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		for (const group of ["Rest", "Play", "Character", "More"]) {
			expect(screen.getByRole("header", { name: group })).toBeTruthy();
		}
		fireEvent.press(screen.getByTestId("menu-level-up"));
		expect(navigate).toHaveBeenCalledWith("LevelUpWizard", { characterId: "c1" });

		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-resources"));
		expect(navigate).toHaveBeenCalledWith("Resources");
		expect(screen.queryByTestId("menu-combat")).toBeNull();
	});

	it("lists choices left for later, also when they're all turned down", () => {
		const slot = { key: "k:asi:4", kind: "asi", classId: useCharacterStore.getState().activeClasses[0].classId, level: 4, count: 1, featureId: null };
		useCharacterStore.setState({ activeSettings: { openChoices: [{ slot, characterLevel: 4 }] } });
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByText("Choices to make (1)"));
		expect(navigate).toHaveBeenCalledWith("OpenChoices", { characterId: "c1" });
		act(() => useCharacterStore.setState({ activeSettings: { openChoices: [{ slot, characterLevel: 4, turnedDown: true }] } }));
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		expect(screen.getByText("Choices turned down")).toBeTruthy();
		act(() => useCharacterStore.setState({ activeSettings: {} }));
		expect(screen.queryByTestId("menu-choices")).toBeNull();
		// With nothing open, one already made can still be taken back there.
		act(() => useCharacterStore.setState({ activeFeatures: [{ id: "r1", name: "Alert", grantedAtLevel: 4, chosenOptions: { slotKey: `${slot.classId}:asi:4` } }] as never }));
		expect(screen.getByText("Choices to make")).toBeTruthy();
	});

	it("marks items not built yet as coming soon and ignores them", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		const edit = screen.getByLabelText("Edit character, coming soon");
		expect(edit.props.accessibilityState).toMatchObject({ disabled: true });
		fireEvent.press(edit);
		expect(navigate).not.toHaveBeenCalled();
	});

	it("opens Settings from the menu", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-settings"));
		expect(navigate).toHaveBeenCalledWith("Settings");
	});

	it("exports the character as JSON from the menu", async () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-export"));
		expect(mockShareCharacters).toHaveBeenCalledWith([expect.any(String)], "Drake.dragonledger.json");
	});

	it("opens the Long rest screen from the menu", async () => {
		useCharacterStore.setState({
			activeState: {
				currentHp: 20,
				tempHp: 0,
				exhaustionLevel: 0,
				hitDiceUsed: {},
				classResources: {},
				spellSlots: {},
				knownSpells: [],
				inventory: [],
				conditions: [],
				deathSaveSuccesses: 0,
				deathSaveFailures: 0,
				maxHpOverride: null,
				numberOverrides: {},
				activeSpells: [],
				money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
				combat: { concentration: null, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
			} as never,
			activeClasses: [],
			resolvedEffects: { resources: [] } as never,
			effectiveScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
			computedMaxHp: 52,
		} as never);
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-long-rest"));
		expect(screen.getByText("Long Rest")).toBeTruthy();
		expect(await screen.findByTestId("rest-line-hp")).toBeTruthy();
	});

	it("opens the Short rest screen from the menu", async () => {
		useCharacterStore.setState({
			activeState: { currentHp: 20, classResources: {}, hitDiceUsed: {}, inventory: [], maxHpOverride: null } as never,
			activeClasses: [],
			resolvedEffects: { resources: [] } as never,
			effectiveScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
		} as never);
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-short-rest"));
		expect(screen.getByText("Short Rest")).toBeTruthy();
		expect(await screen.findByTestId("rest-preview")).toHaveTextContent(/HP 20 \/ 52 now/);
	});

	it("toggles automatic advantage from the menu", async () => {
		const setFastRollAutoAdvantage = jest.fn(async () => {});
		useSettingsStore.setState({ setFastRollAutoAdvantage } as never);
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-auto-advantage"));
		expect(setFastRollAutoAdvantage).toHaveBeenCalledWith(false);
	});

	it("In combat rolls initiative, shows the combat bar, and turns off again", async () => {
		/** The state the sheet saves, kept in the store as the real saveState would. */
		const saveState = jest.fn(async (next: unknown) => {
			useCharacterStore.setState({ activeState: next as never });
		});
		useCharacterStore.setState({
			activeState: { inCombat: false, conditions: [], inventory: [], exhaustionLevel: 0, combat: undefined } as never,
			activeClasses: [],
			resolvedEffects: resolveMechanicalEffects([], 6),
			effectiveScores: { STR: 10, DEX: 14, CON: 10, INT: 10, WIS: 10, CHA: 10 },
			saveState,
			recordRoll: jest.fn(async () => {}),
		} as never);
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		jest.spyOn(Math, "random").mockReturnValueOnce(0.5); // d20 = 11
		await act(async () => {
			fireEvent.press(screen.getByTestId("menu-in-combat"));
		});
		expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ inCombat: true, combat: expect.objectContaining({ round: 1, initiative: 13 }) }));
		expect(screen.getByTestId("combat-bar", { includeHiddenElements: true })).toBeTruthy();
		fireEvent.press(screen.getByTestId("combat-initiative-roll-result-close"));
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("menu-in-combat"));
		});
		expect(saveState).toHaveBeenLastCalledWith(expect.objectContaining({ inCombat: false }));
		expect(screen.queryByTestId("combat-bar", { includeHiddenElements: true })).toBeNull();
		jest.restoreAllMocks();
	});

	it("is hidden from screen readers while closed, and the backdrop closes it", () => {
		renderSheet();
		expect(screen.queryByText("Rest")).toBeNull();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		expect(screen.getByText("Rest")).toBeTruthy();
		// The modal panel hides the backdrop from screen readers (they close with back or escape); touch still reaches it.
		fireEvent.press(screen.getByTestId("sheet-menu-backdrop", { includeHiddenElements: true }));
		expect(screen.queryByText("Rest")).toBeNull();
	});

	it("switches the theme from the menu, and back again while the popup stays open", () => {
		const setTheme = jest.fn(async (theme: string) => {
			const prev = useSettingsStore.getState().settings as AppSettings;
			useSettingsStore.setState({ settings: { ...prev, theme } });
		});
		useSettingsStore.setState({ setTheme } as never);
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-menu-button"));
		fireEvent.press(screen.getByTestId("menu-theme"));
		fireEvent.press(screen.getByTestId("theme-choice-grimoire"));
		expect(setTheme).toHaveBeenLastCalledWith("grimoire");
		expect(screen.getByTestId("theme-choice-grimoire").props.accessibilityState).toMatchObject({ selected: true });
		fireEvent.press(screen.getByTestId("theme-choice-parchment"));
		expect(setTheme).toHaveBeenLastCalledWith("parchment");
		expect(screen.getByTestId("theme-choice-parchment").props.accessibilityState).toMatchObject({ selected: true });
	});

	it("opens the dice roller from the floating button", () => {
		renderSheet();
		fireEvent.press(screen.getByTestId("sheet-dice-button"));
		expect(screen.getByTestId("dice-roller")).toBeTruthy();
		expect(screen.getByTestId("dice-expression")).toHaveTextContent("Tap a die to add it");
	});
});

