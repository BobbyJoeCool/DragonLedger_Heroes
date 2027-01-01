/**
 * Concentration on the sheet (docs/UI_DESIGN.md, "HP, rests, combat and
 * dice"; design 31, panel D):
 *
 * - The Concentration check that opens by itself after damage while
 *   concentrating: the DC (10 or half the damage), the Constitution save's
 *   breakdown, Roll save and Drop concentration. A failed save ends it.
 * - The "Concentrating: Bless ✕" chip shown in the Conditions box, with the time left when the spell is active on the character.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Chip, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { describeAdvantage, describeBonusDice, exhaustionParts, rollBonusDice, rollD20Test, type BonusPart } from "../../engine/rolls";
import { saveBreakdown, withContentProficiencies } from "../../engine/skills";
import type { ContentClass } from "../../types/content";
import { activeSpellName, timeLabel } from "../../engine/activeSpells";
import { dropConcentration, EMPTY_COMBAT } from "../../engine/vitals";
import { advantageAhead, autoNow, ownAdvantage, ownDice } from "../rolls/useRoller";
import { BreakdownTable, D20ResultView, PopupText } from "../rolls/RollViews";
import { openSource } from "../notes/sourcePopups";
import { recordStateChange } from "./stateHistory";

/**
 * The Constitution save's parts for the active character (with the first class's save
 * proficiencies, as the Stats pane counts them), plus any Exhaustion penalty.
 *
 * @param classes - Class content rows by id.
 * @returns The parts, or null with no character.
 */
function conSaveParts(classes: Record<string, ContentClass>): BonusPart[] | null {
	const s = useCharacterStore.getState();
	if (!s.activeState || !s.effectiveScores || !s.resolvedEffects) return null;
	const firstId = [...s.activeClasses].sort((a, b) => a.order - b.order)[0]?.classId;
	const effects = withContentProficiencies(s.resolvedEffects, firstId ? classes[firstId] ?? null : null, null);
	const save = saveBreakdown("CON", s.effectiveScores, s.characterLevel, effects);
	return [...save.parts, ...exhaustionParts(s.activeState.exhaustionLevel, save.worked !== undefined)];
}

/**
 * Opens the Concentration check after damage.
 *
 * Side effects: opens a popup; Roll save and Drop concentration save the character's state
 * (when concentration ends) and add a Roll history row.
 *
 * @param popup - The popup controller.
 * @param dc - The save DC.
 * @param damage - The damage taken (for the subtitle).
 * @param classes - Class content rows by id (for the CON save proficiency).
 */
export function openConcentrationCheck(popup: PopupController, dc: number, damage: number, classes: Record<string, ContentClass>): void {
	const spell = useCharacterStore.getState().activeState?.combat?.concentration;
	if (!spell || !conSaveParts(classes)) return;
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: "Concentration check",
		subtitle: `${spell.name} · you took ${damage} damage`,
		testID: "concentration-check",
		children: (
			<View>
				<BreakdownTable
					parts={[{ label: "DC (10 or half the damage)", amount: dc }]}
					totalLabel="Save DC"
					total={dc}
					unsigned
					testID="concentration-dc"
				/>
				<SaveBonus popup={popup} classes={classes} />
			</View>
		),
		actions: [
			{
				label: "Roll save",
				closes: false,
				onPress: () => {
					close();
					rollConcentrationSave(popup, dc, classes);
				},
			},
			{
				label: "Drop concentration",
				variant: "secondary",
				onPress: () => endConcentration("Dropped concentration"),
			},
		],
	});
}

/** The save to keep concentrating. Only what always counts for it matters: it isn't made against anything. */
const CON_SAVE = { kind: "save", ability: "CON", concentration: true } as const;

/**
 * The Constitution save's bonus, up to date: a line opens its source on top of the check, where it can change the bonus.
 *
 * @param props.popup - The popup controller.
 * @param props.classes - Class content rows by id.
 * @returns The breakdown, the dice rolled along and the advantage that counts.
 */
function SaveBonus({ popup, classes }: { popup: PopupController; classes: Record<string, ContentClass> }) {
	// Read again whenever the numbers or the state change.
	useCharacterStore((s) => s.resolvedEffects);
	useCharacterStore((s) => s.activeState);
	const parts = conSaveParts(classes) ?? [];
	const dice = describeBonusDice(ownDice("save"));
	const ahead = advantageAhead({ ...ownAdvantage(CON_SAVE), situations: [] }, autoNow());
	return (
		<>
			<BreakdownTable parts={parts} totalLabel="Total bonus" total={parts.reduce((n, p) => n + p.amount, 0)} onSource={(s) => openSource(popup, s, { over: true })} testID="concentration-bonus" />
			{dice ? <PopupText testID="concentration-dice-note">{dice}</PopupText> : null}
			{ahead.map((line) => (
				<PopupText key={line} testID="concentration-advantage-note">
					{line}
				</PopupText>
			))}
		</>
	);
}

/**
 * Ends concentration and logs why.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param label - What happened ("Dropped concentration").
 */
export function endConcentration(label: string): void {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const spell = state?.combat?.concentration;
	if (!state || !spell) return;
	const next = dropConcentration(state);
	void store.saveState(next);
	void recordStateChange(
		{
			rollType: "concentration",
			label: `${label} (${spell.name})`,
			components: [],
			grandTotal: null,
			advantageState: null,
			rawD20Rolls: null,
			modifiers: null,
		},
		state,
		next,
	);
}

/**
 * Rolls the concentration save and shows the result; a failure ends concentration.
 *
 * Side effects: adds a Roll history row; on a failure saves the character's state; opens a popup.
 *
 * @param popup - The popup controller.
 * @param dc - The save DC.
 * @param classes - Class content rows by id (for the CON save proficiency).
 */
function rollConcentrationSave(popup: PopupController, dc: number, classes: Record<string, ContentClass>): void {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const spell = state?.combat?.concentration;
	const parts = conSaveParts(classes);
	if (!state || !spell || !parts) return;
	const { always, fails } = ownAdvantage(CON_SAVE);
	const sources = autoNow() ? always : [];
	const bonuses = [...parts, ...rollBonusDice(ownDice("save"))];
	const result = rollD20Test(bonuses, null, sources);
	const kept = !fails.length && result.total >= dc;
	const next = kept ? state : dropConcentration(state);
	if (!kept) void store.saveState(next);
	void recordStateChange(
		{
			rollType: "concentration",
			label: `Concentration (${spell.name}) ${kept ? "kept" : "lost"}`,
			components: [{ label: "d20", formula: result.dice.length > 1 ? "2d20" : "1d20", rolls: result.dice, subtotal: result.natural }],
			grandTotal: result.total,
			advantageState: result.advantage,
			rawD20Rolls: result.dice,
			modifiers: bonuses,
			context: { dc, kept, ...(fails.length ? { fails } : {}) },
		},
		state,
		next,
	);
	popup.open({
		title: "Concentration save",
		subtitle: `${spell.name} · DC ${dc}`,
		testID: "concentration-result",
		children: (
			<View>
				<D20ResultView result={result} reason={describeAdvantage(sources)} fails={fails} testID="concentration" />
				<PopupText testID="concentration-outcome">
					{kept ? `Concentration on ${spell.name} holds.` : `Concentration on ${spell.name} ends.`}
				</PopupText>
			</View>
		),
		actions: [{ label: "Done", variant: "secondary" }],
	});
}

/**
 * The "Concentrating: Bless ✕" chip for the Conditions box: tap ✕ to drop it, long press for the spell.
 *
 * @param props.onShowSpell - Opens the spell's card (long press), or undefined.
 * @returns The chip, or nothing when not concentrating.
 */
export function ConcentrationChip({ onShowSpell }: { onShowSpell?: (spellId: string) => void }) {
	const t = useTheme();
	const spell = useCharacterStore((s) => (s.activeState?.combat ?? EMPTY_COMBAT).concentration);
	const active = useCharacterStore((s) => s.activeState?.activeSpells?.find((a) => a.concentration));
	if (!spell) return null;
	const time = active ? timeLabel(active.timeLeft) : null;
	return (
		<View style={[styles.chip, { borderColor: t.accent }]} testID="concentration-chip">
			<Touchable
				onLongPress={onShowSpell ? () => onShowSpell(spell.spellId) : undefined}
				longPressLabel="Show the spell"
				accessibilityLabel={`Concentrating on ${spell.name}${time ? `, ${time} left` : ""}`}
				testID="concentration-chip-label"
			>
				<Text style={[styles.text, { color: t.ink }]}>
					⟳ Concentrating: <Text style={styles.bold}>{active ? activeSpellName(active) : spell.name}</Text>
					{time ? ` · ${time}` : ""}
				</Text>
			</Touchable>
			<Chip label="✕" size="sm" variant="muted" onPress={() => endConcentration("Dropped concentration")} testID="concentration-drop" />
		</View>
	);
}

const styles = StyleSheet.create({
	chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1.5, borderStyle: "dashed", borderRadius: 999, paddingLeft: 12, paddingRight: 4, paddingVertical: 2 },
	text: { fontFamily: FONTS.body, fontSize: 16 },
	bold: { fontFamily: FONTS.bodyBold },
});
