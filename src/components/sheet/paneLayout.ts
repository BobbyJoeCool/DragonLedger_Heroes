/**
 * Pure pane layout rules for the character sheet (docs/UI_DESIGN.md,
 * "Platforms and pane layout"): how many panes a screen gets, which tab each
 * pane starts with, and how opening or placing a tab rearranges them.
 * No React here, so every rule is unit tested directly.
 */

/** The five sheet tabs. */
export type TabId = "character" | "stats" | "spells" | "inventory" | "notes";

/** Tabs in tab bar order. */
export const TABS: readonly TabId[] = ["character", "stats", "spells", "inventory", "notes"];

/** Display names of the tabs. */
export const TAB_LABELS: Record<TabId, string> = {
	character: "Character",
	stats: "Stats",
	spells: "Spells",
	inventory: "Inventory",
	notes: "Notes",
};

/**
 * Screen layouts. Phones are locked to portrait, so they have one layout;
 * tablets (and desktop windows) get one per orientation.
 */
export type LayoutKind = "tabletLandscape" | "tabletPortrait" | "phone";

/** Shortest window side, in points, from which a screen counts as a tablet. */
export const TABLET_MIN_SIDE = 600;

/** Default tabs per layout, left to right; the length is the pane count. */
export const DEFAULT_PANE_TABS: Record<LayoutKind, readonly TabId[]> = {
	tabletLandscape: ["character", "spells", "stats"],
	tabletPortrait: ["character", "stats"],
	phone: ["character"],
};

/**
 * Picks the layout for a window size.
 *
 * @param width - Window width in points.
 * @param height - Window height in points.
 * @returns The layout kind.
 */
export function layoutKindFor(width: number, height: number): LayoutKind {
	if (Math.min(width, height) < TABLET_MIN_SIDE) return "phone";
	return width > height ? "tabletLandscape" : "tabletPortrait";
}

/**
 * Number of panes in a layout.
 *
 * @param kind - The layout.
 * @returns 1, 2 or 3.
 */
export function paneCount(kind: LayoutKind): number {
	return DEFAULT_PANE_TABS[kind].length;
}

/**
 * Names of the panes, left to right, as the pane picker and title bars show them.
 *
 * @param count - Number of panes.
 * @returns ["Main"], ["Left", "Right"] or ["Left", "Middle", "Right"].
 */
export function paneNames(count: number): string[] {
	if (count <= 1) return ["Main"];
	if (count === 2) return ["Left", "Right"];
	return ["Left", "Middle", "Right"];
}

/**
 * Tells whether a value is a tab id.
 *
 * @param value - Anything.
 * @returns True for one of the five tab ids.
 */
export function isTabId(value: unknown): value is TabId {
	return typeof value === "string" && (TABS as readonly string[]).includes(value);
}

/**
 * Reads a saved layout, falling back to the defaults when it is missing or
 * invalid: wrong length, unknown tabs, or the same tab twice.
 *
 * @param saved - The saved value for this layout (any shape).
 * @param kind - The layout it is for.
 * @returns A valid list of tabs, one per pane.
 */
export function normalizePaneTabs(saved: unknown, kind: LayoutKind): TabId[] {
	const fallback = [...DEFAULT_PANE_TABS[kind]];
	if (!Array.isArray(saved) || saved.length !== fallback.length) return fallback;
	if (!saved.every(isTabId)) return fallback;
	if (new Set(saved).size !== saved.length) return fallback;
	return [...saved];
}

/**
 * Puts a tab in a pane. When the tab is already open in another pane, the two
 * panes swap tabs, so every pane always shows a different tab.
 *
 * @param tabs - Current tabs, one per pane.
 * @param paneIndex - The pane to put the tab in.
 * @param tab - The tab.
 * @returns The new tabs (the same array when nothing changes).
 */
export function placeTab(tabs: readonly TabId[], paneIndex: number, tab: TabId): TabId[] {
	if (paneIndex < 0 || paneIndex >= tabs.length || tabs[paneIndex] === tab) return tabs as TabId[];
	const next = [...tabs];
	const from = next.indexOf(tab);
	if (from >= 0) next[from] = next[paneIndex];
	next[paneIndex] = tab;
	return next;
}

/**
 * Finds which pane a tab is open in.
 *
 * @param tabs - Current tabs, one per pane.
 * @param tab - The tab.
 * @returns The pane index, or -1 when the tab is not open.
 */
export function paneOfTab(tabs: readonly TabId[], tab: TabId): number {
	return tabs.indexOf(tab);
}
