/**
 * Page texture overlay drawn over the whole app (docs/UI_DESIGN.md, "Texture").
 *
 * Parchment repeats a pre-rendered paper grain tile (see
 * `scripts/generateTextures.ts`). Grimoire draws a dark vignette with a faint
 * gold glow at the top, using live SVG radial gradients. The overlay never
 * takes touches.
 */

import React from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";
import type { ThemeTexture } from "../../theme/tokens";

const PAPER_GRAIN = require("../../../assets/textures/paper-grain.png");

/**
 * Renders the texture for one theme texture kind. Split from {@link PageTexture}
 * so either texture can be shown regardless of the active theme (e.g. theme previews).
 *
 * @param props.texture - Which texture to draw.
 * @param props.accent - Glow color for the vignette (the theme accent).
 * @returns An absolutely positioned, touch-transparent overlay.
 */
export function TextureLayer({
	texture,
	accent,
}: {
	texture: ThemeTexture;
	accent: string;
}) {
	if (texture === "paper") {
		return (
			<View pointerEvents="none" style={StyleSheet.absoluteFill} testID="texture-paper">
				<Image source={PAPER_GRAIN} resizeMode="repeat" style={styles.fill} />
			</View>
		);
	}
	return (
		<View pointerEvents="none" style={StyleSheet.absoluteFill} testID="texture-vignette">
			<Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
				<Defs>
					<RadialGradient id="vignette" cx="50" cy="50" r="75" gradientUnits="userSpaceOnUse">
						<Stop offset="0.55" stopColor="#000000" stopOpacity="0" />
						<Stop offset="1" stopColor="#000000" stopOpacity="0.65" />
					</RadialGradient>
					<RadialGradient id="glow" cx="50" cy="0" r="60" gradientUnits="userSpaceOnUse">
						<Stop offset="0" stopColor={accent} stopOpacity="0.10" />
						<Stop offset="1" stopColor={accent} stopOpacity="0" />
					</RadialGradient>
				</Defs>
				<Rect x="0" y="0" width="100" height="100" fill="url(#glow)" />
				<Rect x="0" y="0" width="100" height="100" fill="url(#vignette)" />
			</Svg>
		</View>
	);
}

/**
 * Draws the active theme's texture over everything beneath it. Place it last
 * inside the root view so it sits on top of the screens.
 *
 * @returns The overlay for the active theme.
 */
export function PageTexture() {
	const t = useTheme();
	return <TextureLayer texture={t.texture} accent={t.accent} />;
}

const styles = StyleSheet.create({
	fill: { width: "100%", height: "100%" },
});
