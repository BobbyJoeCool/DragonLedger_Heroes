/**
 * App root: opens the database, loads settings, fonts and purchases, then
 * shows the navigation tree under the active theme with its page texture.
 */

import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { initializeDatabase } from "./src/db/schema";
import { seedAllIfEmpty } from "./src/data/importManager";
import { seedCharactersIfEmpty } from "./src/data/seedCharacters";
import { useSettingsStore } from "./src/store/settingsStore";
import { useCharacterStore } from "./src/store/characterStore";
import { useEntitlementStore } from "./src/store/entitlementStore";
import { initialize as initializePurchases } from "./src/purchases/purchaseManager";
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
 * Runs startup (database, settings, purchases, seeding) and font loading, then
 * renders the app. Shows a spinner until both are done and an error screen if
 * startup fails. A font that fails to load does not block the app; text falls
 * back to the system font.
 *
 * Side effects: creates or migrates the SQLite database, seeds content and
 * sample characters when empty (after the content import they depend on,
 * then refreshes Home's list), initializes RevenueCat, registers fonts,
 * and locks phones to portrait.
 *
 * @returns The startup screen or the navigation tree.
 */
function AppContent() {
	const t = useTheme();
	const fonts = useAppFonts();
	const [ready, setReady] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const hydrateSettings = useSettingsStore((s) => s.hydrate);
	const refreshEntitlements = useEntitlementStore((s) => s.refreshEntitlements);

	useEffect(() => {
		void lockPhoneToPortrait();
		(async () => {
			try {
				await initializeDatabase();
				await hydrateSettings();
				initializePurchases();
				await refreshEntitlements();
				// Sample characters refer to imported content (races, classes, backgrounds),
				// so they are seeded after the import; then Home's list is refreshed.
				seedAllIfEmpty()
					.then(() => seedCharactersIfEmpty())
					.then(() => useCharacterStore.getState().loadCharacterList())
					.catch(() => {});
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
