/**
 * One spell row on the Spells pane (docs/UI_DESIGN.md, "Spell row"): state
 * icon · name with school and components · C / R tags · source or subclass
 * badge · use pips for free casts. Also the state icon and the legend.
 *
 * State icon — tap: prepare / unprepare; long press: always prepared, or back.
 * Name — tap: spell detail.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Polygon } from "react-native-svg";
import { Touchable } from "../gestures";
import { Pips } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { signed } from "../../engine/rolls";
import { componentsOf, schoolName, type SpellRow, type SpellState } from "../../engine/spellbook";

/** Screen-reader words for each state. */
const STATE_WORDS: Record<SpellState, string> = {
	unprepared: "not prepared",
	prepared: "prepared",
	always: "always prepared",
};

/**
 * The state icon: empty circle, ringed dot, or star.
 *
 * @param props.state - The state.
 * @param props.size - Width and height in points.
 * @returns The drawing.
 */
export function SpellStateIcon({ state, size = 26 }: { state: SpellState; size?: number }) {
	const t = useTheme();
	return (
		<Svg width={size} height={size} viewBox="0 0 26 26" testID={`spell-state-icon-${state}`}>
			{state === "always" ? (
				<Polygon points="13,1 16.2,9.2 25,9.6 18.1,15.1 20.4,23.8 13,19 5.6,23.8 7.9,15.1 1,9.6 9.8,9.2" fill={t.accent} />
			) : (
				<>
					<Circle cx={13} cy={13} r={10.5} fill={t.surface} stroke={t.accent} strokeWidth={2} />
					{state === "prepared" ? <Circle cx={13} cy={13} r={6} fill={t.accent} /> : null}
				</>
			)}
		</Svg>
	);
}

/**
 * A small outlined or filled tag ("C", "R", "Oath", "Paladin").
 *
 * @param props.label - Text.
 * @param props.filled - Filled with the accent.
 * @param props.round - Drawn as a small circle (C and R).
 * @returns The tag.
 */
export function SpellTag({ label, filled = false, round = false }: { label: string; filled?: boolean; round?: boolean }) {
	const t = useTheme();
	return (
		<View
			style={[
				round ? styles.round : styles.tag,
				{ borderColor: filled ? t.ink : t.muted, backgroundColor: filled ? t.ink : "transparent" },
			]}
		>
			<Text style={[styles.tagText, { color: filled ? t.surface : t.muted }]}>{label}</Text>
		</View>
	);
}

/**
 * Draws one spell row.
 *
 * @param props.row - The row.
 * @param props.badge - Source or subclass badge text, or null.
 * @param props.onToggle - Tap the state icon.
 * @param props.onLongToggle - Long press the state icon.
 * @param props.onDetail - Tap the name.
 * @param props.onFreeCasts - Called when a free-cast pip is tapped, with which of the spell's free casts and its uses left; omit for none.
 * @returns The row.
 */
export function SpellRowView({
	row,
	badge,
	onToggle,
	onLongToggle,
	onDetail,
	onFreeCasts,
}: {
	row: SpellRow;
	badge: string | null;
	onToggle: () => void;
	onLongToggle: () => void;
	onDetail: () => void;
	onFreeCasts?: (index: number, left: number) => void;
}) {
	const t = useTheme();
	const { spell } = row;
	const comps = componentsOf(spell.components);
	const sub = [
		schoolName(spell.school),
		comps.short,
		row.grantedBy && !row.fromSubclass ? row.grantedBy : null,
		// Only when they aren't the ones in the source's header.
		row.casting ? `${row.casting.ability} DC ${row.casting.saveDc}, ${signed(row.casting.attackBonus)}` : null,
	]
		.filter(Boolean)
		.join(" · ");
	const free = row.entry?.freeCasts ?? [];
	const id = `spell-${row.sourceId}-${spell.id}`;
	/**
	 * The pips of one of the spell's free casts.
	 *
	 * @param i - Which one.
	 * @returns The pips.
	 */
	const pips = (i: number) => (
		<Pips
			current={free[i].max - free[i].used}
			max={free[i].max}
			onChange={onFreeCasts && ((left) => onFreeCasts(i, left))}
			size={16}
			label={free.length > 1 && free[i].name ? `${spell.name} free casts, ${free[i].name}` : `${spell.name} free casts`}
			testID={i === 0 ? `${id}-free` : `${id}-free-${i}`}
		/>
	);
	return (
		<View style={[styles.row, { borderBottomColor: t.border }]} testID={id}>
			<Touchable
				testID={`${id}-state`}
				accessibilityLabel={`${spell.name}, ${STATE_WORDS[row.state]}`}
				accessibilityHint={row.state === "always" ? undefined : row.state === "prepared" ? "Unprepare" : "Prepare"}
				longPressLabel={row.grantedBy ? "Show spell details" : row.state === "always" ? "Back to not prepared" : "Make always prepared"}
				onPress={onToggle}
				onLongPress={onLongToggle}
				style={styles.state}
			>
				<SpellStateIcon state={row.state} />
			</Touchable>
			<View style={styles.text}>
				<Touchable
					testID={`${id}-name`}
					accessibilityLabel={`${spell.name}, ${sub}`}
					accessibilityHint="Shows the spell"
					onPress={onDetail}
				>
					<Text style={[styles.name, { color: t.ink }]}>{spell.name}</Text>
					<Text style={[styles.sub, { color: t.muted }]} numberOfLines={1}>
						{sub}
					</Text>
				</Touchable>
				{/* Several free casts go under the name, each named. Beside it they could leave the name no room on a narrow phone. */}
				{free.length > 1
					? free.map((casts, i) => (
							<View key={i} style={styles.freeCast}>
								<Text style={[styles.freeCastName, { color: t.muted }]} numberOfLines={1}>
									{casts.name}
								</Text>
								{pips(i)}
							</View>
						))
					: null}
			</View>
			<View style={styles.tags} testID={`${id}-tags`}>
				{spell.concentration ? <SpellTag label="C" round /> : null}
				{spell.ritual ? <SpellTag label="R" round /> : null}
				{badge ? <SpellTag label={badge} filled /> : null}
				{free.length === 1 ? pips(0) : null}
			</View>
		</View>
	);
}

/**
 * The key under the list: what each state icon and C mean.
 *
 * @returns The legend.
 */
export function SpellLegend() {
	const t = useTheme();
	/**
	 * One legend entry.
	 *
	 * @param node - The icon.
	 * @param label - Its meaning.
	 * @returns The entry.
	 */
	const item = (node: React.ReactNode, label: string) => (
		<View style={styles.legendItem}>
			{node}
			<Text style={[styles.legendText, { color: t.muted }]}>{label}</Text>
		</View>
	);
	return (
		<View style={styles.legend} testID="spell-legend">
			{item(<SpellStateIcon state="unprepared" size={18} />, "not prepared")}
			{item(<SpellStateIcon state="prepared" size={18} />, "prepared")}
			{item(<SpellStateIcon state="always" size={18} />, "always prepared")}
			{item(<SpellTag label="C" round />, "concentration")}
			{item(<SpellTag label="R" round />, "ritual")}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
	state: { width: 40, minHeight: 40, alignItems: "center", justifyContent: "center" },
	text: { flex: 1 },
	name: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	sub: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	tags: { flexDirection: "row", alignItems: "center", gap: 6 },
	freeCast: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
	freeCastName: { fontFamily: FONTS.body, fontSize: 13, flexShrink: 1 },
	tag: { borderWidth: 1, borderRadius: radii.full, paddingHorizontal: 8, paddingVertical: 1 },
	round: { borderWidth: 1, borderRadius: 6, width: 20, height: 20, alignItems: "center", justifyContent: "center" },
	tagText: { fontFamily: FONTS.bodyBold, fontSize: 11 },
	legend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 12, marginTop: 14 },
	legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
	legendText: { fontFamily: FONTS.body, fontSize: 14 },
});
