/**
 * Settings: one scrolling page of setting groups (Appearance, Rules, Rolling,
 * Sheet, Money, Carrying, Content sources, Backup & data, About), with a
 * section list that jumps to each group: a column on the left on a tablet,
 * a row of chips on a phone. Every change saves at once.
 */

import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { useSettingsStore } from "../../store/settingsStore";
import { useCharacterStore } from "../../store/characterStore";
import { useContentStore } from "../../store/contentStore";
import { ThemeScope, useTheme } from "../../theme/ThemeContext";
import { FONTS, getTheme, radii, type ThemeTokens } from "../../theme/tokens";
import { Touchable } from "../../components/gestures";
import { Button, Chip, RadioCard, SegmentedControl, Switch, TaperedDivider, usePopup } from "../../components/ui";
import { DEFAULT_CONTENT_SOURCES } from "../../db/contentDb";
import { exportTitle, shareCharacters } from "../../data/characterExport";
import { useSourcesWithContent } from "../../components/compendium/useCompendium";
import type { AppSettings, ContentSourceKey } from "../../types/character";
import { NO_CHARACTER_LIMIT } from "../../purchases/entitlements";

const APP_VERSION: string = require("../../../app.json").expo.version;

/** The page's sections, top to bottom. */
export const SETTINGS_SECTIONS = [
	"Appearance",
	"Rules",
	"Rolling",
	"Sheet",
	"Money",
	"Carrying",
	"Content sources",
	"Backup & data",
	"About",
] as const;

/** One section's name. */
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** Content sources in the order shown, with their second lines. */
const SOURCES: { key: ContentSourceKey; label: string; note: string; soon?: boolean }[] = [
	{ key: "srd", label: "SRD 5.2 (2024)", note: "Built in · updated with the app" },
	{ key: "open5e", label: "Open5e", note: "Downloaded" },
	{ key: "homebrew", label: "Homebrew", note: "Your own entries" },
	{ key: "legacy2014", label: "Legacy 2014 content", note: "Coming soon", soon: true },
];

/**
 * A test-id-friendly key for a section.
 *
 * @param section - The section name.
 * @returns e.g. "backup-data" for "Backup & data".
 */
export function sectionKey(section: string): string {
	return section
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

/**
 * The Settings page.
 *
 * Side effects: reads which content sources are imported; changes write the appSettings row; Export all reads every character and opens the share sheet.
 *
 * @param props.onImport - Opens Import.
 * @param props.onContentHelp - Opens the help for writing custom content.
 * @returns The page (a loading line until settings are read).
 */
export function SettingsPage({ onImport, onContentHelp }: { onImport: () => void; onContentHelp: () => void }) {
	const t = useTheme();
	const popup = usePopup();
	const { width, height } = useWindowDimensions();
	const wide = Math.min(width, height) >= 600;
	const settings = useSettingsStore((s) => s.settings);
	const setSettings = useSettingsStore((s) => s.setSettings);
	const characters = useCharacterStore((s) => s.characters);
	const withContent = useSourcesWithContent();
	const scroll = useRef<ScrollViewInstance>(null);
	const offsets = useRef<Partial<Record<SettingsSection, number>>>({});
	const [current, setCurrent] = useState<SettingsSection>("Appearance");

	if (!settings) {
		return <Text style={[styles.body, { color: t.muted, padding: 20 }]}>Loading settings…</Text>;
	}

	/**
	 * Saves settings, showing a popup if the save fails.
	 *
	 * @param fields - The settings to change.
	 */
	const save = (fields: Partial<Omit<AppSettings, "id">>) => {
		setSettings(fields).catch(() =>
			popup.open({ title: "Couldn't save", children: <Text style={[styles.body, { color: t.ink }]}>The setting wasn't saved. Try again.</Text>, actions: [{ label: "OK" }] }),
		);
	};

	/**
	 * Says a feature isn't built yet.
	 *
	 * @param what - What it is ("2014 rules").
	 */
	const soon = (what: string) =>
		popup.open({
			title: "Coming soon",
			children: <Text style={[styles.body, { color: t.ink }]}>{what} isn't ready yet. It's planned for a later update.</Text>,
			actions: [{ label: "OK" }],
			testID: "settings-soon",
		});

	/**
	 * Scrolls to a section.
	 *
	 * @param section - The section.
	 */
	const jump = (section: SettingsSection) => {
		setCurrent(section);
		scroll.current?.scrollTo({ y: Math.max(0, (offsets.current[section] ?? 0) - 8), animated: true });
	};

	/**
	 * Keeps the section list's highlight on the section at the top of the page.
	 *
	 * @param y - The page's scroll position.
	 */
	const track = (y: number) => {
		let top: SettingsSection = "Appearance";
		for (const s of SETTINGS_SECTIONS) if ((offsets.current[s] ?? Infinity) <= y + 40) top = s;
		if (top !== current) setCurrent(top);
	};

	/**
	 * A section heading with its divider, remembering where it sits for jumps.
	 *
	 * @param section - The section.
	 * @param children - Its settings.
	 * @returns The section.
	 */
	const section = (name: SettingsSection, children: React.ReactNode) => (
		<View
			key={name}
			style={styles.section}
			onLayout={(e) => {
				offsets.current[name] = e.nativeEvent.layout.y;
			}}
			testID={`settings-section-${sectionKey(name)}`}
		>
			<Text accessibilityRole="header" style={[styles.heading, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{name}
			</Text>
			<TaperedDivider />
			<View style={styles.rows}>{children}</View>
		</View>
	);

	const sources = settings.contentSources ?? DEFAULT_CONTENT_SOURCES;
	const playable = characters.filter((c) => !c.isDraft);

	const page = (
		<ScrollView
			ref={scroll}
			style={styles.flex}
			contentContainerStyle={[styles.page, { paddingHorizontal: wide ? 28 : 14 }]}
			onScroll={(e) => track(e.nativeEvent.contentOffset.y)}
			scrollEventThrottle={64}
			testID="settings-page"
		>
			{section(
				"Appearance",
				<>
					<View style={styles.tiles}>
						{(["parchment", "grimoire"] as const).map((name) => (
							<ThemeTile
								key={name}
								theme={getTheme(name)}
								label={name === "parchment" ? "Parchment" : "Grimoire"}
								selected={settings.theme === name}
								onPress={() => save({ theme: name })}
							/>
						))}
					</View>
					{settings.matchDevice ? <Text style={[styles.note, { color: t.muted }]}>Match the device is on: the device's light or dark mode picks the theme.</Text> : null}
					<SwitchRow
						label="Match the device (light / dark)"
						note="Parchment by day, Grimoire by night"
						value={settings.matchDevice}
						onChange={(v) => save({ matchDevice: v })}
						testID="settings-match-device"
					/>
					<SwitchRow label="Larger text" note="For reading across the table · coming soon" value={false} onChange={() => soon("Larger text")} disabled testID="settings-larger-text" />
				</>,
			)}
			{section(
				"Rules",
				<>
					<SegmentedControl
						grow
						options={[
							{ value: "2024", label: "2024 rules" },
							{ value: "2014", label: "2014 rules" },
						]}
						value={settings.rulesVersion}
						onChange={(v) => (v === "2014" ? soon("2014 rules") : save({ rulesVersion: v }))}
						testID="settings-rules"
					/>
					<Text style={[styles.note, { color: t.muted }]}>Sets carrying capacity, rests, exhaustion and which compendium entries show first. 2014 rules are coming soon.</Text>
				</>,
			)}
			{section(
				"Rolling",
				<>
					<Text style={[styles.sub, { color: t.accent, fontFamily: t.fontDisplay }]}>Critical hits</Text>
					<RadioCard label="Roll dice twice" description="2024 rules as written (default)" selected={settings.critRule === "rollTwice"} onPress={() => save({ critRule: "rollTwice" })} testID="settings-crit-rollTwice" />
					<RadioCard label="Max dice + roll" selected={settings.critRule === "maxPlusRoll"} onPress={() => save({ critRule: "maxPlusRoll" })} testID="settings-crit-maxPlusRoll" />
					<RadioCard label="Roll once and double" selected={settings.critRule === "double"} onPress={() => save({ critRule: "double" })} testID="settings-crit-double" />
					<SwitchRow
						label="Fast rolls use automatic advantage"
						note="Conditions like Poisoned apply on a tap roll"
						value={settings.fastRollAutoAdvantage}
						onChange={(v) => save({ fastRollAutoAdvantage: v })}
						testID="settings-auto-advantage"
					/>
					{/* Rolls show their result at once; there is no dice animation yet. */}
					<SwitchRow
						label="Dice animation"
						note="Show the dice tumbling before the total · coming soon"
						value={settings.diceRollAnimationsEnabled}
						onChange={() => soon("Dice animation")}
						disabled
						testID="settings-dice-animation"
					/>
				</>,
			)}
			{section(
				"Sheet",
				<>
					<Text style={[styles.sub, { color: t.accent, fontFamily: t.fontDisplay }]}>Skill order</Text>
					<SegmentedControl
						grow
						options={[
							{ value: "alphabetical", label: "Alphabetical" },
							{ value: "byAbility", label: "By ability" },
						]}
						value={settings.skillOrder}
						onChange={(v) => save({ skillOrder: v })}
						testID="settings-skill-order"
					/>
					<SwitchRow
						label="Remember panes per character"
						note="Each character opens with its own pane layout"
						value={settings.rememberPaneLayout}
						onChange={(v) => save({ rememberPaneLayout: v })}
						testID="settings-remember-panes"
					/>
					<SwitchRow label="Haptics on long press" note="A small buzz when a long press is recognized" value={settings.hapticsOnLongPress} onChange={(v) => save({ hapticsOnLongPress: v })} testID="settings-haptics" />
				</>,
			)}
			{section(
				"Money",
				<>
					<RadioCard label="Lowest coins" description="Fewest coins after every add or spend (default)" selected={settings.coinHandling === "lowest"} onPress={() => save({ coinHandling: "lowest" })} testID="settings-coins-lowest" />
					<RadioCard label="Keep coins" description="Exactly the coins entered" selected={settings.coinHandling === "keep"} onPress={() => save({ coinHandling: "keep" })} testID="settings-coins-keep" />
					<SwitchRow label="Use platinum" value={settings.usePlatinum} onChange={(v) => save({ usePlatinum: v })} testID="settings-platinum" />
					<SwitchRow label="Use electrum" value={settings.useElectrum} onChange={(v) => save({ useElectrum: v })} testID="settings-electrum" />
					<SwitchRow label="Track coin weight" note="50 coins = 1 lb" value={settings.trackCoinWeight} onChange={(v) => save({ trackCoinWeight: v })} testID="settings-coin-weight" />
				</>,
			)}
			{section(
				"Carrying",
				<SwitchRow
					label="Over-capacity rule"
					note="A load over capacity counts as dragging: speed 5 ft"
					value={settings.overCapacityRule}
					onChange={(v) => save({ overCapacityRule: v })}
					testID="settings-over-capacity"
				/>,
			)}
			{section(
				"Content sources",
				<>
					{SOURCES.map((s) => {
						// A source with nothing imported yet has nothing to hide, so its switch waits.
						const empty = !s.soon && withContent !== null && !withContent.has(s.key);
						return (
							<SwitchRow
								key={s.key}
								label={s.label}
								note={empty ? `${s.note} · no entries yet` : s.note}
								value={s.soon || empty ? false : sources[s.key]}
								disabled={s.soon || empty || withContent === null}
								onChange={(v) => save({ contentSources: { ...sources, [s.key]: v } })}
								testID={`settings-source-${s.key}`}
							/>
						);
					})}
					<Text style={[styles.note, { color: t.muted }]}>
						A source switched off is hidden in pickers, the Compendium and the builder. Downloaded conditions can still be added to a character, and characters keep everything they already have.
					</Text>
					<View style={styles.buttons}>
						<Button label="How to write your own" variant="secondary" size="sm" onPress={onContentHelp} testID="settings-content-help" />
					</View>
				</>,
			)}
			{section(
				"Backup & data",
				<>
					<View style={styles.buttons}>
						<Button
							label="Export all characters"
							variant="secondary"
							size="sm"
							disabled={playable.length === 0}
							onPress={() => {
								shareCharacters(
									playable.map((c) => c.id),
									exportTitle(null),
								).catch(() => soon("Exporting right now"));
							}}
							testID="settings-export-all"
						/>
						<Button label="Import…" variant="secondary" size="sm" onPress={onImport} testID="settings-import" />
						<Button label="Back up now" size="sm" onPress={() => soon("Backups")} testID="settings-backup" />
					</View>
					<Text style={[styles.note, { color: t.muted }]} testID="settings-db-status">
						Last backup: never · Database: local, connected
					</Text>
					{__DEV__ ? (
						<View style={styles.buttons}>
							<Button label="Fail the item download (development)" variant="secondary" size="sm" onPress={() => useContentStore.getState().setStatus({ items: "failed" })} testID="settings-fail-download" />
						</View>
					) : null}
					{__DEV__ ? (
						<SwitchRow
							label="No character limit"
							note="Development builds only, for testing the builder past the free tier"
							value={settings.characterCapOverride !== null}
							onChange={(v) => save({ characterCapOverride: v ? NO_CHARACTER_LIMIT : null })}
							testID="settings-no-character-limit"
						/>
					) : null}
				</>,
			)}
			{section(
				"About",
				<Text style={[styles.body, { color: t.ink }]} testID="settings-about">
					DragonLedger Heroes {APP_VERSION} · Rules content from SRD 5.2 (CC-BY-4.0)
				</Text>,
			)}
		</ScrollView>
	);

	return (
		<View style={[styles.flex, wide ? styles.row : null, { backgroundColor: t.background }]} testID="settings">
			{wide ? (
				<View style={[styles.sideList, { backgroundColor: t.card, borderRightColor: t.border }]} accessibilityRole="tablist">
					{SETTINGS_SECTIONS.map((s) => (
						<Touchable
							key={s}
							onPress={() => jump(s)}
							accessibilityRole="tab"
							accessibilityLabel={s}
							style={[styles.sideItem, s === current ? { backgroundColor: t.surface, borderLeftColor: t.accent } : null]}
							testID={`settings-jump-${sectionKey(s)}`}
						>
							<Text style={[styles.sideText, { color: s === current ? t.accent : t.ink, fontFamily: s === current ? FONTS.bodySemiBold : FONTS.body }]}>{s}</Text>
						</Touchable>
					))}
				</View>
			) : (
				<ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipBar} contentContainerStyle={styles.chips}>
					{SETTINGS_SECTIONS.map((s) => (
						<Chip key={s} label={s} variant={s === current ? "filled" : "outline"} onPress={() => jump(s)} testID={`settings-jump-${sectionKey(s)}`} />
					))}
				</ScrollView>
			)}
			{page}
		</View>
	);
}

/**
 * A setting with a title, an optional second line and a switch.
 *
 * @param props.label - The setting's name.
 * @param props.note - Second line, if any.
 * @param props.value - Whether it is on.
 * @param props.onChange - Called with the new value.
 * @param props.disabled - Dims the row and its switch (a setting not built yet).
 * @param props.testID - Test id of the switch.
 * @returns The row.
 */
function SwitchRow({ label, note, value, onChange, disabled, testID }: { label: string; note?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID: string }) {
	const t = useTheme();
	return (
		<View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, opacity: disabled ? 0.55 : 1 }]}>
			<View style={styles.flex}>
				<Text style={[styles.cardTitle, { color: t.ink }]}>{label}</Text>
				{note ? <Text style={[styles.cardNote, { color: t.muted }]}>{note}</Text> : null}
			</View>
			<Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} testID={testID} />
		</View>
	);
}

/**
 * A theme preview tile: a little Hit Points box drawn in that theme.
 *
 * @param props.theme - The theme's tokens.
 * @param props.label - Its name.
 * @param props.selected - It is the chosen theme.
 * @param props.onPress - Chooses it.
 * @returns The tile.
 */
function ThemeTile({ theme, label, selected, onPress }: { theme: ThemeTokens; label: string; selected: boolean; onPress: () => void }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityRole="radio"
			accessibilityLabel={`${label} theme`}
			style={[styles.tile, { backgroundColor: t.surface, borderColor: selected ? t.accent : t.border, borderWidth: selected ? 3 : 1 }]}
			testID={`settings-theme-${theme.name}`}
		>
			<ThemeScope theme={theme}>
				<View style={[styles.tilePreview, { backgroundColor: theme.background }]}>
					<Text style={[styles.tileTitle, { color: theme.accent, fontFamily: theme.fontDisplay }]}>Hit Points</Text>
					<View style={[styles.tileRule, { backgroundColor: theme.accent }]} />
					<View style={styles.tileBar} />
					<View style={styles.tilePips}>
						{[0, 1, 2].map((i) => (
							<View key={i} style={[styles.tilePip, { borderColor: theme.accent, backgroundColor: i === 2 ? theme.accent : "transparent" }]} />
						))}
					</View>
				</View>
			</ThemeScope>
			<Text style={[styles.cardTitle, { color: t.ink }]}>
				{selected ? "● " : "○ "}
				{label}
			</Text>
		</Touchable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: { flexDirection: "row" },
	body: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24 },
	page: { paddingVertical: 16, gap: 22, paddingBottom: 60 },
	section: { gap: 8 },
	heading: { fontSize: 26 },
	sub: { fontSize: 15 },
	rows: { gap: 10, marginTop: 4 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
	card: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 },
	cardTitle: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	cardNote: { fontFamily: FONTS.body, fontSize: 15 },
	tiles: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
	tile: { flex: 1, minWidth: 150, borderRadius: radii.md, padding: 10, gap: 8 },
	tilePreview: { borderRadius: radii.sm, padding: 10, gap: 8 },
	tileTitle: { fontSize: 16 },
	tileRule: { height: 2 },
	tileBar: { height: 12, borderRadius: 6, backgroundColor: "#2E7D32", width: "80%" },
	tilePips: { flexDirection: "row", gap: 6 },
	tilePip: { width: 22, height: 22, borderRadius: 4, borderWidth: 2 },
	buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
	sideList: { width: 230, borderRightWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
	sideItem: { paddingHorizontal: 18, paddingVertical: 12, borderLeftWidth: 4, borderLeftColor: "transparent" },
	sideText: { fontSize: 18 },
	chipBar: { flexGrow: 0 },
	chips: { gap: 8, padding: 10 },
});
