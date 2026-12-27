/**
 * App root: opens the database, loads settings and fonts, then shows the
 * navigation tree under the active theme with its page texture. Purchases are
 * checked in the background.
 */

import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { initializeDatabase } from "./src/db/schema";
import {
	CHARACTER_CONTENT_TYPES,
	REMAINING_CONTENT_TYPES,
	SHEET_CONTENT_TYPES,
	seedTypesIfEmpty,
} from "./src/data/importManager";
import { seedCharactersIfEmpty } from "./src/data/seedCharacters";
import { useSettingsStore } from "./src/store/settingsStore";
import { useCharacterStore } from "./src/store/characterStore";
import { usePurchaseCheck } from "./src/purchases/usePurchaseCheck";
import { ThemeProvider, useTheme } from "./src/theme/ThemeContext";
import { RootStackNavigator } from "./src/navigation/RootStackNavigator";
import { useAppFonts } from "./src/theme/fonts";
import { PageTexture } from "./src/components/shared/PageTexture";
import { PopupProvider } from "./src/components/ui/Popup";
import { DragProvider } from "./src/components/gestures/DragProvider";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { lockPhoneToPortrait } from "./src/platform/orientation";

/**
 * Fills a new install in the background: imports the content the sample
 * characters refer to (races, backgrounds, classes), then the content their
 * sheets read (items, conditions), seeds the sample characters and refreshes
 * Home's list, then imports the rest of the content.
 * Failures are logged, never thrown.
 *
 * Side effects: network calls to Open5e, writes to the content and character
 * tables, reloads the character list in the store.
 *
 * @returns Resolves when everything has been tried.
 */
async function seedStartupData(): Promise<void> {
	const ready = await seedTypesIfEmpty(CHARACTER_CONTENT_TYPES);
	await seedTypesIfEmpty(SHEET_CONTENT_TYPES);
	if (ready) {
		try {
			const addedSamples = await seedCharactersIfEmpty();
			// The samples aren't the player's new characters, so Home shouldn't light one up.
			await useCharacterStore.getState().loadCharacterList({ startOver: addedSamples });
		} catch (e) {
			console.warn("Seeding sample characters failed:", e instanceof Error ? e.message : e);
		}
	}
	await seedTypesIfEmpty(REMAINING_CONTENT_TYPES);
}

/**
 * Runs startup (database and settings) and font loading, then renders the
 * app. Shows a spinner until both are done and an error screen if startup
 * fails. Purchases and seeding need the internet, so they run in the background
 * and never block the app. Neither does a font that fails to load; text falls
 * back to the system font.
 *
 * Side effects: creates or migrates the SQLite database, seeds content and
 * sample characters when empty (see seedStartupData), checks purchases (see usePurchaseCheck),
 * registers fonts, and locks phones to portrait.
 *
 * @returns The startup screen or the navigation tree.
 */
function AppContent() {
	const t = useTheme();
	const fonts = useAppFonts();
	const [ready, setReady] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const hydrateSettings = useSettingsStore((s) => s.hydrate);

	usePurchaseCheck(ready);

	useEffect(() => {
		void lockPhoneToPortrait();
		(async () => {
			try {
				await initializeDatabase();
				await hydrateSettings();
				void seedStartupData();
				setReady(true);
			} catch (e: unknown) {
				setError(e instanceof Error ? e.message : String(e));
			}
		})();
	}, []);

	if (error) {
		return (
			<View style={[styles.center, { backgroundColor: t.background }]}>
				<Text style={{ color: t.danger, fontSize: 16, textAlign: "center", padding: 24 }}>
					Startup error: {error}
				</Text>
			</View>
		);
	}

	if (!ready || (!fonts.loaded && !fonts.error)) {
		return (
			<View style={[styles.center, { backgroundColor: t.background }]}>
				<ActivityIndicator size="large" color={t.accent} />
			</View>
		);
	}

	return (
		<GestureHandlerRootView style={styles.root}>
			<SafeAreaProvider>
				<DragProvider>
					<PopupProvider>
						<NavigationContainer>
							{/* App chrome is dark in both themes, so status bar content is always light. */}
							<StatusBar style="light" />
							<RootStackNavigator />
						</NavigationContainer>
					</PopupProvider>
				</DragProvider>
			</SafeAreaProvider>
			<PageTexture />
		</GestureHandlerRootView>
	);
}

/**
 * Entry component: wraps the app in the theme provider.
 *
 * @returns The themed app.
 */
export default function App() {
	return (
		<ThemeProvider>
			<AppContent />
		</ThemeProvider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
