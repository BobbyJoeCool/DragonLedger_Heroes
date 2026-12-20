/**
 * The Inventory pane's Money box: coin discs for the coins in use, the total
 * in gold, and − Spend / + Add. Tapping a coin or a button opens Add/Spend:
 * an Add | Spend switch, a field per coin, a preview of the change made and
 * the purse after, and an optional note. Every add or spend goes to the money log.
 */

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, SegmentedControl, SubBox, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import {
	addCoins,
	coinsText,
	EMPTY_PURSE,
	enabledCoins,
	goldText,
	normalizePurse,
	spendCoins,
	type MoneySettings,
} from "../../engine/money";
import type { CoinKey, Purse } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { CoinDisc, dragLimitBlock, formStyles } from "./inventoryShared";

/** Add or Spend. */
type MoneyMode = "add" | "spend";

/**
 * The money settings in effect (defaults until settings load).
 *
 * @returns The settings.
 */
export function useMoneySettings(): MoneySettings {
	const s = useSettingsStore((st) => st.settings);
	return {
		coinHandling: s?.coinHandling ?? "lowest",
		usePlatinum: s?.usePlatinum ?? true,
		useElectrum: s?.useElectrum ?? false,
	};
}

/**
 * Renders the Money box.
 *
 * @param props.items - Content rows by id (for the load when coins have weight).
 * @param props.size - The character's size (for the drag limit).
 * @returns The box, or null with no character.
 */
export function MoneyBox({ items, size }: { items: Record<string, ContentItem>; size: string | null }) {
	const t = useTheme();
	const popup = usePopup();
	const money = useCharacterStore((s) => s.activeState?.money);
	const settings = useMoneySettings();
	if (!money) return null;
	const purse = normalizePurse(money, { ...settings, coinHandling: "keep" });
	const coins = enabledCoins(settings);
	return (
		<SubBox label="Money" testID="money-box">
			<View style={styles.coins}>
				{coins.map((c) => (
					<Touchable
						key={c}
						onPress={() => openMoneyPopup(popup, "add", settings, items, size)}
						accessibilityLabel={`${purse[c]} ${c}`}
						style={styles.coin}
						testID={`money-coin-${c}`}
					>
						<CoinDisc coin={c} />
						<Text style={[styles.count, { color: t.ink }]} testID={`money-count-${c}`}>
							{purse[c]}
						</Text>
					</Touchable>
				))}
			</View>
			<View style={styles.bottom}>
				<Text style={[styles.total, { color: t.muted }]} testID="money-total">
					≈ {goldText(purse)} in all
				</Text>
				<View style={styles.buttons}>
					<Button label="− Spend" size="sm" variant="secondary" onPress={() => openMoneyPopup(popup, "spend", settings, items, size)} testID="money-spend" />
					<Button label="+ Add" size="sm" onPress={() => openMoneyPopup(popup, "add", settings, items, size)} testID="money-add" />
				</View>
			</View>
		</SubBox>
	);
}

/**
 * Opens Add/Spend money.
 *
 * Side effects: opens a popup; confirming saves the purse and writes the money log.
 *
 * @param popup - The popup controller.
 * @param mode - The side to open on.
 * @param settings - Money settings.
 * @param items - Content rows by id (for the load when coins have weight).
 * @param size - The character's size (for the drag limit).
 */
export function openMoneyPopup(
	popup: PopupController,
	mode: MoneyMode,
	settings: MoneySettings,
	items: Record<string, ContentItem>,
	size: string | null,
): void {
	let close = () => {};
	close = popup.open({
		title: mode === "add" ? "Add money" : "Spend money",
		subtitle: "Money",
		testID: "money-popup",
		children: <MoneyPanel initialMode={mode} settings={settings} items={items} size={size} onDone={() => close()} />,
	});
}

/**
 * The Add/Spend popup's body: switch, coin fields, preview, note and buttons.
 *
 * Side effect: confirming saves the purse and writes the money log, unless
 * the coins' weight would pass the drag limit (then it says so instead).
 *
 * @param props.initialMode - Add or Spend to start.
 * @param props.settings - Money settings.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size.
 * @param props.onDone - Closes the popup.
 * @returns The panel.
 */
function MoneyPanel({
	initialMode,
	settings,
	items,
	size,
	onDone,
}: {
	initialMode: MoneyMode;
	settings: MoneySettings;
	items: Record<string, ContentItem>;
	size: string | null;
	onDone: () => void;
}) {
	const t = useTheme();
	const money = useCharacterStore((s) => s.activeState?.money ?? EMPTY_PURSE);
	const saveMoneyChange = useCharacterStore((s) => s.saveMoneyChange);
	const [mode, setMode] = useState<MoneyMode>(initialMode);
	const [fields, setFields] = useState<Record<CoinKey, string>>({ pp: "", gp: "", ep: "", sp: "", cp: "" });
	const [note, setNote] = useState("");
	const [heavy, setHeavy] = useState<string | null>(null);
	const coins = enabledCoins(settings);
	const entered: Purse = { ...EMPTY_PURSE };
	for (const c of coins) entered[c] = Math.max(0, Math.floor(Number(fields[c]) || 0));
	const empty = coins.every((c) => entered[c] === 0);
	const change = mode === "add" ? addCoins(money, entered, settings) : spendCoins(money, entered, settings);

	/**
	 * Saves the add or spend and closes the popup.
	 *
	 * Side effects: saves the purse and writes the money log.
	 */
	const confirm = () => {
		const state = useCharacterStore.getState().activeState;
		if (!state || empty || !change.ok) return;
		const blocked = dragLimitBlock(state.inventory, items, size, change.after);
		setHeavy(blocked);
		if (blocked) return;
		void saveMoneyChange({ ...state, money: change.after }, { kind: mode, coins: entered, note: note.trim() || null });
		onDone();
	};

	return (
		<View testID="money-panel">
			<SegmentedControl
				options={[
					{ value: "add", label: "Add" },
					{ value: "spend", label: "Spend" },
				]}
				value={mode}
				onChange={setMode}
				grow
				testID="money-mode"
			/>
			<View style={styles.fields}>
				{coins.map((c) => (
					<View key={c} style={styles.field}>
						<CoinDisc coin={c} size={32} />
						<TextInput
							value={fields[c]}
							onChangeText={(v) => setFields({ ...fields, [c]: v.replace(/[^0-9]/g, "") })}
							keyboardType="number-pad"
							accessibilityLabel={`${c} to ${mode}`}
							style={[formStyles.input, styles.coinInput, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
							testID={`money-field-${c}`}
						/>
					</View>
				))}
			</View>
			{heavy ? (
				<Text style={[formStyles.note, { color: t.danger }]} testID="money-heavy">
					{heavy}
				</Text>
			) : null}
			<View style={[formStyles.preview, { backgroundColor: t.surface }]} testID="money-preview">
				<Text style={[formStyles.previewText, { color: t.ink }]}>{previewText(mode, entered, empty, change)}</Text>
				<Text style={[formStyles.previewText, { color: t.ink }]}>
					<Text style={{ fontFamily: FONTS.bodyBold }}>After: </Text>
					{coinsText(change.ok ? change.after : money, " · ")}
				</Text>
			</View>
			<TextInput
				value={note}
				onChangeText={setNote}
				placeholder="Note (optional)"
				placeholderTextColor={t.muted}
				accessibilityLabel="Note"
				style={[formStyles.input, { marginTop: 10, borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				testID="money-note"
			/>
			<View style={formStyles.buttons}>
				<View style={styles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onDone} testID="money-cancel" />
				</View>
				<View style={styles.flex}>
					<Button
						label={mode === "add" ? "Add" : "Spend"}
						onPress={confirm}
						disabled={empty || !change.ok}
						testID="money-confirm"
					/>
				</View>
			</View>
		</View>
	);
}

/**
 * The preview's first line.
 *
 * @param mode - Add or Spend.
 * @param entered - Coins entered.
 * @param empty - Nothing entered.
 * @param change - The computed change.
 * @returns "Pays 12 gp 5 sp. Breaks 1 pp into 10 gp to make change.", "Adds 5 gp.", or a prompt.
 */
function previewText(mode: MoneyMode, entered: Purse, empty: boolean, change: ReturnType<typeof spendCoins>): string {
	if (empty) return mode === "add" ? "Enter the coins to add." : "Enter the coins to pay.";
	if (mode === "add") return `Adds ${coinsText(entered)}.`;
	if (!change.ok) return `Not enough money to pay ${coinsText(entered)}.`;
	const breaks = change.breaks.length ? ` Breaks ${change.breaks.join(" and ")} to make change.` : "";
	return `Pays ${coinsText(entered)}.${breaks}`;
}

const styles = StyleSheet.create({
	coins: { flexDirection: "row", justifyContent: "space-around", paddingTop: 6 },
	coin: { alignItems: "center", minWidth: 56, minHeight: 44 },
	count: { fontFamily: FONTS.bodyBold, fontSize: 22, marginTop: 2 },
	bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8, flexWrap: "wrap", gap: 8 },
	total: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	buttons: { flexDirection: "row", gap: 8 },
	fields: { flexDirection: "row", justifyContent: "space-around", marginTop: 12 },
	field: { alignItems: "center", gap: 6 },
	coinInput: { width: 64, textAlign: "center" },
	flex: { flex: 1 },
});
