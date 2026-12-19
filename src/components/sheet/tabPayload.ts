/** The drag payload for a tab dragged from the tab bar onto a pane. */

import { isTabId, type TabId } from "./paneLayout";

/** A tab being dragged. */
export interface TabDragPayload {
	kind: "tab";
	tab: TabId;
}

/**
 * Tells whether a drag payload is a tab (and not, say, an inventory item).
 *
 * @param payload - Anything being dragged.
 * @returns True for a {@link TabDragPayload}.
 */
export function isTabPayload(payload: unknown): payload is TabDragPayload {
	return (
		typeof payload === "object" &&
		payload !== null &&
		(payload as { kind?: unknown }).kind === "tab" &&
		isTabId((payload as { tab?: unknown }).tab)
	);
}
