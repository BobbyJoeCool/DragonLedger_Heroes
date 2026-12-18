import { StyleSheet } from "react-native";

export interface ThemeTokens {
	name: string;
	bg: string;
	bgCard: string;
	bgElevated: string;
	text: string;
	textSecondary: string;
	textMuted: string;
	accent: string;
	accentText: string;
	border: string;
	danger: string;
	success: string;
	warning: string;
	hpBar: string;
	hpBarBg: string;
	conditionBuff: string;
	conditionDebuff: string;
	conditionNeutral: string;
	tabBarBg: string;
	tabBarActive: string;
	tabBarInactive: string;
}

export const PARCHMENT: ThemeTokens = {
	name: "parchment",
	bg: "#F5F0E8",
	bgCard: "#FFFDF7",
	bgElevated: "#FFFFFF",
	text: "#2C2416",
	textSecondary: "#5C4F3A",
	textMuted: "#8C7E6A",
	accent: "#8B4513",
	accentText: "#FFFFFF",
	border: "#D4C5A9",
	danger: "#C0392B",
	success: "#27AE60",
	warning: "#F39C12",
	hpBar: "#27AE60",
	hpBarBg: "#D5CFC3",
	conditionBuff: "#D4AF37",
	conditionDebuff: "#C0392B",
	conditionNeutral: "#D4C5A9",
	tabBarBg: "#E8E0D0",
	tabBarActive: "#8B4513",
	tabBarInactive: "#8C7E6A",
};

export const GRIMOIRE: ThemeTokens = {
	name: "grimoire",
	bg: "#1A1A2E",
	bgCard: "#232342",
	bgElevated: "#2C2C4A",
	text: "#E8E4DC",
	textSecondary: "#B0A998",
	textMuted: "#706A5E",
	accent: "#D4AF37",
	accentText: "#1A1A2E",
	border: "#3A3A5C",
	danger: "#E74C3C",
	success: "#2ECC71",
	warning: "#F1C40F",
	hpBar: "#2ECC71",
	hpBarBg: "#3A3A5C",
	conditionBuff: "#D4AF37",
	conditionDebuff: "#E74C3C",
	conditionNeutral: "#3A3A5C",
	tabBarBg: "#16162B",
	tabBarActive: "#D4AF37",
	tabBarInactive: "#706A5E",
};

export type BuiltInThemeName = "parchment" | "grimoire";

export function getTheme(name: string): ThemeTokens {
	return name === "grimoire" ? GRIMOIRE : PARCHMENT;
}

export function isBuiltIn(name: string): name is BuiltInThemeName {
	return name === "parchment" || name === "grimoire";
}

export const EDITABLE_TOKEN_KEYS: (keyof Omit<ThemeTokens, "name">)[] = [
	"bg",
	"bgCard",
	"bgElevated",
	"text",
	"textSecondary",
	"textMuted",
	"accent",
	"accentText",
	"border",
	"danger",
	"success",
	"warning",
	"hpBar",
	"hpBarBg",
	"conditionBuff",
	"conditionDebuff",
	"conditionNeutral",
	"tabBarBg",
	"tabBarActive",
	"tabBarInactive",
];

export const typography = StyleSheet.create({
	h1: { fontSize: 24, fontWeight: "700", letterSpacing: 0.3 },
	h2: { fontSize: 20, fontWeight: "600", letterSpacing: 0.2 },
	h3: { fontSize: 17, fontWeight: "600" },
	body: { fontSize: 15, fontWeight: "400", lineHeight: 22 },
	bodySmall: { fontSize: 13, fontWeight: "400", lineHeight: 18 },
	caption: { fontSize: 11, fontWeight: "500", letterSpacing: 0.5, textTransform: "uppercase" },
	mono: { fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
	stat: { fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"] },
});

export const spacing = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 24,
	xxl: 32,
} as const;

export const radii = {
	sm: 6,
	md: 10,
	lg: 14,
	full: 999,
} as const;
