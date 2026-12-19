import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { MoreStackParamList } from "./types";
import { MoreMenuScreen } from "../screens/sheet/more/MoreMenuScreen";
import { ResourcesScreen } from "../screens/sheet/more/ResourcesScreen";
import { FeaturesScreen } from "../screens/sheet/more/FeaturesScreen";
import { NotesScreen } from "../screens/sheet/more/NotesScreen";
import { CompanionsScreen } from "../screens/sheet/more/CompanionsScreen";
import { CompanionDetailScreen } from "../screens/sheet/more/CompanionDetailScreen";
import { useTheme } from "../theme/ThemeContext";
import { ComponentGalleryScreen } from "../screens/dev/ComponentGalleryScreen";

const Stack = createNativeStackNavigator<MoreStackParamList>();

/**
 * Stack for the sheet's More tab: resources, features, notes, companions, and
 * (in development builds) the component gallery.
 *
 * @returns The navigator.
 */
export function MoreStackNavigator() {
	const t = useTheme();

	return (
		<Stack.Navigator
			screenOptions={{
				headerStyle: { backgroundColor: t.chrome },
				headerTintColor: t.chromeInk,
				headerTitleStyle: { color: t.chromeInk, fontFamily: t.fontDisplay },
			}}
		>
			<Stack.Screen name="MoreMenu" component={MoreMenuScreen} options={{ title: "More" }} />
			<Stack.Screen name="Resources" component={ResourcesScreen} />
			<Stack.Screen name="Features" component={FeaturesScreen} options={{ title: "Features & Traits" }} />
			<Stack.Screen name="Notes" component={NotesScreen} />
			<Stack.Screen name="Companions" component={CompanionsScreen} />
			<Stack.Screen name="CompanionDetail" component={CompanionDetailScreen} options={{ title: "Companion" }} />
			{__DEV__ ? (
				<Stack.Screen name="ComponentGallery" component={ComponentGalleryScreen} options={{ title: "Component gallery" }} />
			) : null}
		</Stack.Navigator>
	);
}
