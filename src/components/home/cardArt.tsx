/**
 * Drawing pieces of the Home trading card: the marble fill of the frame and
 * art area, the gold corner flourishes, and the class badge.
 */

import React, { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Icon } from "../icons/Icon";

/** Gold used for corners, badge rims and the level orb ring. */
export const CARD_GOLD = "#D4A93A";

/** Navy fill of the class badge. */
export const BADGE_NAVY = "#14213D";

/** Parchment gold of an art area with no portrait. */
export const ART_GOLD = "#C9A55A";

/**
 * A small whole-number hash of a string, so each card's marble veins are its own
 * but stay the same between renders.
 *
 * @param text - Any text (the character id).
 * @returns A non-negative 32-bit number.
 */
export function hashSeed(text: string): number {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/**
 * Makes a seeded random number generator (mulberry32).
 *
 * @param seed - The starting seed.
 * @returns A function giving numbers in [0, 1), the same sequence for the same seed.
 */
function seededRandom(seed: number): () => number {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Builds the vein paths of a marble texture in a 100 × 100 box.
 *
 * @param seed - Seed for the vein shapes.
 * @param count - How many veins.
 * @returns SVG path data, one per vein.
 */
export function marbleVeins(seed: number, count = 7): string[] {
	const rand = seededRandom(seed);
	const veins: string[] = [];
	for (let i = 0; i < count; i++) {
		let x = -5;
		let y = rand() * 100;
		let d = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
		while (x < 105) {
			const nx = x + 12 + rand() * 18;
			const ny = y + (rand() - 0.5) * 22;
			const cx = (x + nx) / 2;
			const cy = y + (rand() - 0.5) * 30;
			d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}`;
			x = nx;
			y = ny;
		}
		veins.push(d);
	}
	return veins;
}

/**
 * Fills its box with a color, with a marble texture on top when asked.
 *
 * @param props.color - The base color.
 * @param props.seed - Seed for the veins (the character id's hash).
 * @param props.marble - Draws the veins and sheen; false gives a plain fill.
 * @returns An absolutely positioned fill (place it first in a relative container).
 */
export const MarbleFill = memo(function MarbleFill({ color, seed, marble }: { color: string; seed: number; marble: boolean }) {
	const veins = useMemo(() => (marble ? marbleVeins(seed) : []), [seed, marble]);
	return (
		<View style={[StyleSheet.absoluteFill, { backgroundColor: color }]} pointerEvents="none">
			{marble ? (
				<Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
					<Defs>
						<LinearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
							<Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.28" />
							<Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.04" />
							<Stop offset="1" stopColor="#000000" stopOpacity="0.22" />
						</LinearGradient>
					</Defs>
					<Rect x="0" y="0" width="100" height="100" fill="url(#sheen)" />
					{veins.map((d, i) => (
						<Path
							key={i}
							d={d}
							fill="none"
							stroke={i % 2 ? "#000000" : "#FFFFFF"}
							strokeOpacity={i % 2 ? 0.12 : 0.3}
							strokeWidth={i % 3 === 0 ? 0.9 : 0.45}
						/>
					))}
				</Svg>
			) : null}
		</View>
	);
});

/**
 * Gold corner flourishes on all four corners of the card frame.
 *
 * @param props.size - Length of each corner's arms in points.
 * @returns Four absolutely positioned corners.
 */
export function CornerFlourishes({ size }: { size: number }) {
	const corners: { key: string; style: object; rotate: string }[] = [
		{ key: "tl", style: { top: 2, left: 2 }, rotate: "0deg" },
		{ key: "tr", style: { top: 2, right: 2 }, rotate: "90deg" },
		{ key: "br", style: { bottom: 2, right: 2 }, rotate: "180deg" },
		{ key: "bl", style: { bottom: 2, left: 2 }, rotate: "270deg" },
	];
	return (
		<>
			{corners.map((c) => (
				<View key={c.key} pointerEvents="none" style={[styles.corner, c.style, { width: size, height: size, transform: [{ rotate: c.rotate }] }]}>
					<Svg width={size} height={size} viewBox="0 0 20 20">
						<Path d="M1 19 V1 H19" fill="none" stroke={CARD_GOLD} strokeWidth={2.4} />
						<Path d="M5 5 L9 3 L7 7 Z" fill={CARD_GOLD} />
					</Svg>
				</View>
			))}
		</>
	);
}

/**
 * The class badge: a navy disc with a gold rim and the class icon.
 *
 * @param props.classKey - Icon key of the class ("ranger"); unknown keys draw the generic icon.
 * @param props.size - Diameter in points.
 * @param props.color - Rim and icon color (gold by default).
 * @returns The badge.
 */
export function ClassBadge({ classKey, size, color = CARD_GOLD }: { classKey: string; size: number; color?: string }) {
	return (
		<View
			style={{
				width: size,
				height: size,
				borderRadius: size / 2,
				backgroundColor: BADGE_NAVY,
				borderWidth: Math.max(1.5, size * 0.05),
				borderColor: color,
				alignItems: "center",
				justifyContent: "center",
			}}
		>
			<Icon category="class" name={classKey} size={size * 0.62} color={color} />
		</View>
	);
}

const styles = StyleSheet.create({
	corner: { position: "absolute" },
});
