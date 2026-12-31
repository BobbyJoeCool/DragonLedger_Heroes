/**
 * Turn-by-turn play for the combat bar (docs/UI_DESIGN.md, "Character sheet
 * shell → Combat bar"). Pure functions over the character's state:
 *
 * - Entering combat sets round 1 and the initiative, clears the actions and
 *   movement, and turns minute timers on conditions and spells into rounds (1 minute = 10).
 * - Action, Bonus and Reaction are marked used and cleared by tapping.
 * - Movement is spent in 5 ft steps, never below 0 or past the speed.
 * - End turn resets the actions and movement, adds a round, and takes one round
 *   off every round timer; conditions and spells whose timer runs out are removed.
 * - Leaving combat clears the turn data but keeps concentration.
 */

import type { ActiveSpell, CharacterState, CombatState, ConditionEntry } from "../types/character";
import { ROUNDS_PER_MINUTE, activeSpellsOf, passRound, spellsIntoCombat } from "./activeSpells";
import { EMPTY_COMBAT } from "./vitals";

/** One of the three per-turn actions. */
export type TurnAction = "actionUsed" | "bonusUsed" | "reactionUsed";

/**
 * The state's combat data, or the defaults when missing.
 *
 * @param state - The state.
 * @returns The combat data.
 */
function combatOf(state: Pick<CharacterState, "combat">): CombatState {
	return state.combat ?? EMPTY_COMBAT;
}

/**
 * A condition with a minute timer turned into rounds; others unchanged.
 *
 * @param c - The condition.
 * @returns The condition, timed in rounds when it was in minutes.
 */
function minutesToRounds(c: ConditionEntry): ConditionEntry {
	if (c.duration?.unit !== "minutes") return c;
	return { ...c, duration: { amount: c.duration.amount * ROUNDS_PER_MINUTE, unit: "rounds" } };
}

/**
 * Starts combat.
 *
 * @param state - The state.
 * @param initiative - The initiative rolled (null when not rolled).
 * @returns The state in combat at round 1, with minute timers in rounds.
 */
export function enterCombat(state: CharacterState, initiative: number | null): CharacterState {
	return {
		...state,
		inCombat: true,
		conditions: state.conditions.map(minutesToRounds),
		activeSpells: spellsIntoCombat(activeSpellsOf(state)),
		combat: { ...combatOf(state), round: 1, initiative, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
	};
}

/**
 * Sets the initiative (a re-roll from the bar).
 *
 * @param state - The state.
 * @param initiative - The new initiative.
 * @returns The state with it.
 */
export function setInitiative(state: CharacterState, initiative: number): CharacterState {
	return { ...state, combat: { ...combatOf(state), initiative } };
}

/**
 * Marks an action used, or clears it.
 *
 * @param state - The state.
 * @param action - Which action.
 * @returns The state with the action flipped.
 */
export function toggleTurnAction(state: CharacterState, action: TurnAction): CharacterState {
	const combat = combatOf(state);
	return { ...state, combat: { ...combat, [action]: !combat[action] } };
}

/**
 * Spends movement (or gives it back with a negative amount).
 *
 * @param state - The state.
 * @param feet - Feet to spend; negative gives feet back.
 * @param speed - The character's speed in feet.
 * @returns The state with movement used between 0 and the speed.
 */
export function spendMovement(state: CharacterState, feet: number, speed: number): CharacterState {
	const combat = combatOf(state);
	const movementUsed = Math.max(0, Math.min(Math.max(0, speed), combat.movementUsed + feet));
	return movementUsed === combat.movementUsed ? state : { ...state, combat: { ...combat, movementUsed } };
}

/**
 * Feet of movement left this turn.
 *
 * @param state - The state.
 * @param speed - The character's speed in feet.
 * @returns Speed minus movement used, at least 0.
 */
export function movementLeft(state: Pick<CharacterState, "combat">, speed: number): number {
	return Math.max(0, speed - combatOf(state).movementUsed);
}

/** What ending a turn did. */
export interface EndTurnOutcome {
	state: CharacterState;
	/** Content ids of the conditions whose round timer ran out (removed). */
	expired: string[];
	/** The spells whose round timer ran out (ended), as they were. */
	endedSpells: ActiveSpell[];
}

/**
 * Ends the turn: resets the actions and movement, adds a round, and counts down round timers.
 *
 * @param state - The state.
 * @returns The state after, and the conditions and spells that ran out.
 */
export function endTurn(state: CharacterState): EndTurnOutcome {
	const combat = combatOf(state);
	const expired: string[] = [];
	const conditions: ConditionEntry[] = [];
	// Undo can bring back a minute timer from before combat, so those turn into rounds here too.
	for (const c of state.conditions.map(minutesToRounds)) {
		if (c.duration?.unit !== "rounds") {
			conditions.push(c);
			continue;
		}
		const amount = c.duration.amount - 1;
		if (amount <= 0) expired.push(c.conditionContentId);
		else conditions.push({ ...c, duration: { ...c.duration, amount } });
	}
	const passed = passRound({
		...state,
		conditions,
		combat: { ...combat, round: combat.round + 1, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
	});
	return { state: passed.state, expired, endedSpells: passed.ended };
}

/**
 * Leaves combat: clears the round, initiative, actions and movement; concentration stays.
 *
 * @param state - The state.
 * @returns The state out of combat.
 */
export function leaveCombat(state: CharacterState): CharacterState {
	return { ...state, inCombat: false, combat: { ...EMPTY_COMBAT, concentration: combatOf(state).concentration } };
}
