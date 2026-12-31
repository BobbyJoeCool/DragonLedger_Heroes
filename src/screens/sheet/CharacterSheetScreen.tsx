/**
 * The character sheet (docs/UI_DESIGN.md, "Character sheet shell"): header,
 * the combat bar (while In combat is on), panes, one bottom tab bar, the
 * floating dice button and the ☰ menu.
 *
 * The panes show the existing sheet pages until the redesigned panes replace
 * them: Character, Stats (Attributes), Spells, Inventory and Notes.
 * Pages that are not tabs (Resources, Features, Companions) open from
 * the menu's "More" group until they are folded into the panes.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../../navigation/types";
import { madeChoices, openChoicesFor } from "../../engine/openChoices";
import { useCharacterStore } from "../../store/characterStore";
import { useSessionStore } from "../../store/sessionStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";
import { usePopup } from "../../components/ui/Popup";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { SheetHeader } from "../../components/sheet/SheetHeader";
import { SheetMenu, type SheetMenuGroup } from "../../components/sheet/SheetMenu";
import { SheetTabBar } from "../../components/sheet/SheetTabBar";
import { Pane } from "../../components/sheet/Pane";
import { PanePicker } from "../../components/sheet/PanePicker";
import { DiceButton } from "../../components/sheet/DiceButton";
import { usePaneLayout } from "../../components/sheet/usePaneLayout";
import { TAB_LABELS, paneNames, type TabId } from "../../components/sheet/paneLayout";
import { CharacterPane } from "./CharacterPane";
import { openRestPopup } from "../../components/character/restPopup";
import { CombatBar, useCombatControls } from "../../components/play/CombatBar";
import { openDiceRoller } from "../../components/play/diceRoller";
import { openRollHistory } from "../../components/play/rollHistory";
import { RestType } from "../../types/character";
import { StatsPane } from "./StatsPane";
import { SpellsPane } from "./SpellsPane";
import { InventoryPane } from "./InventoryPane";
import { NotesPane } from "./NotesPane";
import { exportTitle, shareCharacters } from "../../data/characterExport";

type Props = NativeStackScreenProps<RootStackParamList, "CharacterSheet">;

/** What each tab shows inside a pane. */
const TAB_CONTENT: Record<TabId, React.ComponentType> = {
	character: CharacterPane,
	stats: StatsPane,
	spells: SpellsPane,
	inventory: InventoryPane,
	notes: NotesPane,
};

/**
 * Shows a character's sheet.
 *
 * Side effects: loads the character and its roll history into the stores on
 * mount and clears the active character on unmount; layout changes may save
 * the character's settings (see usePaneLayout). Pane pages mount only once
 * this character has loaded; until then each pane shows a spinner.
 *
 * @param props.route - Carries the character id.
 * @param props.navigation - Root stack navigation (Home, Level up, menu pages).
 * @returns The sheet.
 */
export function CharacterSheetScreen({ route, navigation }: Props) {
	const t = useTheme();
	const { characterId } = route.params;
	const popup = usePopup();
	const loadCharacter = useCharacterStore((s) => s.loadCharacter);
	const clearActiveCharacter = useCharacterStore((s) => s.clearActiveCharacter);
	const loadRollHistory = useSessionStore((s) => s.loadRollHistory);
	const name = useCharacterStore((s) => s.activeCharacter?.name ?? "");
	const level = useCharacterStore((s) => s.characterLevel);
	const classes = useCharacterStore((s) => s.activeClasses);
	const features = useCharacterStore((s) => s.activeFeatures);
	const savedChoices = useCharacterStore((s) => s.activeSettings.openChoices);
	// Pane pages read the loaded character; mounting them before it arrives breaks their hook order.
	const loaded = useCharacterStore((s) => s.activeCharacterId === characterId && s.activeState !== null);
	const layout = usePaneLayout();
	const [menuOpen, setMenuOpen] = useState(false);
	const inCombat = useCharacterStore((s) => s.activeState?.inCombat ?? false);
	const combat = useCombatControls();
	const closePicker = useRef<(() => void) | null>(null);

	useEffect(() => {
		loadCharacter(characterId);
		loadRollHistory(characterId);
		return () => clearActiveCharacter();
	}, [characterId, loadCharacter, loadRollHistory, clearActiveCharacter]);

	// The picker lists the panes of the layout it opened in; close it when the layout changes (a tablet rotating).
	useEffect(() => {
		closePicker.current?.();
		closePicker.current = null;
	}, [layout.kind]);

	const primaryClassId = useMemo(
		() => [...classes].sort((a, b) => a.order - b.order)[0]?.classId ?? null,
		[classes],
	);

	/**
	 * Opens the "Open <tab> in…" pane picker.
	 *
	 * @param tab - The tab to place.
	 */
	const pickPane = useCallback(
		(tab: TabId) => {
			closePicker.current = popup.open({
				title: `Open ${TAB_LABELS[tab]} in…`,
				testID: "pane-picker",
				onDismiss: () => {
					closePicker.current = null;
				},
				children: (
					<PanePicker
						tab={tab}
						tabs={layout.tabs}
						onPick={(i) => {
							closePicker.current?.();
							layout.placeTab(i, tab);
						}}
					/>
				),
			});
		},
		[popup, layout],
	);

	const autoAdvantage = useSettingsStore((s) => s.settings?.fastRollAutoAdvantage ?? true);
	const setAutoAdvantage = useSettingsStore((s) => s.setFastRollAutoAdvantage);

	/** Opens the theme chooser. */
	const openThemePicker = useCallback(() => {
		popup.open({ title: "Theme", children: <ThemeChoice />, actions: [{ label: "Done" }] });
	}, [popup]);

	/** Shares the character as Dragon Ledger JSON; a failure shows a popup. */
	const exportCharacter = useCallback(() => {
		shareCharacters([characterId], exportTitle(name)).catch(() =>
			popup.open({ title: "Couldn't export", actions: [{ label: "OK" }] }),
		);
	}, [characterId, name, popup]);

	/** Opens the dice roller. */
	const openDice = useCallback(() => openDiceRoller(popup), [popup]);

	const choices = openChoicesFor(savedChoices, classes);
	const canTakeBack = madeChoices(features, classes).length > 0;
	const groups: SheetMenuGroup[] = [
		{
			title: "Rest",
			items: [
				{ label: "Short rest", onPress: () => openRestPopup(popup, RestType.Short), testID: "menu-short-rest" },
				{ label: "Long rest", onPress: () => openRestPopup(popup, RestType.Long), testID: "menu-long-rest" },
			],
		},
		{
			title: "Play",
			items: [
				{
					label: "In combat",
					switchValue: inCombat,
					onPress: () => {
						// Close the menu so the initiative roll (or the sheet) is in view.
						setMenuOpen(false);
						if (inCombat) combat.leave();
						else combat.start();
					},
					testID: "menu-in-combat",
				},
				{ label: "Dice roller", onPress: openDice, testID: "menu-dice" },
				{ label: "Roll history", onPress: () => openRollHistory(popup), testID: "menu-roll-history" },
				{
					label: "Automatic advantage",
					switchValue: autoAdvantage,
					onPress: () => void setAutoAdvantage(!autoAdvantage),
					testID: "menu-auto-advantage",
				},
			],
		},
		{
			title: "Character",
			items: [
				{ label: "Level up", onPress: () => navigation.navigate("LevelUpWizard", { characterId }), testID: "menu-level-up" },
				// Also there with nothing left to make, so one can be brought back or taken back.
				...(choices.open.length || choices.turnedDown.length || canTakeBack
					? [{ label: choices.open.length ? `Choices to make (${choices.open.length})` : canTakeBack ? "Choices to make" : "Choices turned down", onPress: () => navigation.navigate("OpenChoices", { characterId }), testID: "menu-choices" }]
					: []),
				{ label: "Edit character", soon: true },
				{ label: "Export as JSON", onPress: exportCharacter, testID: "menu-export" },
				{ label: "Theme", onPress: openThemePicker, testID: "menu-theme" },
				{ label: "Settings", onPress: () => navigation.navigate("Settings"), testID: "menu-settings" },
			],
		},
		{
			title: "More",
			items: [
				{ label: "Resources", onPress: () => navigation.navigate("Resources"), testID: "menu-resources" },
				{ label: "Companions", onPress: () => navigation.navigate("Companions"), testID: "menu-companions" },
				...(__DEV__
					? [{ label: "Component gallery (dev)", onPress: () => navigation.navigate("ComponentGallery"), testID: "menu-gallery" }]
					: []),
			],
		},
	];

	const names = paneNames(layout.tabs.length);
	const multi = layout.tabs.length > 1;

	return (
		<View style={[styles.screen, { backgroundColor: t.chrome }]} testID="character-sheet">
			<SheetHeader
				name={name}
				level={level}
				primaryClassId={primaryClassId}
				showWordmark={layout.kind !== "phone"}
				// Go back to the existing Home (navigate would push a second one and leave this sheet mounted).
				onHome={() => navigation.popTo("CharacterList")}
				onMenu={() => setMenuOpen(true)}
			/>
			{loaded ? <CombatBar controls={combat} compact={layout.kind === "phone"} popup={popup} /> : null}
			<View style={[styles.panes, { backgroundColor: t.background }]}>
				{layout.tabs.map((tab, i) => {
					const Content = TAB_CONTENT[tab];
					return (
						<Pane
							key={i}
							index={i}
							name={names[i]}
							tab={tab}
							active={i === layout.activePane}
							showPosition={multi}
							onActivate={layout.setActivePane}
							onDropTab={layout.placeTab}
						>
							{loaded ? (
								<Content key={tab} />
							) : (
								<ActivityIndicator style={styles.loading} color={t.accent} testID={`sheet-pane-${i}-loading`} />
							)}
						</Pane>
					);
				})}
				<DiceButton onPress={openDice} />
			</View>
			<SheetTabBar tabs={layout.tabs} activePane={layout.activePane} onOpen={layout.openTab} onPickPane={pickPane} />
			<SheetMenu open={menuOpen} groups={groups} onClose={() => setMenuOpen(false)} />
		</View>
	);
}

/**
 * The Parchment / Grimoire choice in the Theme popup. Reads the theme from the
 * settings store itself, because the popup keeps the element it was opened
 * with: the selection must follow changes made while it is open.
 *
 * Side effect: choosing a theme saves it to app settings.
 *
 * @returns The segmented control.
 */
function ThemeChoice() {
	const themeName = useSettingsStore((s) => s.settings?.theme ?? "parchment");
	const setTheme = useSettingsStore((s) => s.setTheme);
	return (
		<SegmentedControl
			grow
			options={[
				{ value: "parchment", label: "Parchment" },
				{ value: "grimoire", label: "Grimoire" },
			]}
			value={themeName === "grimoire" ? "grimoire" : "parchment"}
			onChange={(value) => void setTheme(value)}
			testID="theme-choice"
		/>
	);
}

const styles = StyleSheet.create({
	screen: { flex: 1 },
	panes: { flex: 1, flexDirection: "row", gap: spacing.md, padding: spacing.md },
	loading: { flex: 1 },
});
