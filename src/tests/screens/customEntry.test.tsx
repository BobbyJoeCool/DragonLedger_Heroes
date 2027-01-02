/**
 * Component tests for writing a custom entry (Phase 10.3): blank, as a copy
 * and editing; what Save sends and where it goes; failures; and the question
 * before leaving with changes. The database side and navigation are mocked.
 */

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { CustomEntryScreen } from "../../screens/custom/CustomEntryScreen";
import { useSettingsStore } from "../../store/settingsStore";
import type { RootStackParamList } from "../../navigation/types";
import type { AppSettings } from "../../types/character";

const mockRead = jest.fn();
const mockCreate = jest.fn();
const mockEdit = jest.fn();
jest.mock("../../data/customEntries", () => ({
	readEntry: (...args: unknown[]) => mockRead(...args),
	createEntry: (...args: unknown[]) => mockCreate(...args),
	editEntry: (...args: unknown[]) => mockEdit(...args),
}));

/** What the screen last asked navigation to hold back, and what it does then. */
let mockGuard: { on: boolean; ask: (e: { data: { action: unknown } }) => void };
jest.mock("@react-navigation/native", () => ({
	usePreventRemove: (on: boolean, ask: (e: { data: { action: unknown } }) => void) => {
		mockGuard = { on, ask };
	},
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const navigation = { goBack: jest.fn(), popTo: jest.fn(), dispatch: jest.fn() };
const POISONED = { id: "srd-2024_poisoned", sourceId: "srd2024", name: "Poisoned", featureIds: "[]", description: "Disadvantage.", extraData: null };

/**
 * Opens the page.
 *
 * @param params - Its route params.
 * @returns Resolves once the entry it starts from was read.
 */
async function open(params: RootStackParamList["CustomEntry"]): Promise<void> {
	render(
		<PopupProvider>
			<CustomEntryScreen route={{ key: "custom", name: "CustomEntry", params }} navigation={navigation as never} />
		</PopupProvider>,
	);
	await act(async () => {});
}

/** Taps Save and waits for it. */
const save = () => act(async () => void fireEvent.press(screen.getByTestId("custom-save")));

/**
 * What a field says.
 *
 * @param field - "name" or "description".
 * @returns Its text.
 */
const text = (field: string) => screen.getByTestId(`custom-${field}`).props.value;

/**
 * Switches Homebrew on or off in Settings.
 *
 * @param homebrew - On.
 */
const setHomebrew = (homebrew: boolean) => useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew, legacy2014: false } } as AppSettings });

beforeEach(() => {
	jest.clearAllMocks();
	mockRead.mockReset().mockResolvedValue(POISONED);
	mockCreate.mockReset().mockResolvedValue("homebrew_new");
	mockEdit.mockReset().mockResolvedValue(undefined);
	setHomebrew(true);
});

it("creates a blank entry, and opens it in the Compendium", async () => {
	await open({ kind: "condition" });
	expect(mockRead).not.toHaveBeenCalled();
	expect(screen.getByTestId("custom-save")).toBeDisabled();
	fireEvent.changeText(screen.getByTestId("custom-name"), "   ");
	expect(screen.getByTestId("custom-save")).toBeDisabled();
	fireEvent.changeText(screen.getByTestId("custom-name"), " Hexed ");
	await save();
	// No text is saved as none, and the original is null: it isn't a copy.
	expect(mockCreate).toHaveBeenCalledWith("condition", { name: "Hexed", description: null }, null);
	expect(navigation.popTo).toHaveBeenCalledWith("CharacterList", { tab: "compendium", entry: { category: "conditions", id: "homebrew_new" } });
	expect(mockGuard.on).toBe(false);
});

it("starts a copy from the original, and saves it as a new entry", async () => {
	await open({ kind: "condition", copyOfId: POISONED.id });
	expect(mockRead).toHaveBeenCalledWith("condition", POISONED.id);
	expect([text("name"), text("description")]).toEqual(["Poisoned (copy)", "Disadvantage."]);
	// Nothing was typed, so leaving doesn't ask.
	expect(mockGuard.on).toBe(false);
	await save();
	expect(mockCreate).toHaveBeenCalledWith("condition", { name: "Poisoned (copy)", description: "Disadvantage." }, POISONED);
	expect(mockEdit).not.toHaveBeenCalled();
});

it("edits an entry and goes back to where the player was", async () => {
	await open({ kind: "condition", editId: "homebrew_1" });
	expect(text("name")).toBe("Poisoned");
	fireEvent.changeText(screen.getByTestId("custom-description"), "Worse.");
	await save();
	expect(mockEdit).toHaveBeenCalledWith("condition", "homebrew_1", { name: "Poisoned", description: "Worse." });
	expect(mockCreate).not.toHaveBeenCalled();
	expect(navigation.goBack).toHaveBeenCalledTimes(1);
	expect(navigation.popTo).not.toHaveBeenCalled();
});

it("keeps what was typed when saving fails, and can try again", async () => {
	mockCreate.mockRejectedValueOnce(new Error("locked"));
	await open({ kind: "condition" });
	fireEvent.changeText(screen.getByTestId("custom-name"), "Hexed");
	await save();
	expect(screen.getByTestId("custom-failed")).toBeTruthy();
	expect(text("name")).toBe("Hexed");
	expect(navigation.popTo).not.toHaveBeenCalled();
	expect(mockGuard.on).toBe(true);
	await save();
	expect(navigation.popTo).toHaveBeenCalledTimes(1);
});

it("saves once when Save is tapped twice, and locks the form meanwhile", async () => {
	let done: (id: string) => void = () => {};
	mockCreate.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
	await open({ kind: "condition" });
	fireEvent.changeText(screen.getByTestId("custom-name"), "Hexed");
	expect(screen.getByTestId("custom-name").props.editable).toBe(true);
	fireEvent.press(screen.getByTestId("custom-save"));
	fireEvent.press(screen.getByTestId("custom-save"));
	// What's typed now wouldn't be saved.
	expect(["custom-name", "custom-description"].map((id) => screen.getByTestId(id).props.editable)).toEqual([false, false]);
	// Leaving has to wait for it too.
	act(() => mockGuard.ask({ data: { action: "back" } }));
	expect(screen.queryByTestId("custom-leave")).toBeNull();
	await act(async () => done("homebrew_new"));
	expect(mockCreate).toHaveBeenCalledTimes(1);
});

it("asks before leaving with changes", async () => {
	await open({ kind: "condition" });
	fireEvent.changeText(screen.getByTestId("custom-name"), "Hexed");
	expect(mockGuard.on).toBe(true);
	act(() => mockGuard.ask({ data: { action: "back" } }));
	fireEvent.press(screen.getByRole("button", { name: "Keep editing" }));
	expect(navigation.dispatch).not.toHaveBeenCalled();
	act(() => mockGuard.ask({ data: { action: "back" } }));
	fireEvent.press(screen.getByRole("button", { name: "Leave" }));
	expect(navigation.dispatch).toHaveBeenCalledWith("back");
});

it("says so when the entry can't be read", async () => {
	mockRead.mockRejectedValueOnce(new Error("locked"));
	await open({ kind: "condition", editId: "homebrew_1" });
	expect(screen.getByTestId("custom-missing")).toBeTruthy();
	expect(screen.queryByTestId("custom-save")).toBeNull();
});

it("says the Compendium won't list it while Homebrew is off", async () => {
	setHomebrew(false);
	await open({ kind: "condition" });
	expect(screen.getByTestId("custom-homebrew-off")).toBeTruthy();
	act(() => setHomebrew(true));
	expect(screen.queryByTestId("custom-homebrew-off")).toBeNull();
});
