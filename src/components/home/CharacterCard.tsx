/**
 * The Home trading card for one character: colored marble frame with a bronze
 * edge and gold corners, class badge on the top edge, name banner with the
 * level orb, art area, type line and text box. A ⋮ button opens the card
 * menu; in reorder mode ← → buttons move the card instead.
 */

import React, { useEffect, useRef } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { Touchable } from "../gestures";
import { FIXED_COLORS, FONTS } from "../../theme/tokens";
import { nameFontSize, type CardText } from "../../engine/home";
import { ART_GOLD, CARD_GOLD, ClassBadge, CornerFlourishes, MarbleFill, hashSeed } from "./cardArt";

/** Height of a card as a multiple of its width. */
export const CARD_ASPECT = 1.52;

/** Bronze edge around the frame. */
const BRONZE = "#8C6A3A";

/** Props of {@link CharacterCard}. */
export interface CharacterCardProps {
	/** Character id (seeds the marble, builds test ids). */
	id: string;
	/** The character's name. */
	name: string;
	/** What the card says. */
	text: CardText;
	/** Icon key of the primary class. */
	classKey: string;
	/** Frame color (#rrggbb). */
	color: string;
	/** Frame has the marble texture. */
	marble: boolean;
	/** Portrait image URI, or null for the class badge art. */
	portraitUri?: string | null;
	/** Card width in points; everything scales from it. */
	width: number;
	/** A draft (unfinished in the builder). */
	isDraft?: boolean;
	/** Opens the character. Not used in reorder mode. */
	onOpen?: () => void;
	/** Opens the ⋮ menu. */
	onMenu?: () => void;
	/** Reorder mode: shows ← → in place of ⋮. */
	reorder?: { onEarlier?: () => void; onLater?: () => void };
	/** Turning this on makes the card glow briefly (a new or imported character). */
	glow?: boolean;
	/** Called when the glow starts. Turning `glow` off after that doesn't cut it short. */
	onGlow?: () => void;
}

/**
 * Renders one character's trading card.
 *
 * @param props - See {@link CharacterCardProps}.
 * @returns The card. Its open target reads "<name>, level <n>, <type line>[, draft][, <tagline>]"; the
 *   ⋮ button is `home-card-menu-<id>`, the move buttons `home-card-earlier-<id>` and `home-card-later-<id>`.
 */
export function CharacterCard({ id, name, text, classKey, color, marble, portraitUri, width, isDraft, onOpen, onMenu, reorder, glow, onGlow }: CharacterCardProps) {
	const k = width / 240;
	const badge = Math.round(52 * k);
	const seed = hashSeed(id);
	const glowAnim = useRef(new Animated.Value(glow ? 1 : 0)).current;

	useEffect(() => {
		if (!glow) return;
		glowAnim.setValue(1);
		Animated.timing(glowAnim, { toValue: 0, duration: 2200, delay: 400, useNativeDriver: true }).start();
		onGlow?.();
	}, [glow, glowAnim, onGlow]);

	const label = `${name}, level ${text.level}, ${text.typeLine}${isDraft ? ", draft" : ""}${text.tagline ? `, ${text.tagline}` : ""}`;
	const fontSize = nameFontSize(name) * Math.min(1.3, Math.max(0.8, k));

	return (
		<View style={{ width, paddingTop: badge / 2 }} testID={`home-card-${id}`}>
			<Animated.View testID="home-card-glow" pointerEvents="none" style={[styles.glow, { top: badge / 2 - 6, opacity: glowAnim, borderColor: CARD_GOLD }]} />
			<Touchable
				onPress={reorder ? undefined : onOpen}
				accessibilityLabel={label}
				style={[styles.frame, { height: width * CARD_ASPECT - badge / 2, padding: 10 * k, paddingTop: badge / 2 + 2 * k, gap: 6 * k }]}
			>
				<MarbleFill color={color} seed={seed} marble={marble} />
				<CornerFlourishes size={18 * k} />
				<View style={[styles.banner, { height: 36 * k, paddingLeft: 10 * k, paddingRight: 4 * k, borderRadius: 18 * k }]}>
					<Text style={[styles.name, { fontSize, lineHeight: fontSize * 1.1 }]} numberOfLines={2}>
						{name}
					</Text>
					<View style={[styles.orb, { width: 28 * k, height: 28 * k, borderRadius: 14 * k }]}>
						<Text style={[styles.orbText, { fontSize: 15 * k }]}>{text.level}</Text>
					</View>
				</View>
				<View style={[styles.art, { borderRadius: 6 * k }]}>
					{portraitUri ? (
						<Image source={{ uri: portraitUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
					) : (
						<>
							<MarbleFill color={ART_GOLD} seed={seed + 7} marble />
							<ClassBadge classKey={classKey} size={92 * k} />
						</>
					)}
					{isDraft ? (
						<View style={[styles.draft, { left: 6 * k, top: 6 * k, paddingHorizontal: 6 * k }]}>
							<Text style={[styles.draftText, { fontSize: 11 * k }]}>DRAFT</Text>
						</View>
					) : null}
				</View>
				<View style={[styles.typeLine, { height: 24 * k, paddingHorizontal: 8 * k }]}>
					<Text style={[styles.typeText, { fontSize: 13 * k }]} numberOfLines={1}>
						{text.typeLine}
					</Text>
				</View>
				<View style={[styles.textBox, { padding: 7 * k, borderRadius: 4 * k }]}>
					{text.lines.map((line, i) => (
						<Text key={i} style={[i === 0 ? styles.lineBold : styles.line, { fontSize: 13 * k }]} numberOfLines={1}>
							{line}
						</Text>
					))}
					{text.tagline ? (
						<Text style={[styles.tagline, { fontSize: 13 * k }]} numberOfLines={1}>
							{text.tagline}
						</Text>
					) : null}
				</View>
			</Touchable>
			<View style={[styles.badge, { left: (width - badge) / 2 }]} pointerEvents="none">
				<ClassBadge classKey={classKey} size={badge} />
			</View>
			{reorder ? (
				<View style={[styles.moves, { top: badge + 52 * k, right: 16 * k, gap: 6 * k }]}>
					<MoveButton label={`Move ${name} earlier`} glyph="←" size={34 * k} onPress={reorder.onEarlier} testID={`home-card-earlier-${id}`} />
					<MoveButton label={`Move ${name} later`} glyph="→" size={34 * k} onPress={reorder.onLater} testID={`home-card-later-${id}`} />
				</View>
			) : onMenu ? (
				<Touchable
					onPress={onMenu}
					accessibilityLabel={`${name} card menu`}
					hitSlop={6}
					style={[styles.menu, { top: badge + 52 * k, right: 18 * k, width: 32 * k, height: 32 * k, borderRadius: 16 * k }]}
					testID={`home-card-menu-${id}`}
				>
					<Text style={[styles.menuText, { fontSize: 18 * k }]}>⋮</Text>
				</Touchable>
			) : null}
		</View>
	);
}

/**
 * A round ← or → button shown on a card in reorder mode.
 *
 * @param props.label - Screen reader label ("Move Drake earlier").
 * @param props.glyph - The arrow.
 * @param props.size - Diameter in points.
 * @param props.onPress - Moves the card; when missing the button is dimmed (the card is at that end).
 * @param props.testID - Test id.
 * @returns The button.
 */
function MoveButton({ label, glyph, size, onPress, testID }: { label: string; glyph: string; size: number; onPress?: () => void; testID: string }) {
	return (
		<Touchable
			onPress={onPress ?? (() => {})}
			disabled={!onPress}
			accessibilityLabel={label}
			style={[styles.move, { width: size, height: size, borderRadius: size / 2, opacity: onPress ? 1 : 0.35 }]}
			testID={testID}
		>
			<Text style={[styles.moveText, { fontSize: size * 0.5 }]}>{glyph}</Text>
		</Touchable>
	);
}

const styles = StyleSheet.create({
	frame: { borderWidth: 2, borderColor: BRONZE, borderRadius: 8, overflow: "hidden" },
	glow: { position: "absolute", left: -6, right: -6, bottom: -6, borderWidth: 3, borderRadius: 12, boxShadow: `0 0 12px ${CARD_GOLD}` },
	banner: { flexDirection: "row", alignItems: "center", backgroundColor: "#0D0D0D", borderWidth: 1, borderColor: "#3A3A3A" },
	name: { flex: 1, color: "#FFFFFF", fontFamily: FONTS.bodySemiBold },
	orb: { backgroundColor: FIXED_COLORS.levelOrb, borderWidth: 1.5, borderColor: CARD_GOLD, alignItems: "center", justifyContent: "center" },
	orbText: { color: FIXED_COLORS.levelOrbInk, fontFamily: FONTS.bodyBold },
	art: { flex: 1, overflow: "hidden", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(0,0,0,0.35)" },
	draft: { position: "absolute", backgroundColor: "#0D0D0D", borderRadius: 4 },
	draftText: { color: CARD_GOLD, fontFamily: FONTS.bodyBold, letterSpacing: 1 },
	typeLine: { backgroundColor: "#0D0D0D", justifyContent: "center", borderWidth: 1, borderColor: "#3A3A3A" },
	typeText: { color: "#FFFFFF", fontFamily: FONTS.bodySemiBold },
	textBox: { backgroundColor: "#F2EBDD", borderWidth: 1, borderColor: "rgba(0,0,0,0.25)" },
	lineBold: { color: "#2A1B0F", fontFamily: FONTS.bodyBold },
	line: { color: "#2A1B0F", fontFamily: FONTS.body },
	tagline: { color: "#6B5A3E", fontFamily: FONTS.bodyItalic },
	badge: { position: "absolute", top: 0 },
	menu: { position: "absolute", backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
	menuText: { color: "#FFFFFF", fontFamily: FONTS.bodyBold },
	moves: { position: "absolute", flexDirection: "row" },
	move: { backgroundColor: "#0D0D0D", borderWidth: 1.5, borderColor: CARD_GOLD, alignItems: "center", justifyContent: "center" },
	moveText: { color: CARD_GOLD, fontFamily: FONTS.bodyBold },
});
