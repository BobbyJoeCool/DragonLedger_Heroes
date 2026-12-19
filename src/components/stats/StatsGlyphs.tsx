/**
 * Small drawings for the Stats pane's rows (docs/UI_DESIGN.md, "Stats pane"):
 * the d20 outline that holds a skill bonus, the proficiency pip (half moon,
 * full moon, star, blank) and the ability badge.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path, Polygon } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import type { ProficiencyChoice } from "../../types/character";

/**
 * A d20 outline (hexagon with inner facets) with a bonus inside.
 *
 * @param props.label - The bonus text ("+8").
 * @param props.size - Width and height in points.
 * @returns The drawing.
 */
export function D20Outline({ label, size = 44 }: { label: string; size?: number }) {
	const t = useTheme();
	return (
		<View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
			<Svg width={size} height={size} viewBox="0 0 44 44" style={StyleSheet.absoluteFill}>
				<Polygon points="22,2 40,12 40,32 22,42 4,32 4,12" fill={t.card} stroke={t.accent} strokeWidth={1.6} />
				<Path d="M22 2 L12 16 L32 16 Z M12 16 L4 32 M32 16 L40 32 M12 16 L22 42 L32 16" fill="none" stroke={t.accent} strokeOpacity={0.25} strokeWidth={0.8} />
			</Svg>
			<Text style={[styles.d20Label, { color: t.ink, fontSize: size * 0.34 }]} numberOfLines={1} adjustsFontSizeToFit>
				{label}
			</Text>
		</View>
	);
}

/** Accessible words for each proficiency level. */
export const PROFICIENCY_WORDS: Record<ProficiencyChoice, string> = {
	none: "not proficient",
	half: "half proficient",
	full: "proficient",
	expertise: "expertise",
};

/**
 * The proficiency pip: blank, half moon, full moon or star.
 *
 * @param props.level - Proficiency level.
 * @param props.size - Width and height in points.
 * @returns The drawing (an empty space for none).
 */
export function ProficiencyPip({ level, size = 18 }: { level: ProficiencyChoice; size?: number }) {
	const t = useTheme();
	return (
		<Svg width={size} height={size} viewBox="0 0 20 20" testID={`pip-${level}`}>
			{level === "half" ? (
				<>
					<Circle cx={10} cy={10} r={8} fill="none" stroke={t.accent} strokeWidth={2} />
					<Path d="M10 2 A8 8 0 0 0 10 18 Z" fill={t.accent} />
				</>
			) : level === "full" ? (
				<Circle cx={10} cy={10} r={8} fill={t.accent} />
			) : level === "expertise" ? (
				<Polygon points="10,1 12.6,7.2 19.3,7.6 14.2,11.9 15.8,18.5 10,14.9 4.2,18.5 5.8,11.9 0.7,7.6 7.4,7.2" fill={t.accent} />
			) : null}
		</Svg>
	);
}

/**
 * The ability badge (STR, DEX…), filled when the ability was changed from the usual one.
 *
 * @param props.ability - Ability key.
 * @param props.filled - Draw filled.
 * @returns The badge.
 */
export function AbilityBadge({ ability, filled }: { ability: string; filled: boolean }) {
	const t = useTheme();
	return (
		<View style={[styles.badge, { borderColor: t.accent, backgroundColor: filled ? t.accent : "transparent" }]}>
			<Text style={[styles.badgeLabel, { color: filled ? t.surface : t.accent }]}>{ability}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	d20Label: { fontFamily: FONTS.bodyBold, textAlign: "center", maxWidth: "80%" },
	badge: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1, minWidth: 42, alignItems: "center" },
	badgeLabel: { fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.5 },
});
