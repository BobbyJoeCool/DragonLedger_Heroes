/** Settings as its own stack page, opened from the character sheet's ☰ menu. */

import React from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SettingsPage } from "./SettingsPage";
import type { RootStackProps } from "../../navigation/types";

/**
 * The Settings page under the stack header (back returns to the sheet).
 *
 * @param props.navigation - Stack navigation (opens Import and the custom content help).
 * @returns The screen.
 */
export function SettingsScreen({ navigation }: RootStackProps<"Settings">) {
	const insets = useSafeAreaInsets();
	return (
		<View style={{ flex: 1, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
			<SettingsPage onImport={() => navigation.navigate("Import")} onContentHelp={() => navigation.navigate("CustomContentHelp")} />
		</View>
	);
}
