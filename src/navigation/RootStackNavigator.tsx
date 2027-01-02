/** The app's root stack navigator: every full-screen page and its title. */

import React from "react";
import { isRunningInExpoGo } from "expo";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { RootStackParamList } from "./types";
import { HomeScreen } from "../screens/home/HomeScreen";
import { SettingsScreen } from "../screens/settings/SettingsScreen";
import { CustomContentHelpScreen } from "../screens/settings/CustomContentHelpScreen";
import { CustomEntryScreen } from "../screens/custom/CustomEntryScreen";
import { customKindInfo } from "../engine/customEntries";
import { CharacterSheetScreen } from "../screens/sheet/CharacterSheetScreen";
import { ResourcesScreen } from "../screens/sheet/more/ResourcesScreen";
import { CompanionsScreen } from "../screens/sheet/more/CompanionsScreen";
import { CompanionDetailScreen } from "../screens/sheet/more/CompanionDetailScreen";
import { ComponentGalleryScreen } from "../screens/dev/ComponentGalleryScreen";
import { CreateWizardScreen } from "../screens/wizard/CreateWizardScreen";
import { LevelUpWizardScreen } from "../screens/wizard/LevelUpWizardScreen";
import { OpenChoicesScreen } from "../screens/wizard/OpenChoicesScreen";
import { ImportScreen } from "../screens/import/ImportScreen";
import { ThemeEditorScreen } from "../screens/ThemeEditorScreen";
import { useTheme } from "../theme/ThemeContext";

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * The app's root stack: Home (character list), the character sheet, the
 * wizards, the theme editor, and the sheet pages opened from the ☰ menu.
 *
 * @returns The navigator.
 */
export function RootStackNavigator() {
	const t = useTheme();

	return (
		<Stack.Navigator
			screenOptions={{
				headerStyle: { backgroundColor: t.chrome },
				headerTintColor: t.chromeInk,
				headerTitleStyle: { color: t.chromeInk, fontFamily: t.fontDisplay },
				// On iOS each screen sets the clock's color itself; App.tsx's StatusBar doesn't reach it. The chrome is
				// always dark, so it's always light. Expo Go doesn't allow this and would show an error.
				...(isRunningInExpoGo() ? {} : { statusBarStyle: "light" as const }),
			}}
		>
			<Stack.Screen
				name="CharacterList"
				component={HomeScreen}
				// Home draws its own top bar; the title is what back buttons say.
				options={{ headerShown: false, title: "Home" }}
			/>
			<Stack.Screen name="Settings" component={SettingsScreen} />
			<Stack.Screen name="CustomContentHelp" component={CustomContentHelpScreen} options={{ title: "Writing your own content" }} />
			<Stack.Screen
				name="CustomEntry"
				component={CustomEntryScreen}
				options={({ route: { params } }) => ({ title: `${params.editId ? "Edit" : params.copyOfId ? "Copy" : "New"} ${customKindInfo(params.kind).label.toLowerCase()}` })}
			/>
			<Stack.Screen
				name="CharacterSheet"
				component={CharacterSheetScreen}
				// The title is what back buttons on pages opened from the sheet say.
				options={{ headerShown: false, title: "Sheet" }}
			/>
			<Stack.Screen
				name="CreateWizard"
				component={CreateWizardScreen}
				options={{ title: "New character", headerShown: false, presentation: "fullScreenModal" }}
			/>
			<Stack.Screen
				name="LevelUpWizard"
				component={LevelUpWizardScreen}
				options={{ title: "Level up", headerShown: false, presentation: "transparentModal", animation: "fade" }}
			/>
			<Stack.Screen
				name="OpenChoices"
				component={OpenChoicesScreen}
				options={{ title: "Choices", headerShown: false, presentation: "transparentModal", animation: "fade" }}
			/>
			<Stack.Screen
				name="Import"
				component={ImportScreen}
				options={{ title: "Import", headerShown: false, presentation: "transparentModal", animation: "fade" }}
			/>
			<Stack.Screen
				name="ThemeEditor"
				component={ThemeEditorScreen}
				options={{ title: "Edit Theme", presentation: "modal" }}
			/>
			<Stack.Screen name="Resources" component={ResourcesScreen} />
			<Stack.Screen name="Companions" component={CompanionsScreen} />
			<Stack.Screen name="CompanionDetail" component={CompanionDetailScreen} options={{ title: "Companion" }} />
			{__DEV__ ? (
				<Stack.Screen name="ComponentGallery" component={ComponentGalleryScreen} options={{ title: "Component gallery" }} />
			) : null}
		</Stack.Navigator>
	);
}
