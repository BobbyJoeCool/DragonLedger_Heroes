/**
 * Design tokens for Dragon Ledger Heroes.
 *
 * Two built-in themes, Parchment (default) and Grimoire, share one component
 * set; only these tokens change. Values come from the "Themes and design
 * tokens" table in docs/UI_DESIGN.md. Colors that never change with theme
 * (HP bar, hit dice, exhaustion, coins, level orb, Home card frames) live in
 * {@link FIXED_COLORS}, not in the theme.
 *
 * Custom themes are cloned from a built-in theme and may change colors only;
 * fonts and texture always come from the base theme (see {@link resolveCustomTheme}).
 */

import { StyleSheet } from "react-native";

/** Which page texture a theme draws over its background. */
export type ThemeTexture = "paper" | "vignette";

/** The names of the two themes that ship with the app. */
export type BuiltInThemeName = "parchment" | "grimoire";

/** Every value a screen may read from the active theme. */
export interface ThemeTokens {
	/** Theme id: "parchment", "grimoire", or a custom theme's display name. */
	name: string;

	/** Pane and page body. */
	background: string;
	/** Cards, weapon cards, rows. */
	card: string;
	/** Inputs, secondary buttons, and text drawn on the accent color. */
	surface: string;
	/** Tabs, buttons, frames, dividers, active pane (crimson or gold). */
	accent: string;
	/** Body text. */
	ink: string;
	/** Labels and hints. */
	muted: string;
	/** Input and row borders. */
	border: string;

	/** App chrome: header, tab bar and Home bars. */
	chrome: string;
	/** Text and icons on the chrome. */
	chromeInk: string;
	/** Inactive tab labels and hints on the chrome. */
	chromeMuted: string;
	/** Highlight behind the active tab on the chrome. */
	chromeActive: string;

	/** Destructive actions and errors. */
	danger: string;
	/** Confirmations. */
	success: string;
	/** Warnings, such as missing builder choices. */
	warning: string;

	/** Display font (regular) for headings, labels and names. */
	fontDisplay: string;
	/** Display font (bold) for large headings; same as fontDisplay when the face has no bold. */
	fontDisplayBold: string;
	/** Texture drawn over the page. */
	texture: ThemeTexture;
}

/** Color token keys a custom theme may edit. Fonts and texture are not editable. */
export type ColorTokenKey = Exclude<
	keyof ThemeTokens,
	"name" | "fontDisplay" | "fontDisplayBold" | "texture"
>;

/**
 * Font family names as registered with expo-font (see `src/theme/fonts.ts`).
 * EB Garamond is the body font in both themes.
 */
export const FONTS = {
	displayParchment: "AlmendraSC_400Regular",
	displayGrimoire: "Cinzel_400Regular",
	displayGrimoireBold: "Cinzel_700Bold",
	body: "EBGaramond_400Regular",
	bodyMedium: "EBGaramond_500Medium",
	bodySemiBold: "EBGaramond_600SemiBold",
	bodyBold: "EBGaramond_700Bold",
	bodyItalic: "EBGaramond_400Regular_Italic",
} as const;

/** Parchment: warm paper, crimson accent, Almendra SC headings. The default theme. */
export const PARCHMENT: ThemeTokens = {
	name: "parchment",
	background: "#E4D5A7",
	card: "#EDE5D0",
	surface: "#F5F0E3",
	accent: "#7A1E1E",
	ink: "#2A1B0F",
	muted: "#6B5A3E",
	border: "#C9BD9F",
	chrome: "#24170D",
	chromeInk: "#F5F0E3",
	chromeMuted: "#9C8A6E",
	chromeActive: "#3A2818",
	danger: "#A32020",
	success: "#2E6B2F",
	warning: "#B8741A",
	fontDisplay: FONTS.displayParchment,
	fontDisplayBold: FONTS.displayParchment,
	texture: "paper",
};

/** Grimoire: near-black page, gold accent, Cinzel headings. */
export const GRIMOIRE: ThemeTokens = {
	name: "grimoire",
	background: "#0A0A0A",
	card: "#161412",
	surface: "#1E1B16",
	accent: "#D3A94E",
	ink: "#EDE6D6",
	muted: "#8A8270",
	border: "#2E2A23",
	chrome: "#000000",
	chromeInk: "#EDE6D6",
	chromeMuted: "#8A8270",
	chromeActive: "#1E1B16",
	danger: "#E0574A",
	success: "#5FA35F",
	warning: "#E0A93A",
	fontDisplay: FONTS.displayGrimoire,
	fontDisplayBold: FONTS.displayGrimoireBold,
	texture: "vignette",
};

/**
 * Colors that are the same in every theme (docs/UI_DESIGN.md, "Colors that
 * never change with theme").
 */
export const FIXED_COLORS = {
	/** HP capsule fill and its darker edge. */
	hp: "#1E6B2E",
	hpEdge: "#0F3D18",
	/** Hit dice bar fill and its darker edge. */
	hitDice: "#3B6E96",
	hitDiceEdge: "#1F4462",
	/** Exhaustion capsule, one color per level 1..6, green to red. */
	exhaustion: ["#3E8E3E", "#8DA63A", "#C9A93A", "#D9822B", "#C4502A", "#9B1C1C"],
	/** Coin disc colors. */
	coins: {
		pp: "#E5E4E2",
		gp: "#D4A93A",
		ep: "#C9C19A",
		sp: "#C0C4C8",
		cp: "#B87333",
	},
	/** The crimson level orb next to a character's name. */
	levelOrb: "#9B1C1C",
	/** Text on the level orb. */
	levelOrbInk: "#F5F0E3",
	/** Home card frame swatches, in picker order. */
	cardFrames: {
		crimson: "#7A1E1E",
		gold: "#B8902F",
		emerald: "#1F6B4A",
		sapphire: "#1F4E8C",
		amethyst: "#5E3A87",
		silver: "#9AA0A6",
		oak: "#6B4A2B",
		obsidian: "#1B1B1F",
	},
} as const;

/** Color keys shown in the custom theme editor, in display order. */
export const EDITABLE_TOKEN_KEYS: ColorTokenKey[] = [
	"background",
	"card",
	"surface",
	"accent",
	"ink",
	"muted",
	"border",
	"chrome",
	"chromeInk",
	"chromeMuted",
	"chromeActive",
	"danger",
	"success",
	"warning",
];

/**
 * Token keys from before the Phase 9 redesign, mapped to the key that replaced
 * them. Custom themes saved with the old keys are read through this map; old
 * keys with no replacement are dropped and fall back to the base theme.
 *
 * The old tab bar colors (`tabBarBg`, `tabBarActive`, `tabBarInactive`) are
 * deliberately not carried over: the old Parchment tab bar was light, while the
 * new chrome is dark in every theme and the status bar is always light. Mixing
 * an old light tab bar with the new chrome text would make it unreadable, so
 * old themes take the whole chrome palette from their base theme.
 */
const LEGACY_TOKEN_KEYS: Record<string, ColorTokenKey> = {
	bg: "background",
	bgCard: "card",
	bgElevated: "surface",
	text: "ink",
	textMuted: "muted",
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

/**
 * Returns the built-in theme with the given name.
 *
 * @param name - Theme name; anything other than "grimoire" gives Parchment.
 * @returns The matching built-in theme's tokens.
 */
export function getTheme(name: string): ThemeTokens {
	return name === "grimoire" ? GRIMOIRE : PARCHMENT;
}

/**
 * Tells whether a theme name refers to a built-in theme.
 *
 * @param name - Theme name or custom theme id.
 * @returns True for "parchment" or "grimoire".
 */
export function isBuiltIn(name: string): name is BuiltInThemeName {
	return name === "parchment" || name === "grimoire";
}

/**
 * Builds the full tokens for a saved custom theme.
 *
 * Starts from the base built-in theme and overlays only valid `#RRGGBB` color
 * values from the saved JSON. Keys saved before the redesign (`bg`, `text`…)
 * are translated to their new names. Fonts and texture always come from the
 * base theme. Never throws: unreadable JSON gives the base theme unchanged.
 *
 * @param tokensJson - The `tokens` column of a customThemes row.
 * @param basedOn - The built-in theme the custom theme was cloned from.
 * @param name - Display name to put in the result's `name`.
 * @returns Complete theme tokens.
 */
export function resolveCustomTheme(
	tokensJson: string,
	basedOn: string,
	name: string,
): ThemeTokens {
	const base = getTheme(basedOn);
	let saved: unknown;
	try {
		saved = JSON.parse(tokensJson);
	} catch {
		return { ...base, name };
	}
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
		return { ...base, name };
	}

	const editable = new Set<string>(EDITABLE_TOKEN_KEYS);
	const colors: Partial<Record<ColorTokenKey, string>> = {};
	for (const [rawKey, value] of Object.entries(saved as Record<string, unknown>)) {
		const key = editable.has(rawKey)
			? (rawKey as ColorTokenKey)
			: LEGACY_TOKEN_KEYS[rawKey];
		if (!key || typeof value !== "string" || !HEX_RE.test(value)) continue;
		// A current key wins over a legacy key that maps to the same slot.
		if (colors[key] !== undefined && !editable.has(rawKey)) continue;
		colors[key] = value;
	}
	return { ...base, ...colors, name };
}

/**
 * Text styles in the body font (EB Garamond). Headings that should use the
 * theme's display font add `fontFamily: t.fontDisplay` (or `fontDisplayBold`).
 * Weights are picked by font family, not `fontWeight`, because Android does
 * not synthesize weights for custom fonts.
 */
export const typography = StyleSheet.create({
	h1: { fontFamily: FONTS.bodyBold, fontSize: 24, letterSpacing: 0.3 },
	h2: { fontFamily: FONTS.bodySemiBold, fontSize: 20, letterSpacing: 0.2 },
	h3: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	body: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 22 },
	bodySmall: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 18 },
	caption: {
		fontFamily: FONTS.bodyMedium,
		fontSize: 11,
		letterSpacing: 0.5,
		textTransform: "uppercase",
	},
	mono: { fontFamily: FONTS.bodySemiBold, fontSize: 15, fontVariant: ["tabular-nums"] },
	stat: { fontFamily: FONTS.bodyBold, fontSize: 28, fontVariant: ["tabular-nums"] },
});

/** Spacing scale in points. */
export const spacing = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 24,
	xxl: 32,
} as const;

/** Corner radius scale in points. */
export const radii = {
	sm: 6,
	md: 10,
	lg: 14,
	full: 999,
} as const;
