/**
 * Development-only gallery of the shared UI components, shown in either theme.
 * Reached from the More menu in development builds only (`__DEV__`), so the
 * components can be reviewed on a device before screens use them.
 */

import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ThemeScope, useTheme } from "../../theme/ThemeContext";
import { FONTS, GRIMOIRE, PARCHMENT, spacing, type BuiltInThemeName } from "../../theme/tokens";
import {
	Button,
	Chip,
	ColorFrame,
	DoubleFrame,
	EmptyState,
	Pips,
	RadioCard,
	ResourceTracker,
	SegmentedControl,
	Stepper,
	SubBox,
	Switch,
	TaperedDivider,
	usePopup,
	type FrameKind,
} from "../../components/ui";
import { HpBar } from "../../components/shared/HpBar";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { StatBox } from "../../components/shared/StatBox";
import { Icon } from "../../components/icons/Icon";
import { Draggable, DropZone, Touchable } from "../../components/gestures";

const STAT_FRAMES: { kind: FrameKind; label: string; value: string }[] = [
	{ kind: "armorClass", label: "Armor Class", value: "17" },
	{ kind: "initiative", label: "Initiative", value: "+2" },
	{ kind: "speed", label: "Speed", value: "25 ft" },
	{ kind: "passivePerception", label: "Passive Perception", value: "9" },
	{ kind: "passiveInsight", label: "Passive Insight", value: "9" },
	{ kind: "inspiration", label: "Inspiration", value: "✦" },
];

const ABILITY_FRAMES: { kind: FrameKind; label: string; value: string }[] = [
	{ kind: "str", label: "Strength", value: "18" },
	{ kind: "dex", label: "Dexterity", value: "14" },
	{ kind: "con", label: "Constitution", value: "14" },
	{ kind: "int", label: "Intelligence", value: "11" },
	{ kind: "wis", label: "Wisdom", value: "9" },
	{ kind: "cha", label: "Charisma", value: "16" },
];

/**
 * Shows every shared component with sample data. A switch at the top picks
 * which theme the gallery renders in; it does not change the saved theme.
 * Popups open in the app's active theme, because they are drawn at the root.
 *
 * @returns The gallery screen.
 */
export function ComponentGalleryScreen() {
	const [themeName, setThemeName] = useState<BuiltInThemeName>("parchment");
	return (
		<ThemeScope theme={themeName === "grimoire" ? GRIMOIRE : PARCHMENT}>
			<GalleryBody themeName={themeName} onThemeChange={setThemeName} />
		</ThemeScope>
	);
}

/**
 * The gallery's content, rendered inside the chosen theme.
 *
 * @param props.themeName - Theme the gallery is showing.
 * @param props.onThemeChange - Switches the gallery's theme.
 * @returns The scrolling gallery.
 */
function GalleryBody({
	themeName,
	onThemeChange,
}: {
	themeName: BuiltInThemeName;
	onThemeChange: (name: BuiltInThemeName) => void;
}) {
	const t = useTheme();
	const popup = usePopup();
	const [inspired, setInspired] = useState(false);
	const [channel, setChannel] = useState(2);
	const [layOnHands, setLayOnHands] = useState(30);
	const [hitDice, setHitDice] = useState(2);
	const [view, setView] = useState<"source" | "all">("source");
	const [crit, setCrit] = useState<"twice" | "max" | "double">("twice");
	const [overCapacity, setOverCapacity] = useState(true);
	const [gestureLog, setGestureLog] = useState("Tap or long press the box.");
	const [itemIn, setItemIn] = useState<"pack" | "bag">("pack");

	/** Opens a sample popup with a primary and a secondary action. */
	const openSample = () =>
		popup.open({
			title: "Spend Hit Dice",
			subtitle: "Paladin · 6 of 6 left",
			children: (
				<Text style={{ fontFamily: FONTS.body, fontSize: 15, textAlign: "center" }}>
					Rolls 2d10 + 4 (Constitution +2 per die)
				</Text>
			),
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{ label: "Roll & heal" },
			],
		});

	const ink = { color: t.ink, fontFamily: FONTS.body };
	return (
		<ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={styles.content}>
			<SegmentedControl
				grow
				options={[
					{ value: "parchment", label: "Parchment" },
					{ value: "grimoire", label: "Grimoire" },
				]}
				value={themeName}
				onChange={onThemeChange}
			/>

			<SectionHeader title="Buttons and chips" />
			<View style={styles.row}>
				<Button label="Roll damage" onPress={() => {}} grow />
				<Button label="Roll crit" variant="secondary" onPress={() => {}} grow highlighted />
			</View>
			<View style={styles.row}>
				<Button size="sm" label="+ Add item" onPress={() => {}} />
				<Button size="sm" label="Starting package" variant="secondary" onPress={() => {}} />
				<Button size="sm" label="Disabled" onPress={() => {}} disabled />
			</View>
			<View style={styles.row}>
				<Chip label="Poisoned" variant="filled" size="md" onPress={() => {}} />
				<Chip label="Prone" variant="filled" size="md" onPress={() => {}} />
				<Chip label="CHA" />
				<Chip label="Oath" variant="filled" />
				<Chip label="WORN" variant="muted" />
				<Chip label="✦ ATTUNED" variant="success" />
			</View>

			<SectionHeader title="Sub-box, HP and pips" />
			<SubBox label="Hit Points" topRight={<Text style={{ color: t.muted }}>Temp <Text style={{ color: t.ink }}>0</Text></Text>}>
				<HpBar current={38} max={52} temp={0} />
				<Text style={ink}>Sub-box with a top-right note.</Text>
			</SubBox>
			<SubBox label="Resources" style={{ gap: spacing.sm }}>
				<View style={styles.spread}>
					<Text style={[ink, styles.bold]}>Channel Divinity</Text>
					<Pips current={channel} max={2} onChange={setChannel} label="Channel Divinity" />
				</View>
				<View style={styles.spread}>
					<Text style={[ink, styles.bold]}>Free Smite</Text>
					<Pips current={0} max={1} label="Free Smite" />
				</View>
				<View style={styles.spread}>
					<Text style={[ink, styles.bold]}>Lay on Hands</Text>
					<ResourceTracker current={layOnHands} max={30} onChange={setLayOnHands} onSet={() => setLayOnHands(30)} />
				</View>
			</SubBox>

			<SectionHeader title="Stat frames" />
			<View style={styles.grid}>
				{STAT_FRAMES.map((f) => (
					<View key={f.kind} style={styles.cell}>
						<ColorFrame kind={f.kind} width={96} dimmed={f.kind === "inspiration" && !inspired}>
							<Text style={[styles.frameValue, { color: t.ink }]}>{f.value}</Text>
						</ColorFrame>
						<Text
							style={[styles.frameLabel, { color: t.accent, fontFamily: t.fontDisplay }]}
							onPress={f.kind === "inspiration" ? () => setInspired((v) => !v) : undefined}
						>
							{f.label}
						</Text>
					</View>
				))}
			</View>

			<SectionHeader title="Ability frames" />
			<View style={styles.grid}>
				{ABILITY_FRAMES.map((f) => (
					<View key={f.kind} style={styles.cell}>
						<Text style={[styles.frameLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>{f.label}</Text>
						<ColorFrame kind={f.kind} width={96}>
							<Text style={[styles.frameValue, { color: t.ink }]}>{f.value}</Text>
						</ColorFrame>
					</View>
				))}
			</View>

			<SectionHeader title="Controls" />
			<SegmentedControl
				options={[
					{ value: "source", label: "By source" },
					{ value: "all", label: "All together" },
				]}
				value={view}
				onChange={setView}
			/>
			<Stepper value={hitDice} min={0} max={6} onChange={setHitDice} accessibilityLabel="Hit dice to spend" />
			<View style={styles.spread}>
				<Text style={ink}>Over-capacity rule</Text>
				<Switch value={overCapacity} onValueChange={setOverCapacity} accessibilityLabel="Over-capacity rule" />
			</View>
			<RadioCard label="Roll dice twice" description="2024 rules as written (default)" selected={crit === "twice"} onPress={() => setCrit("twice")} />
			<RadioCard label="Max dice + roll" selected={crit === "max"} onPress={() => setCrit("max")} />
			<RadioCard label="Roll once and double" selected={crit === "double"} onPress={() => setCrit("double")} />

			<SectionHeader title="Frames and tiles" />
			<DoubleFrame>
				<Text style={[styles.frameLabel, { color: t.accent, fontFamily: t.fontDisplay, fontSize: 20 }]}>Greataxe</Text>
				<Text style={[ink, { fontStyle: "italic", color: t.muted }]}>Heavy, two-handed</Text>
				<View style={styles.row}>
					<StatBox label="Hit" value="+8" />
					<StatBox label="Damage" value="1d12 + 4" />
				</View>
			</DoubleFrame>
			<DoubleFrame dimmed>
				<Text style={ink}>A dimmed set (tap to equip).</Text>
			</DoubleFrame>
			<TaperedDivider />

			<SectionHeader title="Gestures" />
			<Touchable
				onPress={() => setGestureLog("Tap: acts (rolls, toggles, opens).")}
				onLongPress={() => setGestureLog("Long press: explains, with options (haptic if on).")}
				longPressLabel="Explain"
				style={[styles.gestureBox, { borderColor: t.accent, backgroundColor: t.surface }]}
				testID="gallery-touchable"
			>
				<Text style={ink}>{gestureLog}</Text>
			</Touchable>
			<Text style={[ink, { color: t.muted }]}>Drag the potion between containers:</Text>
			<View style={styles.row}>
				{(["pack", "bag"] as const).map((zone) => (
					<DropZone<string> key={zone} id={`gallery-${zone}`} onDrop={() => setItemIn(zone)} style={styles.zoneWrap}>
						{(isOver) => (
							<View style={[styles.zone, { borderColor: t.accent, backgroundColor: isOver ? t.card : t.surface }]}>
								<Text style={[ink, styles.bold]}>{zone === "pack" ? "Backpack" : "Bag of Holding"}</Text>
								{itemIn === zone ? (
									<Draggable payload="potion">
										<Chip label="Potion of Healing" variant="filled" size="md" />
									</Draggable>
								) : null}
							</View>
						)}
					</DropZone>
				))}
			</View>

			<SectionHeader title="Popup and empty state" />
			<Button label="Open sample popup" onPress={openSample} />
			<EmptyState
				icon={<Icon category="menu" name="spells" size={28} color={t.accent} />}
				title="No spells yet"
				message="Drake's spells appear here once he can cast."
				actions={[{ label: "+ Add a spell", onPress: () => {} }]}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg, gap: spacing.md, paddingBottom: 80 },
	row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
	spread: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
	bold: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: spacing.md },
	cell: { width: "33%", alignItems: "center", gap: 2 },
	frameValue: { fontFamily: FONTS.bodyBold, fontSize: 26 },
	frameLabel: { fontSize: 12, textAlign: "center" },
	gestureBox: { borderWidth: 1.5, borderRadius: 6, padding: spacing.lg },
	zoneWrap: { flex: 1 },
	zone: { minHeight: 90, borderWidth: 1.5, borderStyle: "dashed", borderRadius: 6, padding: spacing.sm, gap: spacing.sm },
});
