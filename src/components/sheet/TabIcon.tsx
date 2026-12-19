/** Icons for the five sheet tabs, drawn from the app's menu icon set. */

import React from "react";
import { Icon } from "../icons/Icon";
import type { TabId } from "./paneLayout";

const TAB_ICON_NAMES: Record<TabId, string> = {
	character: "character-list",
	stats: "dice-roller",
	spells: "spells",
	inventory: "inventory",
	notes: "edit",
};

/**
 * Draws a tab's icon.
 *
 * @param props.tab - The tab.
 * @param props.size - Size in points (default 22).
 * @param props.color - Icon color.
 * @returns The icon.
 */
export function TabIcon({ tab, size = 22, color }: { tab: TabId; size?: number; color: string }) {
	return <Icon category="menu" name={TAB_ICON_NAMES[tab]} size={size} color={color} />;
}
