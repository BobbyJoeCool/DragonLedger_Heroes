import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { RootStackParamList } from "./types";
import { CharacterListScreen } from "../screens/CharacterListScreen";
import { SheetTabNavigator } from "./SheetTabNavigator";
import { CreateWizardScreen } from "../screens/wizard/CreateWizardScreen";
import { LevelUpWizardScreen } from "../screens/wizard/LevelUpWizardScreen";
import { ThemeEditorScreen } from "../screens/ThemeEditorScreen";
import { useTheme } from "../theme/ThemeContext";

const Stack = createNativeStackNavigator<RootStackParamList>();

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
				component={SheetTabNavigator}
				options={{ headerShown: false }}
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
		</Stack.Navigator>
	);
}
