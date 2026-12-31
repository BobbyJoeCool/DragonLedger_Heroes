/**
 * Starting and ending spells on the character (docs/UI_DESIGN.md, "Active
 * spells"): the state changes behind the Cast popup's "On me" switch and the
 * Conditions box, and the chips for what has to be picked first.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Chip } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { activeSpellName, activeSpellsOf, addActiveSpell, endActiveSpells, spellDuration } from "../../engine/activeSpells";
import { isMagicItem } from "../../engine/compendium";
import { itemFor, itemName } from "../../engine/inventory";
import { isWeapon } from "../../engine/sheetStats";
import { spellChoice, type SpellChoice } from "../../engine/spellEffects";
import { isDead } from "../../engine/vitals";
import { newId } from "../../utils/uuid";
import type { ActiveSpell, CharacterState } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import { stateChangeEntry } from "../character/stateHistory";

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
 * A Roll history entry for a change to the active spells.
 *
 * @param label - What happened ("Mage Armor ended").
 * @param before - The state before it.
 * @param after - The state after it, as saved.
 * @param computedMaxHp - Maximum HP after it.
 * @returns The entry, which can undo the change.
 */
function spellEntry(label: string, before: CharacterState, after: CharacterState, computedMaxHp: number): ReturnType<typeof stateChangeEntry> {
	return stateChangeEntry({ rollType: "cast", label, components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null }, before, after, computedMaxHp);
}

/**
 * Saves a change to the active spells with the Roll history entry that undoes it, both or neither.
 *
 * When Aid ends, saving lowers current HP only if it's above the new maximum, as the
 * rules are usually read. The entry is made from the saved state, so Undo gives those back.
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
	const after = change(before);
	if (after === before) return;
	void store.saveState(after, (saved, computedMaxHp) => spellEntry(label, before, saved, computedMaxHp));
}

/**
 * The Roll history entry for spells that ran out at the end of a turn. Undo brings those back,
 * with the round they had left, but doesn't go back a turn.
 *
 * @param before - The state before the turn ended.
 * @param ended - The spells that ran out.
 * @returns What builds the entry from the saved state, for the character store's saveState.
 */
export function endedSpellsLog(before: CharacterState, ended: readonly ActiveSpell[]): (saved: CharacterState, computedMaxHp: number) => ReturnType<typeof stateChangeEntry> {
	return (saved, computedMaxHp) => {
		const back: CharacterState = {
			...saved,
			currentHp: before.currentHp,
			activeSpells: [...saved.activeSpells, ...ended],
			combat: { ...saved.combat, concentration: before.combat?.concentration ?? null },
		};
		return spellEntry(`${ended.map(activeSpellName).join(", ")} ended`, back, saved, computedMaxHp);
	};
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
 * A title with a chip for each option, or why there are none.
 *
 * @param props.title - What is picked ("Damage type").
 * @param props.options - The options.
 * @param props.none - Said when there are no options.
 * @param props.value - The picked one, or undefined.
 * @param props.onPick - Called with the option tapped.
 * @param props.testID - Test id prefix; each chip gets `${testID}-${value}`.
 * @returns The chips.
 */
export function ChoiceChips({ title, options, none, value, onPick, testID }: { title: string; options: SpellChoice["options"]; none?: string; value?: string; onPick: (option: SpellChoice["options"][number]) => void; testID: string }) {
	const t = useTheme();
	return (
		<View testID={testID}>
			<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>{title}</Text>
			{options.length || !none ? null : <Text style={[styles.none, { color: t.muted }]}>{none}</Text>}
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
	none: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
});
