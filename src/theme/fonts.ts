/**
 * Font loading for the app's three typefaces: Almendra SC (Parchment display),
 * Cinzel (Grimoire display) and EB Garamond (body, both themes).
 *
 * The TTF files ship inside the app bundle from the @expo-google-fonts
 * packages, so nothing is downloaded at runtime. Each weight is required by
 * its own file path, so only the weights listed here are bundled.
 */

import { useFonts } from "expo-font";
import { FONTS } from "./tokens";

/**
 * Every font file the app uses, keyed by the family name screens put in
 * `fontFamily` (the values of {@link FONTS}).
 */
export const FONT_FILES: Record<(typeof FONTS)[keyof typeof FONTS], number> = {
	[FONTS.displayParchment]: require("@expo-google-fonts/almendra-sc/400Regular/AlmendraSC_400Regular.ttf"),
	[FONTS.displayGrimoire]: require("@expo-google-fonts/cinzel/400Regular/Cinzel_400Regular.ttf"),
	[FONTS.displayGrimoireBold]: require("@expo-google-fonts/cinzel/700Bold/Cinzel_700Bold.ttf"),
	[FONTS.body]: require("@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf"),
	[FONTS.bodyMedium]: require("@expo-google-fonts/eb-garamond/500Medium/EBGaramond_500Medium.ttf"),
	[FONTS.bodySemiBold]: require("@expo-google-fonts/eb-garamond/600SemiBold/EBGaramond_600SemiBold.ttf"),
	[FONTS.bodyBold]: require("@expo-google-fonts/eb-garamond/700Bold/EBGaramond_700Bold.ttf"),
	[FONTS.bodyItalic]: require("@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf"),
};

/**
 * Loads every app font. Call once near the root and wait for `loaded` before
 * rendering text, so nothing flashes in the system font.
 *
 * Side effect: registers the fonts with the native font system.
 *
 * @returns `loaded` (true once all fonts are ready) and `error` (set if a font failed to load;
 *   the app can still run on system fonts).
 */
export function useAppFonts(): { loaded: boolean; error: Error | null } {
	const [loaded, error] = useFonts(FONT_FILES);
	return { loaded, error };
}
