/**
 * The character sheet's header (docs/UI_DESIGN.md, "Character sheet shell"):
 * logo and wordmark on the left (back to Home), the name badge in the middle
 * (primary-class badge, name, level orb), and the ☰ menu button on the right.
 */

import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../icons/Icon";
import { Touchable } from "../gestures/Touchable";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, spacing } from "../../theme/tokens";

const LOGO_WORDMARK = require("../../../assets/brand/logo-wordmark.png");
const EMBLEM = require("../../../assets/brand/emblem.png");

const CLASS_KEYS = [
	"artificer", "barbarian", "bard", "cleric", "druid", "fighter", "monk",
	"paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard",
];

/**
 * Maps a class id from any content source ("paladin", "srd_paladin",
 * "srd-2024_paladin") to its badge icon.
 *
 * @param classId - The class id, or null when the character has no class.
 * @returns A class icon key, or "_none" for the fallback badge.
 */
export function classIconKey(classId: string | null | undefined): string {
	if (!classId) return "_none";
	const lower = classId.toLowerCase();
	return CLASS_KEYS.find((key) => lower === key || lower.endsWith(`_${key}`) || lower.endsWith(`-${key}`)) ?? "_none";
}

export interface SheetHeaderProps {
	/** Character name. */
	name: string;
	/** Total character level. */
	level: number;
	/** The primary class's id, for its badge. */
	primaryClassId: string | null;
	/** Shows the full wordmark (tablet) instead of the emblem alone (phone). */
	showWordmark: boolean;
	/** Back to Home. */
	onHome: () => void;
	/** Opens the ☰ sheet menu. */
	onMenu: () => void;
}

/**
 * Draws the sheet header.
 *
 * @param props - See {@link SheetHeaderProps}.
 * @returns The header bar.
 */
export function SheetHeader({ name, level, primaryClassId, showWordmark, onHome, onMenu }: SheetHeaderProps) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	return (
		<View style={[styles.bar, { backgroundColor: t.chrome, paddingTop: insets.top + spacing.sm }]}>
			<View style={styles.side}>
				<Touchable onPress={onHome} accessibilityLabel="Home" accessibilityHint="Back to your characters" testID="sheet-home">
					<Image
						source={showWordmark ? LOGO_WORDMARK : EMBLEM}
						style={showWordmark ? styles.wordmark : styles.emblem}
						resizeMode="contain"
					/>
				</Touchable>
			</View>

			<View
				accessible
				accessibilityRole="header"
				accessibilityLabel={`${name}, level ${level}`}
				style={[styles.badge, { borderColor: t.chromeMuted, backgroundColor: t.chromeActive }]}
				testID="sheet-name-badge"
			>
				<View style={[styles.classBadge, { borderColor: t.chromeMuted, backgroundColor: t.chrome }]}>
					<Icon category="class" name={classIconKey(primaryClassId)} size={20} color={t.chromeInk} />
				</View>
				<Text numberOfLines={1} style={[styles.name, { color: t.chromeInk, fontFamily: t.fontDisplay }]}>
					{name}
				</Text>
				<View style={[styles.orb, { backgroundColor: FIXED_COLORS.levelOrb, borderColor: t.chromeMuted }]}>
					<Text style={[styles.orbText, { color: FIXED_COLORS.levelOrbInk }]}>{level}</Text>
				</View>
			</View>

			<View style={[styles.side, styles.right]}>
				<Touchable onPress={onMenu} accessibilityLabel="Sheet menu" hitSlop={8} testID="sheet-menu-button">
					<View style={styles.burger}>
						{[0, 1, 2].map((i) => (
							<View key={i} style={[styles.burgerLine, { backgroundColor: t.chromeInk }]} />
						))}
					</View>
				</Touchable>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	bar: {
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: spacing.md,
		paddingBottom: spacing.sm,
	},
	side: { flex: 1, alignItems: "flex-start" },
	right: { alignItems: "flex-end" },
	wordmark: { width: 150, height: 48 },
	emblem: { width: 44, height: 44 },
	badge: {
		flexDirection: "row",
		alignItems: "center",
		gap: spacing.sm,
		borderWidth: 2,
		borderRadius: 999,
		paddingLeft: 4,
		paddingRight: 4,
		paddingVertical: 3,
		maxWidth: "50%",
	},
	classBadge: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	name: { fontSize: 22, flexShrink: 1 },
	orb: { width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
	orbText: { fontSize: 15, fontWeight: "700" },
	burger: { width: 30, height: 24, justifyContent: "space-between", paddingVertical: 2 },
	burgerLine: { height: 3, borderRadius: 2 },
});
