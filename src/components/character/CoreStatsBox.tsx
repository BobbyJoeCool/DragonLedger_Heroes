/**
 * The Character pane's Core Stats box (docs/UI_DESIGN.md, "Character pane"):
 * six colorable frames, value inside and name below, in a 3 × 2 grid, and
 * under them the resistances and senses the character has.
 *
 * Tap: Initiative rolls, Inspiration toggles, the others do nothing.
 * Long press any stat: its explanation and calculation (Initiative also offers
 * the three ways to roll).
 */

import React from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SubBox, ColorFrame, usePopup, type StatFrameKind } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { carriedWeight, carryingLimits, carryingSpeedLimit, carryingStatus } from "../../engine/inventory";
import { armorClass, initiativeBreakdown, passiveBreakdown, speed, speedLines, speedSources, type Breakdown } from "../../engine/sheetStats";
import { skillBreakdown } from "../../engine/skills";
import { signed } from "../../engine/rolls";
import type { ContentBackground, ContentClass, ContentItem, ContentRace } from "../../types/content";
import { numberKeys } from "../../engine/byHand";
import { useSheetEffects } from "./useCharacterContent";
import { ByHand, HandMark, handWords, type HandNumber } from "./numberByHand";
import { BreakdownTable, PopupText } from "../rolls/RollViews";
import { useRoller } from "../rolls/useRoller";
import { openSource } from "../notes/sourcePopups";
import { TraitLines } from "./TraitLines";

/** One stat frame's content. */
interface StatCell {
	kind: StatFrameKind;
	label: string;
	value: string;
	/** What was worked out, when the value was set by hand (shows the mark). */
	worked?: number;
	/** Smaller text under the label ("[climb, swim 30 ft]"), one line or more. The frame is too small for it. */
	sub?: string;
	dimmed?: boolean;
	onPress?: () => void;
	onLongPress: () => void;
	a11y: string;
}

/**
 * The Core Stats box.
 *
 * @param props.items - Item content rows by id (equipped armor and shields count toward AC).
 * @param props.race - The species row (base speed), or null.
 * @param props.classes - Class rows by id (the first class's saves count as proficiencies).
 * @param props.background - The background row (its skills count toward passive scores), or null.
 * @returns The box, or nothing before the character loads.
 */
export function CoreStatsBox({
	items,
	race,
	classes,
	background,
}: {
	items: Record<string, ContentItem>;
	race: ContentRace | null;
	classes: Record<string, ContentClass>;
	background: ContentBackground | null;
}) {
	const t = useTheme();
	const popup = usePopup();
	const roller = useRoller();
	const { width } = useWindowDimensions();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const resolved = useSheetEffects(classes, background);
	const level = useCharacterStore((s) => s.characterLevel);
	const saveState = useCharacterStore((s) => s.saveState);
	const settings = useSettingsStore((s) => s.settings);
	if (!state || !scores || !resolved) return null;

	const equipped = state.inventory.filter((e) => e.equipped).map((e) => items[e.itemContentId]).filter((i): i is ContentItem => !!i);
	const ac = armorClass(scores, resolved, equipped);
	const init = initiativeBreakdown(scores, resolved);
	// The over-capacity rule caps Speed when the load is over carrying capacity.
	const load = carriedWeight(state.inventory, items, settings?.trackCoinWeight ? state.money : undefined);
	const carrying = carryingStatus(load, carryingLimits(scores.STR, race?.size, resolved.byHand));
	const spd = speed(race?.speed ?? 30, resolved, state.exhaustionLevel, carryingSpeedLimit(carrying, settings?.overCapacityRule ?? true), equipped);
	const perception = passiveBreakdown(skillBreakdown("perception", scores, level, resolved, state.skillEntries), "perception", resolved.byHand);
	const insight = passiveBreakdown(skillBreakdown("insight", scores, level, resolved, state.skillEntries), "insight", resolved.byHand);

	/**
	 * Opens a stat's explanation and breakdown.
	 *
	 * Side effect: opens a popup.
	 *
	 * @param title - The stat.
	 * @param intro - What it's for.
	 * @param b - Its breakdown.
	 * @param totalLabel - The total row's label.
	 * @param numbers - The numbers that can be set by hand, the stat's own first.
	 * @param more - Lines under the breakdown, or null.
	 */
	const explain = (title: string, intro: string, b: Breakdown, totalLabel: string, numbers: HandNumber[], more: React.ReactNode = null) =>
		popup.open({
			title,
			subtitle: totalLabel,
			testID: "stat-explain",
			children: (
				<View>
					<PopupText>{intro}</PopupText>
					<BreakdownTable parts={b.parts} totalLabel={totalLabel} total={b.total} unsigned onSource={(source) => openSource(popup, source, { size: race?.size ?? null })} testID="stat-breakdown" />
					{more}
					{numbers.map((n, i) => (
						<ByHand key={n.key} popup={popup} number={n} label={i ? `Set ${n.name.toLowerCase()} by hand` : undefined} />
					))}
				</View>
			),
		});

	const initiativeRequest = {
		title: "Initiative",
		kindLabel: "Initiative",
		bonusLabel: "Initiative bonus",
		kind: "initiative" as const,
		parts: init.parts,
		number: { key: numberKeys.initiative, name: "Initiative", value: init.total, worked: init.worked, signed: true },
		rollType: "initiative",
		testID: "initiative",
	};

	const cells: StatCell[] = [
		{
			kind: "armorClass",
			label: "Armor Class",
			value: String(ac.total),
			worked: ac.worked,
			a11y: `Armor Class ${ac.total}${handWords(ac.worked)}`,
			onLongPress: () => explain("Armor Class", "How hard you are to hit. Attacks that meet or beat it hit you.", ac, "Armor Class", [
					{ key: numberKeys.armorClass, name: "Armor Class", value: ac.total, worked: ac.worked },
				]),
		},
		{
			kind: "initiative",
			label: "Initiative",
			value: signed(init.total),
			worked: init.worked,
			a11y: `Initiative ${signed(init.total)}${handWords(init.worked)}`,
			onPress: () => roller.fastRoll(initiativeRequest),
			onLongPress: () => roller.rollOptions(initiativeRequest),
		},
		{
			kind: "speed",
			label: "Speed",
			value: `${spd.walk} ft`,
			worked: spd.worked,
			sub: speedLines(spd.others).map((line) => `[${line}]`).join("\n") || undefined,
			a11y: [`Speed ${spd.walk} feet${handWords(spd.worked)}`, ...spd.others.map((o) => `${o.mode} ${o.feet} feet${handWords(o.worked)}`)].join(", "),
			onLongPress: () =>
				explain(
					"Speed",
					["How far you can move on your turn.", ...spd.others.map((o) => `Your ${o.mode} speed is ${o.feet} ft.`)].join(" "),
					{ total: spd.walk, parts: spd.parts },
					"Walking speed (ft)",
					[
						{ key: numberKeys.speed, name: "Speed", value: spd.walk, worked: spd.worked, unit: "ft" },
						...spd.others.map((o) => ({ key: numberKeys.speedMode(o.mode), name: `${SPEED_NAMES[o.mode]} speed`, value: o.feet, worked: o.worked, unit: "ft" })),
					],
					spd.others.flatMap((o) =>
						speedSources(resolved, o.mode).map((source) => (
							<Touchable
								key={`${o.mode}|${source.key}|${source.detail ?? ""}`}
								onPress={() => openSource(popup, source, { size: race?.size ?? null })}
								accessibilityLabel={`${SPEED_NAMES[o.mode]} speed, ${source.name}`}
								accessibilityHint="Shows where it comes from"
								style={styles.source}
								testID={`speed-source-${o.mode}`}
							>
								<Text style={[styles.sourceText, { color: t.ink }]}>{`${SPEED_NAMES[o.mode]} speed`}</Text>
								<Text style={[styles.sourceText, { color: t.accent }]}>{`${source.name} ›`}</Text>
							</Touchable>
						)),
					),
				),
		},
		{
			kind: "passivePerception",
			label: "Passive Perception",
			value: String(perception.total),
			worked: perception.worked,
			a11y: `Passive Perception ${perception.total}${handWords(perception.worked)}`,
			onLongPress: () =>
				explain("Passive Perception", "What you notice without trying: 10 plus your Perception bonus.", perception, "Passive Perception", [
					{ key: numberKeys.passive("perception"), name: "Passive Perception", value: perception.total, worked: perception.worked },
				]),
		},
		{
			kind: "passiveInsight",
			label: "Passive Insight",
			value: String(insight.total),
			worked: insight.worked,
			a11y: `Passive Insight ${insight.total}${handWords(insight.worked)}`,
			onLongPress: () =>
				explain("Passive Insight", "How well you read people without trying: 10 plus your Insight bonus.", insight, "Passive Insight", [
					{ key: numberKeys.passive("insight"), name: "Passive Insight", value: insight.total, worked: insight.worked },
				]),
		},
		{
			kind: "inspiration",
			label: "Inspiration",
			value: "✦",
			dimmed: !state.inspiration,
			a11y: `Inspiration, ${state.inspiration ? "on" : "off"}`,
			onPress: () => {
				const now = useCharacterStore.getState().activeState;
				if (now) void saveState({ ...now, inspiration: !now.inspiration });
			},
			onLongPress: () =>
				popup.open({
					title: "Heroic Inspiration",
					subtitle: state.inspiration ? "You have it" : "You don't have it",
					testID: "stat-explain",
					children: (
						<PopupText>
							Spend Heroic Inspiration to reroll any die immediately after rolling it; you must use the new roll. You can only
							have one at a time. Tap the star to give or spend it.
						</PopupText>
					),
				}),
		},
	];

	// Three frames per row with gaps, sized to the pane (a phone pane is the window width).
	const frame = Math.min(110, Math.max(80, (Math.min(width, 520) - 72) / 3));

	return (
		<SubBox label="Core Stats" testID="core-stats-box">
			<View style={styles.grid}>
				{cells.map((c) => (
					<Touchable
						key={c.kind}
						testID={`stat-${c.kind}`}
						accessibilityLabel={c.a11y}
						longPressLabel="Show how it's worked out"
						onPress={c.onPress}
						onLongPress={c.onLongPress}
						style={styles.cell}
					>
						<ColorFrame kind={c.kind} width={frame} dimmed={c.dimmed}>
							<Text
								testID={`stat-${c.kind}-value`}
								style={[styles.value, { color: t.ink, fontFamily: FONTS.bodyBold, fontSize: frame / 3.4 }]}
							>
								{c.value}
								<HandMark worked={c.worked} size={frame / 7} />
							</Text>
						</ColorFrame>
						<Text style={[styles.label, { color: c.dimmed ? t.muted : t.accent, fontFamily: t.fontDisplay }]}>{c.label}</Text>
						{c.sub ? <Text style={[styles.sub, { color: t.muted }]}>{c.sub}</Text> : null}
					</Touchable>
				))}
			</View>
			<TraitLines resolved={resolved} size={race?.size ?? null} />
		</SubBox>
	);
}

/** The speeds besides walking, as they start a line. */
const SPEED_NAMES = { fly: "Fly", climb: "Climb", swim: "Swim", burrow: "Burrow" } as const;

const styles = StyleSheet.create({
	source: { flexDirection: "row", justifyContent: "space-between", gap: 12, minHeight: 44, alignItems: "center" },
	sourceText: { fontFamily: FONTS.body, fontSize: 16, flexShrink: 1 },
	grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: 12 },
	cell: { width: "33%", alignItems: "center" },
	value: { textAlign: "center" },
	sub: { fontFamily: FONTS.body, fontSize: 12, textAlign: "center" },
	label: { fontSize: 12, textAlign: "center", marginTop: 2 },
});
