import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { RootStackParamList } from "./types";
import { CharacterListScreen } from "../screens/CharacterListScreen";
import { CharacterSheetScreen } from "../screens/sheet/CharacterSheetScreen";
import { CombatScreen } from "../screens/sheet/CombatScreen";
import { ResourcesScreen } from "../screens/sheet/more/ResourcesScreen";
import { FeaturesScreen } from "../screens/sheet/more/FeaturesScreen";
import { CompanionsScreen } from "../screens/sheet/more/CompanionsScreen";
import { CompanionDetailScreen } from "../screens/sheet/more/CompanionDetailScreen";
import { ComponentGalleryScreen } from "../screens/dev/ComponentGalleryScreen";
import { CreateWizardScreen } from "../screens/wizard/CreateWizardScreen";
import { LevelUpWizardScreen } from "../screens/wizard/LevelUpWizardScreen";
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
			}}
		>
			<Stack.Screen
				name="CharacterList"
				component={CharacterListScreen}
				options={{ title: "DragonLedger Heroes" }}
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
				options={{ title: "New Character", presentation: "modal" }}
			/>
			<Stack.Screen
				name="LevelUpWizard"
				component={LevelUpWizardScreen}
				options={{ title: "Level Up", presentation: "modal" }}
			/>
			<Stack.Screen
				name="ThemeEditor"
				component={ThemeEditorScreen}
				options={{ title: "Edit Theme", presentation: "modal" }}
			/>
			<Stack.Screen name="Combat" component={CombatScreen} />
			<Stack.Screen name="Resources" component={ResourcesScreen} />
			<Stack.Screen name="Features" component={FeaturesScreen} options={{ title: "Features & Traits" }} />
			<Stack.Screen name="Companions" component={CompanionsScreen} />
			<Stack.Screen name="CompanionDetail" component={CompanionDetailScreen} options={{ title: "Companion" }} />
			{__DEV__ ? (
				<Stack.Screen name="ComponentGallery" component={ComponentGalleryScreen} options={{ title: "Component gallery" }} />
			) : null}
		</Stack.Navigator>
	);
}
