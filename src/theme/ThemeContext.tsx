/**
 * Theme context: provides the active theme's tokens to every screen.
 *
 * The active theme name comes from app settings. Built-in names give the
 * Parchment or Grimoire tokens; any other name is looked up among the saved
 * custom themes and resolved onto its base theme.
 */

import React, { createContext, useContext, useMemo } from "react";
import { useColorScheme } from "react-native";
import { type ThemeTokens, getTheme, isBuiltIn, resolveCustomTheme } from "./tokens";
import { useSettingsStore } from "../store/settingsStore";

const ThemeContext = createContext<ThemeTokens>(getTheme("parchment"));

/**
 * Supplies the active theme to its children. Re-renders them when the theme
 * setting or the saved custom themes change. With Match the device on, the
 * device's light/dark mode picks Parchment or Grimoire instead.
 *
 * @param props.children - The app tree that reads the theme with {@link useTheme}.
 * @returns The provider element.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const chosenTheme = useSettingsStore((s) => s.settings?.theme ?? "parchment");
	const matchDevice = useSettingsStore((s) => s.settings?.matchDevice ?? false);
	const scheme = useColorScheme();
	const themeName = activeThemeName(chosenTheme, matchDevice, scheme);
	const customThemes = useSettingsStore((s) => s.customThemes);

	const theme = useMemo(() => {
		if (isBuiltIn(themeName)) return getTheme(themeName);
		const custom = customThemes.find((ct) => ct.id === themeName);
		if (!custom) return getTheme("parchment");
		return resolveCustomTheme(custom.tokens, custom.basedOn, custom.name);
	}, [themeName, customThemes]);

	return (
		<ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
	);
}

/**
 * Picks the theme to show.
 *
 * @param chosen - The theme chosen in Settings.
 * @param matchDevice - Match the device is on.
 * @param scheme - The device's color scheme ("dark", "light", or null when unknown).
 * @returns Grimoire on a dark device and Parchment otherwise when matching the device; else the chosen theme.
 */
export function activeThemeName(chosen: string, matchDevice: boolean, scheme: string | null | undefined): string {
	if (!matchDevice) return chosen;
	return scheme === "dark" ? "grimoire" : "parchment";
}

/**
 * Overrides the theme for one part of the tree, without changing the saved
 * setting. Used by previews and the dev component gallery to show both themes.
 *
 * @param props.theme - Tokens to provide to the children.
 * @param props.children - The subtree that should use these tokens.
 * @returns The provider element.
 */
export function ThemeScope({
	theme,
	children,
}: {
	theme: ThemeTokens;
	children: React.ReactNode;
}) {
	return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * Reads the active theme's tokens.
 *
 * @returns The tokens of the theme chosen in Settings (Parchment outside a provider).
 */
export function useTheme(): ThemeTokens {
	return useContext(ThemeContext);
}
