/**
 * Pieces the Inventory pane's boxes and popups share: weight text, saving the
 * inventory, the coin disc, an item row, a section heading and the styles
 * for form fields.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { canCarry, carriedWeight, carryingLimits, pruneLoadouts } from "../../engine/inventory";
import type { CoinKey, InventoryEntry, Loadout, Purse } from "../../types/character";
import type { ContentItem } from "../../types/content";

/**
 * Writes a weight ("5 lb", "0.5 lb").
 *
 * @param pounds - The weight.
 * @returns The text; "—" for nothing.
 */
export function weightText(pounds: number): string {
	if (pounds <= 0) return "—";
	const n = Math.round(pounds * 100) / 100;
	return `${n} lb`;
}

/**
 * Saves a new inventory (and weight sets, if given) on the latest state,
 * taking deleted items out of every weapon set.
 *
 * Side effect: saves the character's state.
 *
 * @param inventory - The new inventory.
 * @param loadouts - New weapon sets; omit to keep the current ones.
 * @returns Resolves when saved.
 */
export async function saveInventory(inventory: InventoryEntry[], loadouts?: Loadout[]): Promise<void> {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	if (!state) return;
	await store.saveState({ ...state, inventory, loadouts: pruneLoadouts(loadouts ?? state.loadouts, inventory) });
}

/**
 * Checks a new inventory against the drag limit, when the over-capacity rule
 * is on. Compares the load before and after, so items going into a Bag of
 * Holding, and changes that lower the load, are allowed.
 *
 * @param inventory - The inventory after the change.
 * @param items - Content rows by id.
 * @param size - The character's size.
 * @param purseAfter - The purse after the change, when it changes too (a purchase); omit to keep the current one.
 * @returns Why it's refused ("Too heavy: …"), or null when it's allowed.
 */
export function dragLimitBlock(
	inventory: InventoryEntry[],
	items: Record<string, ContentItem>,
	size: string | null,
	purseAfter?: Purse,
): string | null {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const scores = store.effectiveScores;
	if (!state || !scores) return null;
	const settings = useSettingsStore.getState().settings;
	const coins = !!settings?.trackCoinWeight;
	const limits = carryingLimits(scores.STR, size, state.numberOverrides);
	const now = carriedWeight(state.inventory, items, coins ? state.money : undefined);
	const adding = carriedWeight(inventory, items, coins ? (purseAfter ?? state.money) : undefined) - now;
	if (canCarry(now, adding, limits, settings?.overCapacityRule ?? true)) return null;
	return `Too heavy: that would take you past your ${limits.drag} lb drag limit.`;
}

/**
 * The latest inventory from the store (not a render-time copy).
 *
 * @returns The inventory, empty with no character.
 */
export function currentInventory(): InventoryEntry[] {
	return useCharacterStore.getState().activeState?.inventory ?? [];
}

/**
 * A metal-colored coin disc with its letters.
 *
 * @param props.coin - The coin.
 * @param props.size - Diameter.
 * @returns The disc.
 */
export function CoinDisc({ coin, size = 44 }: { coin: CoinKey; size?: number }) {
	return (
		<View
			style={[
				styles.disc,
				{ width: size, height: size, borderRadius: size / 2, backgroundColor: FIXED_COLORS.coins[coin] },
			]}
		>
			<Text style={[styles.discText, { fontSize: size * 0.32 }]}>{coin.toUpperCase()}</Text>
		</View>
	);
}

/**
 * One item row: a quantity pill, name and type line, chips, and weight.
 * Tap for details, long press for actions.
 *
 * @param props.name - Item name.
 * @param props.quantity - How many.
 * @param props.sub - The type line, or null.
 * @param props.chips - Chips shown before the weight (WORN, ✦ ATTUNED).
 * @param props.weight - Weight of the stack, in pounds.
 * @param props.onPress - Tap handler.
 * @param props.onLongPress - Long press handler.
 * @param props.testID - Test id; the name gets `-name`.
 * @returns The row.
 */
export function ItemRow({
	name,
	quantity,
	sub,
	chips = [],
	weight,
	onPress,
	onLongPress,
	testID,
}: {
	name: string;
	quantity: number;
	sub: string | null;
	chips?: string[];
	weight: number;
	onPress: () => void;
	onLongPress: () => void;
	testID: string;
}) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			onLongPress={onLongPress}
			longPressLabel="Item actions"
			accessibilityLabel={`${name}, ${quantity}${sub ? `, ${sub}` : ""}${chips.length ? `, ${chips.join(", ")}` : ""}`}
			style={[styles.row, { borderBottomColor: t.border }]}
			testID={testID}
		>
			<View style={[styles.qty, { borderColor: t.accent }]}>
				<Text style={[styles.qtyText, { color: t.accent }]}>{quantity}</Text>
			</View>
			<View style={styles.rowText}>
				<Text style={[styles.name, { color: t.ink }]} testID={`${testID}-name`}>
					{name}
				</Text>
				{sub ? <Text style={[styles.sub, { color: t.muted }]}>{sub}</Text> : null}
			</View>
			{chips.map((c) => (
				<View key={c} style={[styles.chip, { backgroundColor: t.accent }]}>
					<Text style={[styles.chipText, { color: t.surface }]}>{c}</Text>
				</View>
			))}
			<Text style={[styles.weight, { color: t.muted }]}>{weightText(weight)}</Text>
		</Touchable>
	);
}

/**
 * A small heading inside a box ("Worn", "Weapon sets"), with an optional control on the right.
 *
 * @param props.title - The heading.
 * @param props.right - A control on the right, or null.
 * @returns The heading.
 */
export function GroupHeading({ title, right }: { title: string; right?: React.ReactNode }) {
	const t = useTheme();
	return (
		<View style={styles.groupRow}>
			<Text accessibilityRole="header" style={[styles.group, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{title}
			</Text>
			{right ?? null}
		</View>
	);
}

/** Form styles shared by the inventory popups. */
export const formStyles = StyleSheet.create({
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 14, marginTop: 10, marginBottom: 4 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 15, marginTop: 8 },
	preview: { borderRadius: radii.sm, padding: 10, marginTop: 10 },
	previewText: { fontFamily: FONTS.body, fontSize: 16 },
	buttons: { flexDirection: "row", gap: 10, marginTop: 14 },
	line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	lineLabel: { fontFamily: FONTS.body, fontSize: 16 },
	lineValue: { fontFamily: FONTS.bodyBold, fontSize: 16 },
});

const styles = StyleSheet.create({
	disc: { alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "rgba(0,0,0,0.25)" },
	discText: { fontFamily: FONTS.bodyBold, color: "#2B2418" },
	row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 48 },
	qty: { minWidth: 32, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
	qtyText: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	rowText: { flex: 1 },
	name: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	sub: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	chip: { borderRadius: radii.full, paddingHorizontal: 8, paddingVertical: 2 },
	chipText: { fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.5 },
	weight: { fontFamily: FONTS.body, fontSize: 15, minWidth: 44, textAlign: "right" },
	groupRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, marginBottom: 2 },
	group: { fontSize: 17 },
});
