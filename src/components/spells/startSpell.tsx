/**
 * Starting and ending spells on the character (docs/UI_DESIGN.md, "Active
 * spells"): the state changes behind the Cast popup's "On me" switch and the
 * Conditions box, and the chips for what has to be picked first.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Chip } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { addActiveSpell, endActiveSpells, spellDuration } from "../../engine/activeSpells";
import { effectiveMaxHp } from "../../engine/hp";
import { itemFor, itemName } from "../../engine/inventory";
import { isWeapon } from "../../engine/sheetStats";
import { spellChoice, type SpellChoice } from "../../engine/spellEffects";
import { isDead } from "../../engine/vitals";
import { newId } from "../../utils/uuid";
import type { ActiveSpell, CharacterState } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import { recordStateChange } from "../character/stateHistory";

/** How a spell starts on the character. */
export type SpellStart = Pick<ActiveSpell, "castBy" | "castLevel" | "choice" | "concentration">;

/**
 * What has to be picked when a spell starts, with the open character's weapons.
 *
 * @param spell - The spell.
 * @returns The choice, or null when there's nothing to pick.
 */
export function choiceNow(spell: ContentSpell): SpellChoice | null {
	const { activeState, activeItems } = useCharacterStore.getState();
	const weapons = (activeState?.inventory ?? []).flatMap((e) => {
		const item = itemFor(e, activeItems);
		return item && isWeapon(item) ? [{ id: e.id, name: itemName(e, item) }] : [];
	});
	return spellChoice(spell, weapons);
}

/**
 * Starts a spell on the open character. A spell that raises maximum HP (Aid)
 * raises current HP by the same amount, unless the maximum was set by hand.
 *
 * Side effect: keeps the spell's row in the character store, so its effects count as soon as the state is saved.
 *
 * @param state - The state, with any concentration already started. The caller saves the result.
 * @param spell - The spell.
 * @param start - Who cast it, at what level, and what was picked.
 * @returns The state with the spell active.
 */
export function startOnCharacter(state: CharacterState, spell: ContentSpell, start: SpellStart): CharacterState {
	useCharacterStore.setState((s) => ({ activeSpellRows: { ...s.activeSpellRows, [spell.id]: spell } }));
	const { castLevel, choice, concentration } = start;
	const next = addActiveSpell(state, {
		id: newId(),
		spellId: spell.id,
		name: spell.name,
		castBy: start.castBy,
		...(castLevel !== undefined && castLevel > spell.level ? { castLevel } : {}),
		...(choice ? { choice } : {}),
		...(concentration ? { concentration } : {}),
		timeLeft: spellDuration(spell.duration).time,
	});
	const gain = activeNumbersWith(next).computedMaxHp - activeNumbersWith(state).computedMaxHp;
	return gain > 0 && state.maxHpOverride === null && !isDead(state) ? { ...next, currentHp: next.currentHp + gain } : next;
}

/**
 * Saves a change to the active spells and logs it, so it can be undone.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param label - What happened ("Mage Armor ended").
 * @param change - Builds the new state.
 */
function saveSpellChange(label: string, change: (state: CharacterState) => CharacterState): void {
	const store = useCharacterStore.getState();
	const before = store.activeState;
	if (!before) return;
	const changed = change(before);
	if (changed === before) return;
	// Saving lowers current HP to a maximum that came down (Aid ended). Doing it here too puts it in the log, so Undo gives it back.
	const max = effectiveMaxHp(activeNumbersWith(changed).computedMaxHp, changed.maxHpOverride);
	const after = changed.currentHp > max ? { ...changed, currentHp: max } : changed;
	void store.saveState(after);
	void recordStateChange({ rollType: "cast", label, components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null }, before, after);
}

/**
 * Starts a spell on the character without casting it, from the + in the Conditions box.
 * The spell the character is concentrating on counts as their own, so it ends with their concentration.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param spell - The spell.
 * @param picks - Its level and what was picked.
 */
export function startFromPicker(spell: ContentSpell, picks: Pick<SpellStart, "castLevel" | "choice">): void {
	const own = useCharacterStore.getState().activeState?.combat?.concentration?.spellId === spell.id;
	saveSpellChange(`${spell.name} started`, (state) => startOnCharacter(state, spell, { ...picks, castBy: own ? "self" : "other", ...(own ? { concentration: true } : {}) }));
}

/**
 * Ends spells on the character, by hand.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param name - The spell's name, for the log.
 * @param ids - The active spells' ids.
 */
export function endSpells(name: string, ids: readonly string[]): void {
	saveSpellChange(`${name} ended`, (state) => endActiveSpells(state, ids));
}

/**
 * A title with a chip for each option.
 *
 * @param props.title - What is picked ("Damage type").
 * @param props.options - The options.
 * @param props.value - The picked one, or undefined.
 * @param props.onPick - Called with the option tapped.
 * @param props.testID - Test id prefix; each chip gets `${testID}-${value}`.
 * @returns The chips.
 */
export function ChoiceChips({ title, options, value, onPick, testID }: { title: string; options: SpellChoice["options"]; value?: string; onPick: (option: SpellChoice["options"][number]) => void; testID: string }) {
	const t = useTheme();
	return (
		<View testID={testID}>
			<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>{title}</Text>
			<View style={styles.chips}>
				{options.map((o) => (
					<Chip key={o.value} label={o.label} size="md" variant={o.value === value ? "filled" : "outline"} onPress={() => onPick(o)} testID={`${testID}-${o.value}`} />
				))}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	title: { fontSize: 14, marginBottom: 4 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
});
