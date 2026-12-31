/**
 * Component tests for the choices window and the Character pane's card: the
 * list, making a choice, turning one down and bringing it back, and a failed
 * save or load. Content and the writes are mocked.
 */

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { OpenChoicesCard } from "../../components/character/OpenChoicesCard";
import { OpenChoicesScreen } from "../../screens/wizard/OpenChoicesScreen";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { useCharacterStore } from "../../store/characterStore";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

const mockLoad = jest.fn(async (_owned: string[]) => CHOICE_CONTENT);
const mockMake = jest.fn(async (..._args: unknown[]) => true);
const mockTurnDown = jest.fn(async (..._args: unknown[]) => {});
const mockTakeBack = jest.fn(async (..._args: unknown[]) => true);
const mockNavigate = jest.fn();
jest.mock("@react-navigation/native", () => ({ ...jest.requireActual("@react-navigation/native"), useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock("../../data/builder", () => ({ ...jest.requireActual("../../data/builder"), loadBuilderContent: (owned: string[]) => mockLoad(owned) }));
jest.mock("../../data/openChoices", () => ({
	...jest.requireActual("../../data/openChoices"),
	makeOpenChoice: (...args: unknown[]) => mockMake(...args),
	turnDownChoice: (...args: unknown[]) => mockTurnDown(...args),
	takeBackChoice: (...args: unknown[]) => mockTakeBack(...args),
}));

const STYLE = { slot: { key: "fig:fightingStyle:1", kind: "fightingStyle", classId: "fig", level: 1, count: 1, featureId: "fig_style" }, characterLevel: 1 };
const ASI = { slot: { key: "fig:asi:4", kind: "asi", classId: "fig", level: 4, count: 1, featureId: "fig_asi" }, characterLevel: 4 };
const navigation = { goBack: jest.fn(), navigate: jest.fn() };

/**
 * Puts a Fighter 4 with these open choices in the store.
 *
 * @param openChoices - The saved list.
 */
function seed(openChoices: unknown[]) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake", backgroundId: null, baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 14 } } as never,
		activeClasses: [{ id: "k1", characterId: "c1", classId: "fig", subclassId: null, level: 4, order: 0 }],
		activeState: { currentHp: 28, spellSlots: {}, numberOverrides: {}, knownSpells: [], skillEntries: [], inventory: [] } as never,
		activeFeatures: [],
		activeHpRolls: [],
		effectiveScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 14 },
		resolvedEffects: resolveMechanicalEffects([], 4),
		activeSettings: { openChoices },
	});
}

/** Renders the window. */
function renderWindow() {
	render(<OpenChoicesScreen navigation={navigation as never} route={{ key: "o", name: "OpenChoices", params: { characterId: "c1" } } as never} />);
}

beforeEach(() => {
	jest.clearAllMocks();
	seed([STYLE, ASI]);
});

it("counts the open choices on the card, opens the window, and hides with nothing open", () => {
	render(<OpenChoicesCard />);
	expect(screen.getByText("2 choices to make")).toBeTruthy();
	fireEvent.press(screen.getByTestId("open-choices-open"));
	expect(mockNavigate).toHaveBeenCalledWith("OpenChoices", { characterId: "c1" });
	act(() => seed([STYLE]));
	expect(screen.getByText("1 choice to make")).toBeTruthy();
	act(() => seed([{ ...STYLE, turnedDown: true }]));
	expect(screen.queryByTestId("open-choices-card")).toBeNull();
});

it("makes a choice from the list and goes back to it", async () => {
	renderWindow();
	fireEvent.press(await screen.findByTestId("open-choice-fig-asi-4"));
	expect(screen.getByText("FIGHTER 4")).toBeTruthy();
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	// One of the two points: nothing to save yet.
	expect(screen.getByTestId("open-choices-save")).toBeDisabled();
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("open-choices-save"));
	});
	expect(mockMake).toHaveBeenCalledWith("c1", "fig:asi:4", { scores: { STR: 2 } }, CHOICE_CONTENT, {});
	expect(screen.getByTestId("open-choices-title")).toHaveTextContent("Choices to make");
	fireEvent.press(screen.getByTestId("open-choices-done"));
	expect(navigation.goBack).toHaveBeenCalled();
});

it("forgets a pick when going back without saving", async () => {
	renderWindow();
	fireEvent.press(await screen.findByTestId("open-choice-fig-asi-4"));
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	fireEvent.press(screen.getByTestId("open-choices-back"));
	fireEvent.press(screen.getByTestId("open-choice-fig-asi-4"));
	expect(screen.getByTestId("open-choices-save")).toBeDisabled();
	expect(mockMake).not.toHaveBeenCalled();
});

it("turns a choice down and brings one back", async () => {
	renderWindow();
	fireEvent.press(await screen.findByTestId("open-choice-fig-fightingStyle-1"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("open-choice-turn-down"));
	});
	expect(mockTurnDown).toHaveBeenCalledWith("c1", "fig:fightingStyle:1", true);
	act(() => seed([{ ...STYLE, turnedDown: true }]));
	expect(screen.getByText("Turned down")).toBeTruthy();
	expect(screen.getByTestId("open-choices-none")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("bring-back-fig-fightingStyle-1"));
	});
	expect(mockTurnDown).toHaveBeenCalledWith("c1", "fig:fightingStyle:1", false);
});

it("lists what was chosen, and takes one back after asking", async () => {
	seed([]);
	const row = { id: "r1", name: "Ability Score Improvement", grantedAtLevel: 4, chosenOptions: { slotKey: "fig:asi:4", via: "fig_asi", summary: "+2 Strength" } };
	useCharacterStore.setState({ activeFeatures: [row] as never });
	renderWindow();
	expect(await screen.findByText("Chosen")).toBeTruthy();
	expect(screen.getByText("Ability Score Improvement · Fighter 4")).toBeTruthy();
	fireEvent.press(screen.getByTestId("take-back-fig-asi-4"));
	fireEvent.press(within(screen.getByTestId("take-back-confirm")).getByText("Cancel"));
	expect(mockTakeBack).not.toHaveBeenCalled();
	fireEvent.press(screen.getByTestId("take-back-fig-asi-4"));
	await act(async () => fireEvent.press(within(screen.getByTestId("take-back-confirm")).getByText("Take back")));
	expect(mockTakeBack).toHaveBeenCalledWith("c1", "r1", CHOICE_CONTENT);
	// A failed save says so, and the pick stays.
	mockTakeBack.mockRejectedValueOnce(new Error("locked"));
	fireEvent.press(screen.getByTestId("take-back-fig-asi-4"));
	await act(async () => fireEvent.press(within(screen.getByTestId("take-back-confirm")).getByText("Take back")));
	expect(screen.getByTestId("open-choices-error")).toBeTruthy();
});

it("says when saving fails and keeps the pick", async () => {
	mockMake.mockRejectedValueOnce(new Error("disk full"));
	renderWindow();
	fireEvent.press(await screen.findByTestId("open-choice-fig-asi-4"));
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	fireEvent.press(screen.getByTestId("choice-fig-asi-4-STR"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("open-choices-save"));
	});
	expect(screen.getByTestId("open-choices-error")).toBeTruthy();
	fireEvent.press(screen.getByText("OK"));
	expect(screen.getByTestId("open-choices-save")).toBeEnabled();
});

it("offers to try again when the content can't load", async () => {
	mockLoad.mockRejectedValueOnce(new Error("busy"));
	renderWindow();
	fireEvent.press(await screen.findByTestId("open-choices-load-retry"));
	expect(await screen.findByTestId("open-choice-fig-asi-4")).toBeTruthy();
});
