/**
 * Tests that the root stack asks for a light status bar, which iOS takes from
 * each screen, and leaves it out in Expo Go, where asking shows an error.
 */

import { render } from "@testing-library/react-native";
import React from "react";
import { RootStackNavigator } from "../../navigation/RootStackNavigator";

let mockExpoGo = false;
jest.mock("expo", () => ({ ...jest.requireActual("expo"), isRunningInExpoGo: () => mockExpoGo }));

/**
 * Stands in for the stack's Navigator: keeps the props it gets and draws nothing, so no screen is mounted.
 *
 * @param _props - The navigator's props; the tests read `screenOptions` from the call.
 * @returns Nothing to draw.
 */
const mockNavigator = jest.fn((_props: { screenOptions: { statusBarStyle?: string } }) => null);

/**
 * Replaces the native stack library. Its Navigator passes its props to `mockNavigator`, and its Screen draws
 * nothing. Only the options are recorded: these tests say nothing about real navigation or what a screen shows.
 *
 * @returns The library's stand-in, with the one function the app uses.
 */
jest.mock("@react-navigation/native-stack", () => ({
	createNativeStackNavigator: () => ({ Navigator: (props: { screenOptions: object }) => mockNavigator(props), Screen: () => null }),
}));

// The screens themselves aren't part of this test, and most of them read the database.
jest.mock("../../screens/home/HomeScreen", () => ({ HomeScreen: () => null }));
jest.mock("../../screens/settings/SettingsScreen", () => ({ SettingsScreen: () => null }));
jest.mock("../../screens/sheet/CharacterSheetScreen", () => ({ CharacterSheetScreen: () => null }));
jest.mock("../../screens/sheet/more/ResourcesScreen", () => ({ ResourcesScreen: () => null }));
jest.mock("../../screens/sheet/more/CompanionsScreen", () => ({ CompanionsScreen: () => null }));
jest.mock("../../screens/sheet/more/CompanionDetailScreen", () => ({ CompanionDetailScreen: () => null }));
jest.mock("../../screens/dev/ComponentGalleryScreen", () => ({ ComponentGalleryScreen: () => null }));
jest.mock("../../screens/wizard/CreateWizardScreen", () => ({ CreateWizardScreen: () => null }));
jest.mock("../../screens/wizard/LevelUpWizardScreen", () => ({ LevelUpWizardScreen: () => null }));
jest.mock("../../screens/import/ImportScreen", () => ({ ImportScreen: () => null }));
jest.mock("../../screens/ThemeEditorScreen", () => ({ ThemeEditorScreen: () => null }));

it.each([
	[false, "light"],
	[true, undefined],
])("in Expo Go: %s, asks for a %s status bar", (expoGo, style) => {
	mockExpoGo = expoGo;
	render(<RootStackNavigator />);
	expect(mockNavigator.mock.lastCall?.[0].screenOptions.statusBarStyle).toBe(style);
});
