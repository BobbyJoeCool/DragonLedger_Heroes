/**
 * One sheet pane: a title bar naming its tab and position, and the tab's
 * content below, scrolling on its own. Touching anywhere in a pane makes it
 * the active one (accent outline and filled title bar). Each pane is also a
 * drop zone for tabs dragged from the tab bar.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { DropZone } from "../gestures/DragProvider";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";
import { TAB_LABELS, type TabId } from "./paneLayout";
import { TabIcon } from "./TabIcon";
import { isTabPayload, type TabDragPayload } from "./tabPayload";

export interface PaneProps {
	/** Pane position, left to right. */
	index: number;
	/** Pane name ("Left", "Middle", "Right", or "Main" on a phone). */
	name: string;
	/** The tab shown. */
	tab: TabId;
	/** Whether this is the active pane. */
	active: boolean;
	/** Shows the title bar's position or "Active" label (hidden with one pane). */
	showPosition: boolean;
	/** Makes this pane active. */
	onActivate: (index: number) => void;
	/** Opens a dropped tab here. */
	onDropTab: (index: number, tab: TabId) => void;
	/** The tab's content. */
	children: React.ReactNode;
}

/**
 * Draws a pane.
 *
 * @param props - See {@link PaneProps}.
 * @returns The pane.
 */
export function Pane({ index, name, tab, active, showPosition, onActivate, onDropTab, children }: PaneProps) {
	const t = useTheme();
	return (
		<DropZone<TabDragPayload>
			id={`pane-${index}`}
			accepts={isTabPayload}
			onDrop={(payload) => onDropTab(index, payload.tab)}
			style={styles.zone}
			testID={`sheet-pane-${index}`}
		>
			{(isOver) => (
				<View
					// Capture-free: content still gets its own touches.
					onTouchStart={() => onActivate(index)}
					accessibilityLabel={`${name} pane, ${TAB_LABELS[tab]}${active ? ", active" : ""}`}
					style={[
						styles.pane,
						{
							backgroundColor: t.background,
							borderColor: active || isOver ? t.accent : t.border,
							borderWidth: active || isOver ? 3 : 1,
						},
					]}
				>
					<View style={[styles.title, { backgroundColor: active ? t.accent : t.card }]} testID={`sheet-pane-${index}-title`}>
						<TabIcon tab={tab} size={20} color={active ? t.surface : t.ink} />
						<Text style={[styles.titleText, { color: active ? t.surface : t.ink }]}>{TAB_LABELS[tab]}</Text>
						{showPosition ? (
							<Text style={[styles.position, { color: active ? t.surface : t.muted }]}>
								{(isOver ? "Open here" : active ? "Active" : name).toUpperCase()}
							</Text>
						) : null}
					</View>
					<View style={styles.body}>{children}</View>
				</View>
			)}
		</DropZone>
	);
}

const styles = StyleSheet.create({
	zone: { flex: 1 },
	pane: { flex: 1, borderRadius: 8, overflow: "hidden" },
	title: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
	titleText: { fontSize: 18, flex: 1 },
	position: { fontSize: 12, letterSpacing: 1.5 },
	body: { flex: 1 },
});
