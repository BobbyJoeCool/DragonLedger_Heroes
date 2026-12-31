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
import { activeSpellName, activeSpellsOf, addActiveSpell, endActiveSpells, spellDuration } from "../../engine/activeSpells";
import { isMagicItem } from "../../engine/compendium";
import { effectiveMaxHp } from "../../engine/hp";
import { itemFor, itemName } from "../../engine/inventory";
import { isWeapon } from "../../engine/sheetStats";
import { spellChoice, type SpellChoice } from "../../engine/spellEffects";
import { isDead } from "../../engine/vitals";
import { newId } from "../../utils/uuid";
import { endTurn, type EndTurnOutcome } from "../../engine/combatTurn";
import type { ActiveSpell, CharacterState } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import { recordStateChange } from "../character/stateHistory";

/** How a spell starts on the character. */
export type SpellStart = Pick<ActiveSpell, "castBy" | "castLevel" | "choice" | "concentration">;

/**
 * What has to be picked when a spell starts, with the open character's weapons.
 * Magic weapons aren't offered: the spell that asks for one (Magic Weapon) needs a nonmagical weapon.
 *
 * @param spell - The spell.
 * @returns The choice, or null when there's nothing to pick.
 */
export function choiceNow(spell: ContentSpell): SpellChoice | null {
	const { activeState, activeItems } = useCharacterStore.getState();
	const weapons = (activeState?.inventory ?? []).flatMap((e) => {
		const item = itemFor(e, activeItems);
		return item && isWeapon(item) && !isMagicItem(item) ? [{ id: e.id, name: itemName(e, item) }] : [];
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
	const after = withinMaxHp(changed);
	void store.saveState(after);
	void logSpellChange(label, before, after);
}

/**
 * A state with current HP no higher than its maximum, for when the active spells changed.
 * Aid's hit points go this way when it ends: the maximum comes down, and current HP only
 * when it's above that, as the rules are usually read.
 *
 * Saving does the same. Doing it before puts it in the log, so Undo gives it back.
 *
 * @param state - The state.
 * @returns The state (the same object when nothing is lowered).
 */
function withinMaxHp(state: CharacterState): CharacterState {
	const max = effectiveMaxHp(activeNumbersWith(state).computedMaxHp, state.maxHpOverride);
	return state.currentHp > max ? { ...state, currentHp: max } : state;
}

/**
 * Logs a change to the active spells, so it can be undone.
 *
 * Side effect: adds a Roll history row.
 *
 * @param label - What happened.
 * @param before - The state before it.
 * @param after - The state after it.
 * @returns Resolves when saved.
 */
function logSpellChange(label: string, before: CharacterState, after: CharacterState): Promise<void> {
	return recordStateChange({ rollType: "cast", label, components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null }, before, after);
}

/**
 * Ends the turn, with current HP no higher than a maximum that came down with a spell.
 *
 * @param state - The state, in combat.
 * @returns What ending the turn did.
 */
export function endTurnWithSpells(state: CharacterState): EndTurnOutcome {
	const turn = endTurn(state);
	return turn.endedSpells.length ? { ...turn, state: withinMaxHp(turn.state) } : turn;
}

/**
 * Logs the spells that ran out at the end of a turn. Undo brings those back, with
 * the round they had left, but doesn't go back a turn.
 *
 * Side effect: adds a Roll history row.
 *
 * @param before - The state before the turn ended.
 * @param turn - What ending it did.
 * @returns Resolves when saved.
 */
export function logEndedSpells(before: CharacterState, { state, endedSpells }: EndTurnOutcome): Promise<void> {
	const back: CharacterState = {
		...state,
		currentHp: before.currentHp,
		activeSpells: [...state.activeSpells, ...endedSpells],
		combat: { ...state.combat, concentration: before.combat?.concentration ?? null },
	};
	return logSpellChange(`${endedSpells.map(activeSpellName).join(", ")} ended`, back, state);
}

/**
 * Whether a spell added from the + can be the character's own: they're concentrating
 * on it and it isn't on them yet. It can also be someone else's casting, so the player says which.
 *
 * @param spell - The spell.
 * @returns True when it can be either.
 */
export function mayBeOwn(spell: Pick<ContentSpell, "id">): boolean {
	const state = useCharacterStore.getState().activeState;
	return state?.combat?.concentration?.spellId === spell.id && !activeSpellsOf(state).some((s) => s.concentration);
}

/**
 * Starts a spell on the character without casting it, from the + in the Conditions box.
 * It's someone else's unless the player said otherwise; the character's own ends with their concentration.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param spell - The spell.
 * @param picks - Its level, what was picked, and who cast it when that was asked ({@link mayBeOwn}).
 */
export function startFromPicker(spell: ContentSpell, picks: Pick<SpellStart, "castLevel" | "choice"> & Partial<Pick<SpellStart, "castBy">>): void {
	const castBy = picks.castBy ?? "other";
	saveSpellChange(`${spell.name} started`, (state) => startOnCharacter(state, spell, { ...picks, castBy, ...(castBy === "self" ? { concentration: true } : {}) }));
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
