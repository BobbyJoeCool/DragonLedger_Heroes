import React, { createContext, useContext, useMemo } from "react";
import { type ThemeTokens, getTheme, isBuiltIn } from "./tokens";
import { useSettingsStore } from "../store/settingsStore";

const ThemeContext = createContext<ThemeTokens>(getTheme("parchment"));

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const themeName = useSettingsStore((s) => s.settings?.theme ?? "parchment");
	const customThemes = useSettingsStore((s) => s.customThemes);

	const theme = useMemo(() => {
		if (isBuiltIn(themeName)) return getTheme(themeName);
		const custom = customThemes.find((t) => t.id === themeName);
		if (!custom) return getTheme("parchment");
		try {
			return JSON.parse(custom.tokens) as ThemeTokens;
		} catch {
			return getTheme("parchment");
		}
	}, [themeName, customThemes]);

	return (
		<ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
	);
}

export function useTheme(): ThemeTokens {
	return useContext(ThemeContext);
}
