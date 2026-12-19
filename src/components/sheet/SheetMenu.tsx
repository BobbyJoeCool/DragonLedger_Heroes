/**
 * The ☰ sheet menu (docs/UI_DESIGN.md, "Character sheet shell"): a panel that
 * slides in from the right with grouped items. Items whose screens are not
 * built yet are shown dimmed with "Soon", so the menu already has its final
 * shape.
 */

import React, { useEffect } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Touchable } from "../gestures/Touchable";
import { Switch } from "../ui/Switch";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/tokens";

/** Width of the menu panel in points. */
export const SHEET_MENU_WIDTH = 300;

/** One menu row. */
export interface SheetMenuItem {
	/** Row text. */
	label: string;
	/** Tap action; omit (with `soon`) for items not built yet. */
	onPress?: () => void;
	/** Shows a switch instead of a chevron; the row toggles it. */
	switchValue?: boolean;
	/** Marks an item whose screen arrives in a later update: dimmed and inert. */
	soon?: boolean;
	/** Test id for tests and E2E. */
	testID?: string;
}

/** A titled group of rows. */
export interface SheetMenuGroup {
	title: string;
	items: SheetMenuItem[];
}

export interface SheetMenuProps {
	/** Whether the menu is open. */
	open: boolean;
	/** Groups, top to bottom. */
	groups: SheetMenuGroup[];
	/** Closes the menu (backdrop, Android back, or after an item runs). */
	onClose: () => void;
}

/**
 * Draws the sliding sheet menu over the sheet. Stays mounted so it can animate
 * out; hidden from touch and screen readers while closed.
 *
 * Side effect: while open, handles the Android back button to close itself.
 *
 * @param props - See {@link SheetMenuProps}.
 * @returns The menu overlay.
 */
export function SheetMenu({ open, groups, onClose }: SheetMenuProps) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const progress = useSharedValue(open ? 1 : 0);

	useEffect(() => {
		progress.value = withTiming(open ? 1 : 0, { duration: 200 });
	}, [open, progress]);

	useEffect(() => {
		if (!open) return;
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			onClose();
			return true;
		});
		return () => sub.remove();
	}, [open, onClose]);

	const backdrop = useAnimatedStyle(() => ({ opacity: progress.value * 0.45 }));
	const panel = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - progress.value) * SHEET_MENU_WIDTH }] }));

	return (
		<View
			style={StyleSheet.absoluteFill}
			pointerEvents={open ? "auto" : "none"}
			accessibilityElementsHidden={!open}
			importantForAccessibility={open ? "auto" : "no-hide-descendants"}
		>
			<Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdrop]}>
				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={onClose}
					accessibilityRole="button"
					accessibilityLabel="Close menu"
					testID="sheet-menu-backdrop"
				/>
			</Animated.View>
			<Animated.View
				accessibilityViewIsModal={open}
				testID="sheet-menu"
				style={[
					styles.panel,
					{ backgroundColor: t.chrome, paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg },
					panel,
				]}
			>
				<ScrollView contentContainerStyle={styles.content}>
					{groups.map((group) => (
						<View key={group.title} style={styles.group}>
							<Text accessibilityRole="header" style={[styles.groupTitle, { color: t.chromeMuted, fontFamily: t.fontDisplay }]}>
								{group.title}
							</Text>
							{group.items.map((item) => (
								<MenuRow key={item.label} item={item} onClose={onClose} />
							))}
						</View>
					))}
				</ScrollView>
			</Animated.View>
		</View>
	);
}

/**
 * Draws one menu row. Plain rows close the menu and run; switch rows toggle
 * and stay open; "Soon" rows do nothing.
 *
 * @param props.item - The row.
 * @param props.onClose - Closes the menu.
 * @returns The row.
 */
function MenuRow({ item, onClose }: { item: SheetMenuItem; onClose: () => void }) {
	const t = useTheme();
	const isSwitch = item.switchValue !== undefined;
	const color = item.soon ? t.chromeMuted : t.chromeInk;

	/** Runs the row's action, closing the menu first unless it is a switch. */
	const run = () => {
		if (!isSwitch) onClose();
		item.onPress?.();
	};

	return (
		<Touchable
			onPress={item.soon ? undefined : run}
			disabled={item.soon}
			accessibilityRole={isSwitch ? "switch" : "button"}
			accessibilityLabel={item.soon ? `${item.label}, coming soon` : item.label}
			testID={item.testID}
			style={({ pressed }) => [styles.row, { borderBottomColor: t.chromeActive }, pressed && { backgroundColor: t.chromeActive }]}
		>
			<Text style={[styles.rowLabel, { color }]}>{item.label}</Text>
			{item.soon ? (
				<Text style={[styles.soon, { color: t.chromeMuted, borderColor: t.chromeMuted }]}>SOON</Text>
			) : isSwitch ? (
				<Switch value={!!item.switchValue} onValueChange={run} accessibilityLabel={item.label} />
			) : null}
		</Touchable>
	);
}

const styles = StyleSheet.create({
	backdrop: { backgroundColor: "#000" },
	panel: { position: "absolute", top: 0, bottom: 0, right: 0, width: SHEET_MENU_WIDTH },
	content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
	group: { gap: 2 },
	groupTitle: { fontSize: 15, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: spacing.xs },
	row: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		minHeight: 46,
		paddingHorizontal: spacing.sm,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	rowLabel: { fontSize: 17 },
	soon: { fontSize: 10, letterSpacing: 1, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
});
