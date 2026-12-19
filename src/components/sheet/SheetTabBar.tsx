/**
 * The sheet's one bottom tab bar (docs/UI_DESIGN.md, "Platforms and pane
 * layout"). Tap a tab to open it in the active pane, drag it onto a pane, or
 * long press it to pick a pane. Markers under each tab show where it is open.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Draggable } from "../gestures/Draggable";
import { Touchable } from "../gestures/Touchable";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";
import { PaneMarkers } from "./PaneMarkers";
import { TAB_LABELS, TABS, paneNames, paneOfTab, type TabId } from "./paneLayout";
import { TabIcon } from "./TabIcon";
import type { TabDragPayload } from "./tabPayload";

export interface SheetTabBarProps {
	/** The tab in each pane, left to right. */
	tabs: TabId[];
	/** Index of the active pane. */
	activePane: number;
	/** Tap: open the tab in the active pane. */
	onOpen: (tab: TabId) => void;
	/** Long press: ask which pane to open the tab in. */
	onPickPane: (tab: TabId) => void;
}

/**
 * Draws the tab bar.
 *
 * @param props - See {@link SheetTabBarProps}.
 * @returns The tab bar.
 */
export function SheetTabBar({ tabs, activePane, onOpen, onPickPane }: SheetTabBarProps) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const names = paneNames(tabs.length);

	return (
		<View
			accessibilityRole="tablist"
			style={[styles.bar, { backgroundColor: t.chrome, paddingBottom: Math.max(insets.bottom, spacing.sm) }]}
			testID="sheet-tab-bar"
		>
			{TABS.map((tab) => {
				const pane = paneOfTab(tabs, tab);
				const inActive = pane === activePane;
				const color = pane >= 0 ? t.chromeInk : t.chromeMuted;
				const where = pane >= 0 ? (tabs.length > 1 ? `, open in ${names[pane]} pane` : ", open") : "";
				const payload: TabDragPayload = { kind: "tab", tab };
				return (
					<Draggable key={tab} payload={payload} style={styles.slot} disabled={tabs.length < 2}>
						<Touchable
							onPress={() => onOpen(tab)}
							onLongPress={tabs.length > 1 ? () => onPickPane(tab) : undefined}
							longPressLabel="Choose pane"
							accessibilityRole="tab"
							accessibilityLabel={`${TAB_LABELS[tab]}${where}`}
							testID={`sheet-tab-${tab}`}
							style={[styles.tab, inActive && { backgroundColor: t.chromeActive }]}
						>
							<TabIcon tab={tab} color={color} />
							<Text style={[styles.label, { color }]} numberOfLines={1}>
								{TAB_LABELS[tab]}
							</Text>
							<PaneMarkers count={tabs.length} filled={pane} color={color} />
						</Touchable>
					</Draggable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	bar: { flexDirection: "row", paddingTop: spacing.xs },
	slot: { flex: 1 },
	tab: { alignItems: "center", gap: 3, paddingVertical: spacing.xs, borderRadius: 6 },
	label: { fontSize: 13 },
});
