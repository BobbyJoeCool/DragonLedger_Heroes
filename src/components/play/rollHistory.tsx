/**
 * Roll history (docs/UI_DESIGN.md, "HP, rests, combat and dice"; design 31,
 * panel C), opened from ☰ → Roll history.
 *
 * - The latest rolls and state changes, newest first, with their dice and total.
 * - Filter chips: All, Attacks, Damage, Saves, Checks, HP.
 * - Undo last change: puts back the fields the latest HP change, rest, potion,
 *   hit die, death save, concentration change or cast touched, or a number set by hand, and removes it from
 *   the list. Tapping again steps further back.
 * - Undo level up: shown while the latest level-up can still be undone (no long
 *   rest since); puts the character back to the level before.
 * - Undo last choice: the same for a choice made after its level-up.
 */

import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, Chip, type PopupController } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { damagePartText } from "../../engine/rolls";
import { describePatch, type UndoPatch } from "../../engine/undo";
import type { RollHistoryEntry } from "../../types/character";
import { PopupText } from "../rolls/RollViews";
import { latestUndoable, undoChange } from "../character/stateHistory";
import { getAll } from "../../db/contentDb";
import { latestUndoableLevelUp, undoLevelUp } from "../../data/levelUp";
import { latestUndoableChoice, undoOpenChoice } from "../../data/openChoices";
import type { ContentClass } from "../../types/content";

/** How many entries the list shows. */
const SHOWN = 50;

/** A filter chip. */
export type RollFilter = "all" | "attacks" | "damage" | "saves" | "checks" | "hp";

/** Roll history types in each filter (All shows everything). */
const FILTER_TYPES: Record<Exclude<RollFilter, "all">, string[]> = {
	attacks: ["attack"],
	damage: ["damage"],
	saves: ["savingThrow", "deathSave", "concentration"],
	checks: ["abilityCheck", "skillCheck", "initiative"],
	hp: ["hp", "healing", "hitDie", "rest"],
};

const FILTERS: { key: RollFilter; label: string }[] = [
	{ key: "all", label: "All" },
	{ key: "attacks", label: "Attacks" },
	{ key: "damage", label: "Damage" },
	{ key: "saves", label: "Saves" },
	{ key: "checks", label: "Checks" },
	{ key: "hp", label: "HP" },
];

/** The tag shown on each row, by Roll history type. */
const TYPE_TAGS: Record<string, string> = {
	attack: "Attack",
	damage: "Damage",
	savingThrow: "Save",
	deathSave: "Save",
	concentration: "Save",
	abilityCheck: "Check",
	skillCheck: "Check",
	initiative: "Check",
	hp: "HP",
	healing: "HP",
	hitDie: "HP",
	rest: "Rest",
	cast: "Spell",
	free: "Dice",
	levelUp: "Level",
	choice: "Choice",
	byHand: "By hand",
};

/**
 * Whether an entry shows under a filter.
 *
 * @param entry - The entry.
 * @param filter - The filter.
 * @returns True when it belongs.
 */
export function matchesFilter(entry: Pick<RollHistoryEntry, "rollType">, filter: RollFilter): boolean {
	return filter === "all" || FILTER_TYPES[filter].includes(entry.rollType);
}

/**
 * Describes d20s rolled with advantage or disadvantage, which record both rolls of each die:
 * "1d20 with advantage (4 | 18 → 18)", so the history shows which roll counted.
 *
 * @param component - One component of a logged roll.
 * @param advantage - The roll's advantage state.
 * @returns The text, or null when the component isn't a d20 rolled in pairs.
 */
function advantageDetail(component: RollHistoryEntry["components"][number], advantage: RollHistoryEntry["advantageState"]): string | null {
	const { rolls } = component;
	if (!advantage || !/^\d*d20$/.test(component.formula) || rolls.length % 2) return null;
	const pairs: string[] = [];
	for (let i = 0; i < rolls.length; i += 2) {
		const [a, b] = [rolls[i], rolls[i + 1]];
		pairs.push(`${a} | ${b} → ${advantage === "advantage" ? Math.max(a, b) : Math.min(a, b)}`);
	}
	return `${pairs.length}d20 with ${advantage} (${pairs.join(", ")})`;
}

/**
 * The second line of a row: the dice rolled (with each damage type's total
 * when a roll had several) and what made a save fail by itself, or an HP change.
 *
 * @param entry - The entry.
 * @returns The text, or null when there's nothing to add.
 */
export function rollDetail(entry: RollHistoryEntry): string | null {
	const ctx = entry.context as {
		before?: { currentHp?: number };
		after?: { currentHp?: number };
		crit?: string | null;
		parts?: { damageType: string | null; total: number; from?: string }[];
		fails?: string[];
	} | null;
	// Damage formulas carry their modifier ("1d8 + 3"); keep only the dice, the modifier is added once below.
	const dice = entry.components
		.filter((c) => c.rolls.length)
		.map((c) => advantageDetail(c, entry.advantageState) ?? `${c.formula.match(/\d*d\d+/g)?.join(" + ") ?? c.formula} (${c.rolls.join(", ")})`);
	const mod = (entry.modifiers ?? []).reduce((n, m) => n + m.amount, 0);
	const modText = mod ? ` ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}` : "";
	// The "double" crit rule rolls the dice once and doubles them.
	// Damage of several types: each type's own total too, for resistances ("… · 9 slashing + 4 acid").
	const fails = ctx?.fails?.length ? ` · fails automatically: ${ctx.fails.join(", ")}` : "";
	const byType = ctx?.parts?.length ? ` · ${ctx.parts.map(damagePartText).join(" + ")}` : "";
	if (dice.length) return (ctx?.crit === "double" ? `(${dice.join(" + ")}) × 2${modText}` : `${dice.join(" + ")}${modText}`) + byType + fails;
	if (byType) return byType.slice(3);
	if (typeof ctx?.before?.currentHp === "number" && typeof ctx?.after?.currentHp === "number") {
		return `HP ${ctx.before.currentHp} → ${ctx.after.currentHp}`;
	}
	return null;
}

/**
 * A time as "9:42".
 *
 * @param ms - Milliseconds since the epoch.
 * @returns Hours and minutes.
 */
function clock(ms: number): string {
	const d = new Date(ms);
	return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Opens Roll history.
 *
 * Side effects: opens a popup; reads Roll history; Undo saves the character's state and deletes a row.
 *
 * @param popup - The popup controller.
 */
export function openRollHistory(popup: PopupController): void {
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({ title: "Roll History", subtitle: "Latest rolls", testID: "roll-history", children: <RollHistoryPanel popup={popup} onClose={() => close()} /> });
}

/**
 * Roll history's body.
 *
 * Side effects: reads Roll history; Undo opens a confirm popup, then saves the state and deletes a row.
 *
 * @param props.popup - The popup controller.
 * @param props.onClose - Closes Roll history.
 * @returns The panel.
 */
function RollHistoryPanel({ popup, onClose }: { popup: PopupController; onClose: () => void }) {
	const t = useTheme();
	const characterId = useCharacterStore((s) => s.activeCharacterId);
	const [entries, setEntries] = useState<RollHistoryEntry[] | null>(null);
	const [undoable, setUndoable] = useState<{ entry: RollHistoryEntry; patch: UndoPatch } | null>(null);
	const [levelUp, setLevelUp] = useState<RollHistoryEntry | null>(null);
	const [choice, setChoice] = useState<RollHistoryEntry | null>(null);
	const [filter, setFilter] = useState<RollFilter>("all");

	/**
	 * Reads the list and the latest undoable change again.
	 *
	 * Side effect: reads Roll history.
	 *
	 * @returns Resolves when loaded.
	 */
	const reload = useCallback(async () => {
		if (!characterId) return;
		const [list, latest, level, made] = await Promise.all([
			charDb.getRollHistory(characterId, SHOWN),
			latestUndoable(),
			latestUndoableLevelUp(characterId).catch(() => null),
			latestUndoableChoice(characterId).catch(() => null),
		]);
		setEntries(list);
		setUndoable(latest);
		setLevelUp(level);
		setChoice(made);
	}, [characterId]);

	useEffect(() => {
		void reload();
	}, [reload]);

	/**
	 * Asks before undoing the latest change, naming what comes back.
	 *
	 * Side effects: opens a popup; Undo saves the state, deletes the entry and reloads.
	 */
	const offerUndo = () => {
		if (!undoable) return;
		const { entry, patch } = undoable;
		const fields = describePatch(patch);
		popup.open({
			title: "Undo?",
			subtitle: entry.label,
			testID: "roll-undo-confirm",
			children: <PopupText testID="roll-undo-fields">Puts back {fields.length ? fields.join(", ") : "the change"} as it was before “{entry.label}”.</PopupText>,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{
					label: "Undo",
					onPress: () => {
						void undoChange(entry, patch).then(reload);
					},
				},
			],
		});
	};

	/**
	 * Asks before undoing the latest level-up.
	 *
	 * Side effects: opens a popup; Undo puts the character back a level, deletes the entry and reloads.
	 */
	const offerLevelUndo = () => {
		if (!levelUp || !characterId) return;
		const entry = levelUp;
		popup.open({
			title: "Undo level up?",
			subtitle: entry.label,
			testID: "level-undo-confirm",
			children: (
				<PopupText testID="level-undo-text">
					Takes back the level, its hit points, new spells and choices, also ones made since. Leveling can be undone until the next long rest or level-up.
				</PopupText>
			),
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{
					label: "Undo",
					onPress: () => {
						void (async () => {
							const classes = await getAll<ContentClass>("contentClasses", { withDeleted: true });
							const done = await undoLevelUp(characterId, entry, { classes });
							if (!done) {
								popup.open({
									title: "Can't undo",
									testID: "level-undo-failed",
									children: <PopupText>A long rest or another level-up came after it.</PopupText>,
									actions: [{ label: "OK" }],
								});
							}
							await reload();
						})().catch(() =>
							popup.open({ title: "Couldn't undo", testID: "level-undo-failed", children: <PopupText>Nothing was changed. Try again.</PopupText>, actions: [{ label: "OK" }] }),
						);
					},
				},
			],
		});
	};

	/**
	 * Asks before undoing the latest choice made after its level-up.
	 *
	 * Side effects: opens a popup; Undo takes the choice back, deletes the entry and reloads.
	 */
	const offerChoiceUndo = () => {
		if (!choice || !characterId) return;
		const entry = choice;
		popup.open({
			title: "Undo choice?",
			subtitle: entry.label,
			testID: "choice-undo-confirm",
			children: <PopupText testID="choice-undo-text">Takes back what it added, and the choice is open again.</PopupText>,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{
					label: "Undo",
					onPress: () => {
						void undoOpenChoice(characterId, entry)
							.then((done) => {
								if (!done) popup.open({ title: "Can't undo", testID: "choice-undo-failed", children: <PopupText>A long rest, a level-up or another choice came after it.</PopupText>, actions: [{ label: "OK" }] });
								return reload();
							})
							.catch(() => popup.open({ title: "Couldn't undo", testID: "choice-undo-failed", children: <PopupText>Nothing was changed. Try again.</PopupText>, actions: [{ label: "OK" }] }));
					},
				},
			],
		});
	};

	const shown = (entries ?? []).filter((e) => matchesFilter(e, filter));

	return (
		<View style={styles.panel}>
			<View style={styles.filters}>
				{FILTERS.map((f) => (
					<Chip
						key={f.key}
						label={f.label}
						variant={filter === f.key ? "filled" : "outline"}
						onPress={() => setFilter(f.key)}
						testID={`roll-filter-${f.key}`}
					/>
				))}
			</View>
			<View testID="roll-list">
				{entries === null ? null : shown.length === 0 ? (
					<PopupText testID="roll-history-empty">{entries.length ? "No rolls of this kind yet." : "No rolls yet."}</PopupText>
				) : (
					shown.map((e) => {
						const detail = rollDetail(e);
						return (
							<View key={e.id} style={[styles.row, { borderBottomColor: t.border }]} testID={`roll-row-${e.id}`}>
								<Text style={[styles.time, { color: t.muted }]}>{clock(e.createdAt)}</Text>
								<View style={styles.grow}>
									<Text style={[styles.label, { color: t.ink }]}>{e.label}</Text>
									{detail ? <Text style={[styles.detail, { color: t.muted }]}>{detail}</Text> : null}
								</View>
								{TYPE_TAGS[e.rollType] ? <Chip label={TYPE_TAGS[e.rollType]} size="sm" /> : null}
								<Text style={[styles.total, { color: t.accent, fontFamily: t.fontDisplay }]}>{e.grandTotal ?? ""}</Text>
							</View>
						);
					})
				)}
			</View>
			{choice ? <Button label="Undo last choice" variant="secondary" onPress={offerChoiceUndo} testID="roll-undo-choice" /> : null}
			{levelUp ? <Button label="Undo level up" variant="secondary" onPress={offerLevelUndo} testID="roll-undo-level" /> : null}
			<View style={styles.buttons}>
				<Button label="Undo last change" variant="secondary" grow disabled={!undoable} onPress={offerUndo} testID="roll-undo" />
				<Button label="Close" grow onPress={onClose} testID="roll-history-done" />
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	panel: { gap: 10 },
	filters: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
	time: { fontFamily: FONTS.body, fontSize: 13, width: 40 },
	grow: { flex: 1 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	detail: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	total: { fontSize: 22, minWidth: 36, textAlign: "right" },
	buttons: { flexDirection: "row", gap: 10, marginTop: 4 },
});
