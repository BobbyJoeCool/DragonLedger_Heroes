/**
 * State for the sheet's panes: which tab each pane shows, which pane is
 * active, and saving the layout per character when that setting is on.
 */

import { useCallback, useMemo, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import {
	DEFAULT_PANE_TABS,
	layoutKindFor,
	normalizePaneTabs,
	placeTab as placeTabRule,
	type LayoutKind,
	type TabId,
} from "./paneLayout";

/** What {@link usePaneLayout} returns. */
export interface PaneLayoutState {
	/** The current layout. */
	kind: LayoutKind;
	/** The tab in each pane, left to right. */
	tabs: TabId[];
	/** Index of the active pane. */
	activePane: number;
	/** Makes a pane the active one. */
	setActivePane: (index: number) => void;
	/** Opens a tab in the active pane (swapping if it is open elsewhere). */
	openTab: (tab: TabId) => void;
	/** Opens a tab in a given pane (drag or pane picker) and makes that pane active. */
	placeTab: (paneIndex: number, tab: TabId) => void;
}

/**
 * Tracks the sheet's pane layout for the active character. Each layout
 * (tablet landscape, tablet portrait, phone) keeps its own tabs, so rotating
 * a tablet and back restores the arrangement. With "Remember pane layout" on,
 * the layout starts from and saves to the character's settings; with it off,
 * every visit starts from the defaults.
 *
 * Side effect: when remembering, each change writes the character's settings
 * to the database.
 *
 * @returns The layout state and actions.
 */
export function usePaneLayout(): PaneLayoutState {
	const { width, height } = useWindowDimensions();
	const kind = layoutKindFor(width, height);
	const remember = useSettingsStore((s) => s.settings?.rememberPaneLayout ?? true);
	const saved = useCharacterStore((s) => s.activeSettings.paneLayout);
	const saveSettings = useCharacterStore((s) => s.saveSettings);

	// Changes made this visit, per layout. They win over the saved layout.
	const [session, setSession] = useState<Partial<Record<LayoutKind, TabId[]>>>({});
	const [activeByKind, setActiveByKind] = useState<Partial<Record<LayoutKind, number>>>({});

	const tabs = useMemo(
		() => session[kind] ?? (remember ? normalizePaneTabs(saved?.[kind], kind) : [...DEFAULT_PANE_TABS[kind]]),
		[session, kind, remember, saved],
	);
	const activePane = Math.min(activeByKind[kind] ?? 0, tabs.length - 1);

	const setActivePane = useCallback(
		(index: number) => setActiveByKind((prev) => (prev[kind] === index ? prev : { ...prev, [kind]: index })),
		[kind],
	);

	/**
	 * Stores new tabs for the current layout, and saves them when remembering.
	 *
	 * @param next - The new tabs.
	 */
	const commit = useCallback(
		(next: TabId[]) => {
			if (next === tabs) return;
			setSession((prev) => ({ ...prev, [kind]: next }));
			if (remember) {
				const current = useCharacterStore.getState().activeSettings;
				void saveSettings({ ...current, paneLayout: { ...(current.paneLayout ?? {}), [kind]: next } });
			}
		},
		[tabs, kind, remember, saveSettings],
	);

	const openTab = useCallback((tab: TabId) => commit(placeTabRule(tabs, activePane, tab)), [commit, tabs, activePane]);

	const placeTab = useCallback(
		(paneIndex: number, tab: TabId) => {
			commit(placeTabRule(tabs, paneIndex, tab));
			setActivePane(paneIndex);
		},
		[commit, tabs, setActivePane],
	);

	return { kind, tabs, activePane, setActivePane, openTab, placeTab };
}
