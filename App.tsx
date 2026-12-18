import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { initializeDatabase } from "./src/db/schema";
import { seedAllIfEmpty } from "./src/data/importManager";
import { seedCharactersIfEmpty } from "./src/data/seedCharacters";
import { useSettingsStore } from "./src/store/settingsStore";
import { useEntitlementStore } from "./src/store/entitlementStore";
import { initialize as initializePurchases } from "./src/purchases/purchaseManager";
import { ThemeProvider, useTheme } from "./src/theme/ThemeContext";
import { RootStackNavigator } from "./src/navigation/RootStackNavigator";

function AppContent() {
	const t = useTheme();
	const [ready, setReady] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const hydrateSettings = useSettingsStore((s) => s.hydrate);
	const refreshEntitlements = useEntitlementStore((s) => s.refreshEntitlements);

	useEffect(() => {
		(async () => {
			try {
				await initializeDatabase();
				await hydrateSettings();
				initializePurchases();
				await refreshEntitlements();
				seedAllIfEmpty().catch(() => {});
				seedCharactersIfEmpty().catch(() => {});
				setReady(true);
			} catch (e: unknown) {
				setError(e instanceof Error ? e.message : String(e));
			}
		})();
	}, []);

	if (error) {
		return (
			<View style={[styles.center, { backgroundColor: t.bg }]}>
				<Text style={{ color: t.danger, fontSize: 16, textAlign: "center", padding: 24 }}>
					Startup error: {error}
				</Text>
			</View>
		);
	}

	if (!ready) {
		return (
			<View style={[styles.center, { backgroundColor: t.bg }]}>
				<ActivityIndicator size="large" color={t.accent} />
			</View>
		);
	}

	return (
		<NavigationContainer>
			<StatusBar style={t.name === "grimoire" ? "light" : "dark"} />
			<RootStackNavigator />
		</NavigationContainer>
	);
}

export default function App() {
	return (
		<ThemeProvider>
			<AppContent />
		</ThemeProvider>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
