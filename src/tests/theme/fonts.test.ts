/**
 * Unit tests for font registration (`src/theme/fonts.ts`): every font family
 * the tokens refer to has a bundled file.
 */

import { FONT_FILES } from "../../theme/fonts";
import { FONTS, GRIMOIRE, PARCHMENT } from "../../theme/tokens";

describe("FONT_FILES", () => {
	it("bundles a file for every font family in FONTS", () => {
		for (const family of Object.values(FONTS)) {
			expect(FONT_FILES[family]).toBeDefined();
		}
	});

	it("covers the display fonts both themes use", () => {
		for (const theme of [PARCHMENT, GRIMOIRE]) {
			expect(Object.keys(FONT_FILES)).toEqual(
				expect.arrayContaining([theme.fontDisplay, theme.fontDisplayBold]),
			);
		}
	});
});
