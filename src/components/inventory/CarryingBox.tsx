/**
 * The Inventory pane's Carrying box (2024 rules): the load against carrying
 * capacity, a status chip, and a bar that runs to the drag/lift limit with a
 * mark at capacity and the part past it hatched. The Over-capacity rule
 * switch lives here too. Long press the bar for the rules.
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";
import { SubBox, Switch, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS, radii } from "../../theme/tokens";
import { useSettingsStore } from "../../store/settingsStore";
import { carryingLimits, type CarryingLimits, type CarryingStatus } from "../../engine/inventory";
import { numberKeys } from "../../engine/byHand";
import type { NumberOverrides } from "../../types/character";
import { ByHand, HandMark, handWords, type HandNumber } from "../character/numberByHand";
import { formStyles } from "./inventoryShared";

/** The status chip's text. */
const STATUS_TEXT: Record<CarryingStatus, string> = {
	within: "Within capacity",
	over: "Over capacity",
	tooHeavy: "Too heavy to move",
};

/**
 * Renders the Carrying box.
 *
 * Side effect: the switch saves the over-capacity rule setting.
 *
 * @param props.weight - The load in pounds.
 * @param props.limits - Capacity and the drag limit.
 * @param props.status - Where the load stands.
 * @param props.strength - Strength score (for the rules popup).
 * @param props.size - Size name (for the rules popup).
 * @param props.byHand - The numbers set by hand.
 * @returns The box.
 */
export function CarryingBox({
	weight,
	limits,
	status,
	strength,
	size,
	byHand,
}: {
	weight: number;
	limits: CarryingLimits;
	status: CarryingStatus;
	strength: number;
	size: string;
	byHand: NumberOverrides;
}) {
	const t = useTheme();
	const popup = usePopup();
	const ruleOn = useSettingsStore((s) => s.settings?.overCapacityRule ?? true);
	const setRule = useSettingsStore((s) => s.setOverCapacityRule);
	const [width, setWidth] = useState(0);
	const over = status !== "within";
	const fillW = width * Math.min(1, weight / limits.drag);
	const markX = width * Math.min(1, limits.capacity / limits.drag);
	const numbers = carryingNumbers(limits, strength, size, byHand);
	const h = 22;
	return (
		<SubBox label="Carrying" testID="carrying-box">
			<View style={styles.ruleRow}>
				<Text style={[styles.ruleLabel, { color: t.muted }]}>Over-capacity rule</Text>
				<Switch value={ruleOn} onValueChange={(v) => void setRule(v)} accessibilityLabel="Over-capacity rule" testID="carrying-rule" />
			</View>
			<View style={styles.loadRow}>
				<Text style={{ color: t.ink }} testID="carrying-load">
					<Text style={styles.load}>{Math.round(weight * 100) / 100}</Text>
					<Text style={[styles.cap, { color: t.muted }]}> / {limits.capacity} lb
						<HandMark worked={numbers.capacity.worked} />
					</Text>
				</Text>
				<View
					style={[styles.chip, { borderColor: over ? t.danger : t.accent, backgroundColor: over ? t.danger : "transparent" }]}
					testID="carrying-status"
				>
					<Text style={[styles.chipText, { color: over ? t.surface : t.accent }]}>{STATUS_TEXT[status]}</Text>
				</View>
			</View>
			<Touchable
				onLongPress={() => openCarryingRules(popup, weight, limits, strength, size, byHand)}
				longPressLabel="Carrying rules"
				accessibilityLabel={`Carrying ${weight} of ${limits.capacity} pounds${handWords(numbers.capacity.worked)}, drag limit ${limits.drag}${handWords(numbers.drag.worked)}`}
				testID="carrying-bar"
			>
				<View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.bar, { borderColor: t.ink, height: h }]}>
					{width > 0 ? (
						<Svg width={width - 3} height={h - 3}>
							<Defs>
								<Pattern id="hatch" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
									<Line x1={0} y1={0} x2={0} y2={8} stroke={t.muted} strokeWidth={3} strokeOpacity={0.45} />
								</Pattern>
							</Defs>
							<Rect x={0} y={0} width={width} height={h} fill={t.surface} />
							<Rect x={markX} y={0} width={Math.max(0, width - markX)} height={h} fill="url(#hatch)" />
							<Rect x={0} y={0} width={Math.min(fillW, markX)} height={h} fill={FIXED_COLORS.hp} />
							{fillW > markX ? <Rect x={markX} y={0} width={fillW - markX} height={h} fill={t.danger} /> : null}
							<Line x1={markX} y1={0} x2={markX} y2={h} stroke={t.ink} strokeWidth={2} />
						</Svg>
					) : null}
				</View>
			</Touchable>
			<View style={styles.scale}>
				<Text style={[styles.scaleText, { color: t.muted }]}>0</Text>
				<Text style={[styles.scaleText, { color: t.muted }]}>{limits.capacity} carry</Text>
				<Text style={[styles.scaleText, { color: t.muted }]}>{limits.drag} drag / lift
					<HandMark worked={numbers.drag.worked} size={11} />
				</Text>
			</View>
		</SubBox>
	);
}

/**
 * The carrying capacity and the drag limit, as numbers that can be set by hand.
 *
 * @param limits - The limits in use.
 * @param strength - Strength score.
 * @param size - Size name.
 * @param byHand - The numbers set by hand.
 * @returns Both numbers, with what they'd be when they were set.
 */
function carryingNumbers(limits: CarryingLimits, strength: number, size: string, byHand: NumberOverrides): { capacity: HandNumber; drag: HandNumber } {
	const { capacity, drag } = numberKeys;
	return {
		capacity: { key: capacity, name: "Carrying capacity", value: limits.capacity, worked: capacity in byHand ? carryingLimits(strength, size, {}).capacity : undefined, unit: "lb" },
		// Without a limit of its own, it's twice the capacity, also one set by hand.
		drag: { key: drag, name: "Drag limit", value: limits.drag, worked: drag in byHand ? limits.capacity * 2 : undefined, unit: "lb" },
	};
}

/**
 * Opens the carrying rules popup: capacity, drag limit, the load now and the 2024 rule.
 *
 * Side effect: opens a popup.
 *
 * @param popup - The popup controller.
 * @param weight - The load in pounds.
 * @param limits - The limits.
 * @param strength - Strength score.
 * @param size - Size name.
 * @param byHand - The numbers set by hand.
 */
export function openCarryingRules(popup: PopupController, weight: number, limits: CarryingLimits, strength: number, size: string, byHand: NumberOverrides): void {
	const { capacity, drag } = carryingNumbers(limits, strength, size, byHand);
	popup.open({
		title: "Carrying",
		subtitle: `Strength ${strength} · ${size}`,
		testID: "carrying-rules",
		children: (
			<View>
				<CarryingRules weight={weight} limits={limits} />
				<ByHand popup={popup} number={capacity} label="Set capacity by hand" />
				<ByHand popup={popup} number={drag} label="Set drag limit by hand" />
			</View>
		),
		actions: [{ label: "Close", variant: "secondary" }],
	});
}

/**
 * The carrying rules popup's body.
 *
 * @param props.weight - The load in pounds.
 * @param props.limits - The limits.
 * @returns The body.
 */
function CarryingRules({ weight, limits }: { weight: number; limits: CarryingLimits }) {
	const t = useTheme();
	/**
	 * One stat line.
	 *
	 * @param label - The label.
	 * @param value - The value.
	 * @returns The line.
	 */
	const line = (label: string, value: string) => (
		<View style={[formStyles.line, { borderBottomColor: t.border }]}>
			<Text style={[formStyles.lineLabel, { color: t.ink }]}>{label}</Text>
			<Text style={[formStyles.lineValue, { color: t.ink }]}>{value}</Text>
		</View>
	);
	return (
		<View>
			{line("Carrying capacity", `${limits.capacity} lb`)}
			{line("Drag, lift or push", `${limits.drag} lb`)}
			{line("Carrying now", `${Math.round(weight * 100) / 100} lb`)}
			<Text style={[formStyles.note, { color: t.ink }]}>
				<Text style={{ fontFamily: FONTS.bodyBold }}>2024 rules: </Text>
				while dragging, lifting or pushing more than your carrying capacity, your Speed is at most 5 ft. You can&apos;t move more
				than {limits.drag} lb at all. Large or bigger creatures double both numbers per size.
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	ruleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 4 },
	ruleLabel: { fontFamily: FONTS.body, fontSize: 16 },
	loadRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
	load: { fontFamily: FONTS.bodyBold, fontSize: 26 },
	cap: { fontFamily: FONTS.body, fontSize: 17 },
	chip: { borderWidth: 1.5, borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 1 },
	chipText: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	bar: { borderWidth: 1.5, borderRadius: radii.full, overflow: "hidden", marginTop: 8 },
	scale: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
	scaleText: { fontFamily: FONTS.body, fontSize: 13 },
});
