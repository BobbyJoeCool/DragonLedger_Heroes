import React, { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import type { SheetTabParamList } from "./types";
import type { RootStackParamList } from "./types";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SummaryScreen } from "../screens/sheet/SummaryScreen";
import { CombatScreen } from "../screens/sheet/CombatScreen";
import { InventoryScreen } from "../screens/sheet/InventoryScreen";
import { SpellbookScreen } from "../screens/sheet/SpellbookScreen";
import { AttributesScreen } from "../screens/sheet/AttributesScreen";
import { MoreStackNavigator } from "./MoreStackNavigator";
import { useCharacterStore } from "../store/characterStore";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeContext";
import { Icon } from "../components/icons/Icon";
import { PagePicker } from "../components/navigation/PagePicker";

const Tab = createBottomTabNavigator<SheetTabParamList>();

type Props = NativeStackScreenProps<RootStackParamList, "CharacterSheet">;

export function SheetTabNavigator({ route }: Props) {
	const t = useTheme();
	const { characterId } = route.params;
	const loadCharacter = useCharacterStore((s) => s.loadCharacter);
	const clearActiveCharacter = useCharacterStore((s) => s.clearActiveCharacter);
	const loadRollHistory = useSessionStore((s) => s.loadRollHistory);
	const charName = useCharacterStore((s) => s.activeCharacter?.name ?? "Character");

	useEffect(() => {
		loadCharacter(characterId);
		loadRollHistory(characterId);
		return () => clearActiveCharacter();
	}, [characterId]);

	return (
		<Tab.Navigator
			tabBar={(props) => <PagePicker {...props} />}
			screenOptions={{
				headerStyle: { backgroundColor: t.chrome },
				headerTintColor: t.chromeInk,
				headerTitleStyle: { color: t.chromeInk, fontFamily: t.fontDisplay },
			}}
		>
			<Tab.Screen
				name="Summary"
				component={SummaryScreen}
				options={{
					title: charName,
					tabBarLabel: "Summary",
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="character-list" size={size} color={color} />
					),
				}}
			/>
			<Tab.Screen
				name="Combat"
				component={CombatScreen}
				options={{
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="action" size={size} color={color} />
					),
				}}
			/>
			<Tab.Screen
				name="Inventory"
				component={InventoryScreen}
				options={{
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="inventory" size={size} color={color} />
					),
				}}
			/>
			<Tab.Screen
				name="Spellbook"
				component={SpellbookScreen}
				options={{
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="spells" size={size} color={color} />
					),
				}}
			/>
			<Tab.Screen
				name="Attributes"
				component={AttributesScreen}
				options={{
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="dice-roller" size={size} color={color} />
					),
				}}
			/>
			<Tab.Screen
				name="More"
				component={MoreStackNavigator}
				options={{
					headerShown: false,
					tabBarIcon: ({ color, size }) => (
						<Icon category="menu" name="settings" size={size} color={color} />
					),
				}}
			/>
		</Tab.Navigator>
	);
}
