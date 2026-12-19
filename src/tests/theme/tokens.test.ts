/**
 * Unit tests for the theme tokens (`src/theme/tokens.ts`): the two built-in
 * themes match docs/UI_DESIGN.md, every color is a valid hex value, and saved
 * custom themes resolve safely onto their base theme, including themes saved
 * with the token names used before the redesign.
 */

import {
	EDITABLE_TOKEN_KEYS,
	FIXED_COLORS,
	FONTS,
	GRIMOIRE,
	PARCHMENT,
	getTheme,
	isBuiltIn,
	resolveCustomTheme,
} from "../../theme/tokens";

const HEX = /^#[0-9A-F]{6}$/i;

describe("built-in themes", () => {
	it("Parchment matches the spec's token table", () => {
		expect(PARCHMENT).toMatchObject({
			background: "#E4D5A7",
			card: "#EDE5D0",
			surface: "#F5F0E3",
			accent: "#7A1E1E",
			ink: "#2A1B0F",
			muted: "#6B5A3E",
			border: "#C9BD9F",
			chrome: "#24170D",
			fontDisplay: FONTS.displayParchment,
			texture: "paper",
		});
	});

	it("Grimoire matches the spec's token table", () => {
		expect(GRIMOIRE).toMatchObject({
			background: "#0A0A0A",
			card: "#161412",
			surface: "#1E1B16",
			accent: "#D3A94E",
			ink: "#EDE6D6",
			muted: "#8A8270",
			border: "#2E2A23",
			chrome: "#000000",
			fontDisplay: FONTS.displayGrimoire,
			texture: "vignette",
		});
	});

	it.each([PARCHMENT, GRIMOIRE])("$name has a valid hex value for every editable color", (theme) => {
		for (const key of EDITABLE_TOKEN_KEYS) {
			expect(theme[key]).toMatch(HEX);
		}
	});

	it("both themes use EB Garamond for body text", () => {
		expect(FONTS.body).toBe("EBGaramond_400Regular");
	});
});

describe("FIXED_COLORS", () => {
	it("has six exhaustion levels and eight card frame colors, all valid hex", () => {
		expect(FIXED_COLORS.exhaustion).toHaveLength(6);
		expect(Object.keys(FIXED_COLORS.cardFrames)).toEqual([
			"crimson", "gold", "emerald", "sapphire", "amethyst", "silver", "oak", "obsidian",
		]);
		const all = [
			FIXED_COLORS.hp, FIXED_COLORS.hitDice, FIXED_COLORS.levelOrb,
			...FIXED_COLORS.exhaustion,
			...Object.values(FIXED_COLORS.coins),
			...Object.values(FIXED_COLORS.cardFrames),
		];
		for (const color of all) expect(color).toMatch(HEX);
	});
});

describe("getTheme and isBuiltIn", () => {
	it("falls back to Parchment for unknown names", () => {
		expect(getTheme("grimoire")).toBe(GRIMOIRE);
		expect(getTheme("parchment")).toBe(PARCHMENT);
		expect(getTheme("nope")).toBe(PARCHMENT);
	});

	it("recognises only the two built-in names", () => {
		expect(isBuiltIn("parchment")).toBe(true);
		expect(isBuiltIn("grimoire")).toBe(true);
		expect(isBuiltIn("custom-123")).toBe(false);
	});
});

describe("resolveCustomTheme", () => {
	it("overlays saved colors on the base theme and keeps its fonts and texture", () => {
		const theme = resolveCustomTheme(
			JSON.stringify({ accent: "#123456", background: "#ABCDEF" }),
			"grimoire",
			"Midnight",
		);
		expect(theme.name).toBe("Midnight");
		expect(theme.accent).toBe("#123456");
		expect(theme.background).toBe("#ABCDEF");
		expect(theme.ink).toBe(GRIMOIRE.ink);
		expect(theme.fontDisplay).toBe(GRIMOIRE.fontDisplay);
		expect(theme.texture).toBe("vignette");
	});

	it("translates token names saved before the redesign", () => {
		const theme = resolveCustomTheme(
			JSON.stringify({ bg: "#111111", bgCard: "#222222", text: "#333333", hpBar: "#555555" }),
			"parchment",
			"Old save",
		);
		expect(theme.background).toBe("#111111");
		expect(theme.card).toBe("#222222");
		expect(theme.ink).toBe("#333333");
		expect(theme).not.toHaveProperty("hpBar");
	});

	it("keeps the base theme's whole chrome palette for an old light tab bar", () => {
		// An unchanged clone of the pre-redesign Parchment theme.
		const theme = resolveCustomTheme(
			JSON.stringify({ tabBarBg: "#E8E0D0", tabBarActive: "#8B4513", tabBarInactive: "#8C7E6A" }),
			"parchment",
			"Old Parchment clone",
		);
		expect(theme.chrome).toBe(PARCHMENT.chrome);
		expect(theme.chromeInk).toBe(PARCHMENT.chromeInk);
		expect(theme.chromeMuted).toBe(PARCHMENT.chromeMuted);
		expect(theme.chromeActive).toBe(PARCHMENT.chromeActive);
	});

	it("prefers a current key over a legacy key for the same slot", () => {
		const theme = resolveCustomTheme(
			JSON.stringify({ bg: "#111111", background: "#999999" }),
			"parchment",
			"Mixed",
		);
		expect(theme.background).toBe("#999999");
	});

	it("ignores invalid colors and attempts to override fonts or texture", () => {
		const theme = resolveCustomTheme(
			JSON.stringify({ accent: "red", ink: "#12345", fontDisplay: "Comic Sans", texture: "vignette" }),
			"parchment",
			"Bad",
		);
		expect(theme.accent).toBe(PARCHMENT.accent);
		expect(theme.ink).toBe(PARCHMENT.ink);
		expect(theme.fontDisplay).toBe(PARCHMENT.fontDisplay);
		expect(theme.texture).toBe("paper");
	});

	it.each(["not json", "null", "[]", "42", ""])("gives the base theme for unreadable JSON %p", (json) => {
		expect(resolveCustomTheme(json, "grimoire", "Broken")).toEqual({ ...GRIMOIRE, name: "Broken" });
	});
});
