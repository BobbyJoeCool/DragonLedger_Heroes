/**
 * Short and long rests for the ☰ menu's rest popups (an interim version until
 * the full rest screens in Phase 9.7): what a rest resets and the state after it.
 * Pure functions.
 */

import { RestType, type CharacterState } from "../types/character";
import type { ResolvedEffects } from "./mechanicalEffects";
import { clearConditionsOnRest, recoverExhaustion } from "./conditions";
import { recoverResources, resourcesForRestType } from "./resources";
import { recoverSpellSlots } from "./spells";
import { recoverFreeCasts } from "./spellbook";

/** The state after a rest and a line per thing it changed, for the popup. */
export interface RestOutcome {
	state: CharacterState;
	changes: string[];
}

/**
 * Works out a short or long rest.
 *
 * - Short rest: resources that reset on a short rest come back. (Spending hit
 *   dice is done from the Hit Points box.)
 * - Long rest (2024 rules): HP to the maximum, Temp HP gone, all hit dice and
 *   spell slots back, species free casts back, every short- and long-rest
 *   resource back, Exhaustion −1,
 *   timed conditions end, death saves reset.
 *
 * @param state - The character's state.
 * @param restType - RestType.Short or RestType.Long.
 * @param resolved - Resolved feature effects (resources and their resets).
 * @param maxHp - Maximum HP.
 * @returns The new state and what changed; an empty list when nothing would.
 */
export function takeRest(
	state: CharacterState,
	restType: RestType.Short | RestType.Long,
	resolved: ResolvedEffects,
	maxHp: number,
): RestOutcome {
	const changes: string[] = [];
	const resources = recoverResources(state.classResources, resolved.resources, restType);
	const regained = resourcesForRestType(resolved.resources, restType).filter((r) => {
		const before = state.classResources[r.resourceKey];
		return before && before.current < before.max;
	});
	for (const r of regained) changes.push(`${r.displayName} recovers`);

	if (restType === RestType.Short) {
		return { state: { ...state, classResources: resources }, changes };
	}

	if (state.currentHp < maxHp) changes.unshift(`HP ${state.currentHp} → ${maxHp}`);
	if (state.tempHp > 0) changes.push(`Temp HP ${state.tempHp} → 0`);
	const spent = Object.values(state.hitDiceUsed).reduce((a, b) => a + b, 0);
	if (spent > 0) changes.push(`All hit dice back (${spent} regained)`);
	const slots = recoverSpellSlots(state.spellSlots, RestType.Long);
	if (Object.values(state.spellSlots).some((s) => s.current < s.max)) changes.push("Spell slots recover");
	// A state saved before knownSpells existed has none; leave it as it is.
	const freeCasts = recoverFreeCasts(state.knownSpells ?? []);
	if (freeCasts.changed) changes.push("Free casts recover");
	const exhaustion = recoverExhaustion(state.exhaustionLevel, RestType.Long);
	if (exhaustion < state.exhaustionLevel) changes.push(`Exhaustion ${state.exhaustionLevel} → ${exhaustion}`);
	const conditions = clearConditionsOnRest(state.conditions, RestType.Long);
	if (conditions.length < state.conditions.length) changes.push("Timed conditions end");
	if (state.deathSaveSuccesses || state.deathSaveFailures) changes.push("Death saves reset");

	return {
		state: {
			...state,
			currentHp: Math.max(state.currentHp, maxHp),
			tempHp: 0,
			hitDiceUsed: {},
			spellSlots: slots,
			knownSpells: freeCasts.changed ? freeCasts.known : state.knownSpells,
			classResources: resources,
			exhaustionLevel: exhaustion,
			conditions,
			deathSaveSuccesses: 0,
			deathSaveFailures: 0,
		},
		changes,
	};
}
