/**
 * Life and death rules for the sheet (2024): damage with death saves and
 * massive damage, rolling death saves, Stable and Dead, reviving,
 * concentration (its save DC, starting and ending it) and casting a spell
 * from a slot. Pure functions.
 *
 * `normalizeVitals` keeps the state consistent after any change: at 0 HP the
 * character is Unconscious; above 0 the death-save marks clear; an
 * incapacitating condition ends concentration.
 */

import type { CharacterState, CombatState, Concentration, ConditionEntry, KnownSpellEntry } from "../types/character";
import { activeSpellsOf, endLostSpells } from "./activeSpells";
import { sameEntry, setFreeCastsUsed } from "./freeCasts";
import { conditionKey } from "./rolls";

/** The condition added at 0 HP. */
export const UNCONSCIOUS_ID = "srd-2024_unconscious";

/** Marks the Unconscious entry the sheet added itself, so it can take it away again. */
export const ZERO_HP_SOURCE = "0 HP";

/**
 * Finds the keys of the conditions one condition brings, itself included (conditionEffects conditionsWithin, with the
 * rows at hand). Passed in rather than imported: the database's migrations read this file, outside the app too.
 */
type ConditionsWithin = (conditionId: string) => Iterable<string>;

/**
 * The condition alone, for when no rows are at hand: the rules' own are all known by name.
 *
 * @param id - The condition's content id.
 * @returns Its key.
 */
const itself: ConditionsWithin = (id) => [conditionKey(id)];

/** The rules' conditions that leave a creature Incapacitated, which ends concentration. */
const INCAPACITATING = new Set(["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"]);

/**
 * Whether the character is Incapacitated, by that condition or one that brings it.
 *
 * @param state - The state.
 * @param within - What each condition brings, for custom ones that say it; without it only the rules' own count.
 * @returns True when they are.
 */
export function isIncapacitated(state: Pick<CharacterState, "conditions">, within: ConditionsWithin = itself): boolean {
	return state.conditions.some((c) => [...within(c.conditionContentId)].some((key) => INCAPACITATING.has(key)));
}

/** No concentration and a fresh turn. */
export const EMPTY_COMBAT: CombatState = {
	concentration: null,
	round: 1,
	initiative: null,
	actionUsed: false,
	bonusUsed: false,
	reactionUsed: false,
	movementUsed: 0,
};

/**
 * Reads stored combat JSON into a full CombatState, filling anything missing or malformed.
 *
 * @param raw - The parsed column, or anything.
 * @returns The combat state.
 */
export function toCombatState(raw: unknown): CombatState {
	const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
	const c = r.concentration as Record<string, unknown> | null | undefined;
	const concentration =
		c && typeof c === "object" && typeof c.spellId === "string" && typeof c.name === "string" ? { spellId: c.spellId, name: c.name } : null;
	/**
	 * A whole number of at least `min`, or the fallback.
	 *
	 * @param v - The value.
	 * @param fallback - Used when it isn't a number.
	 * @param min - The least allowed.
	 * @returns The number.
	 */
	const num = (v: unknown, fallback: number, min: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : fallback);
	return {
		concentration,
		round: num(r.round, 1, 1),
		initiative: typeof r.initiative === "number" && Number.isFinite(r.initiative) ? Math.floor(r.initiative) : null,
		actionUsed: r.actionUsed === true,
		bonusUsed: r.bonusUsed === true,
		reactionUsed: r.reactionUsed === true,
		movementUsed: num(r.movementUsed, 0, 0),
	};
}

// ─── Dying ──────────────────────────────────────────────────────────────────

/**
 * Whether the character is dead: three death-save failures (massive damage sets all three).
 *
 * @param state - The state.
 * @returns True when dead.
 */
export function isDead(state: Pick<CharacterState, "deathSaveFailures">): boolean {
	return state.deathSaveFailures >= 3;
}

/**
 * Whether the character is Stable: at 0 HP with three successes (no more death saves).
 *
 * @param state - The state.
 * @returns True when stable and not dead.
 */
export function isStable(state: Pick<CharacterState, "currentHp" | "deathSaveSuccesses" | "deathSaveFailures">): boolean {
	return state.currentHp === 0 && state.deathSaveSuccesses >= 3 && !isDead(state);
}

/**
 * Whether the character is dying: at 0 HP, neither Stable nor dead.
 *
 * @param state - The state.
 * @returns True while death saves are rolled.
 */
export function isDying(state: Pick<CharacterState, "currentHp" | "deathSaveSuccesses" | "deathSaveFailures">): boolean {
	return state.currentHp === 0 && !isStable(state) && !isDead(state);
}

/**
 * Keeps the state consistent after a change:
 *
 * - Above 0 HP: death-save marks clear, and the Unconscious the sheet added at 0 HP goes.
 * - At 0 HP: Unconscious is added (marked as the sheet's) unless already there.
 * - An incapacitating condition (Unconscious included) ends concentration.
 * - A spell on the character that they concentrated on ends when that concentration is gone.
 *
 * @param state - The state after a change.
 * @param within - What each condition brings, so a custom one can be incapacitating too.
 * @returns The consistent state (the same object when nothing changes).
 */
export function normalizeVitals(state: CharacterState, within: ConditionsWithin = itself): CharacterState {
	let next = state;
	const conditions = state.conditions ?? [];
	const hasUnconscious = conditions.some((c) => conditionKey(c.conditionContentId) === "unconscious");
	if (state.currentHp > 0) {
		if (state.deathSaveSuccesses || state.deathSaveFailures) next = { ...next, deathSaveSuccesses: 0, deathSaveFailures: 0 };
		const kept = conditions.filter((c) => !(c.conditionContentId === UNCONSCIOUS_ID && c.source === ZERO_HP_SOURCE));
		if (kept.length !== conditions.length) next = { ...next, conditions: kept };
	} else if (!hasUnconscious) {
		const added: ConditionEntry = { conditionContentId: UNCONSCIOUS_ID, source: ZERO_HP_SOURCE };
		next = { ...next, conditions: [...conditions, added] };
	}
	const combat = next.combat ?? EMPTY_COMBAT;
	if (combat.concentration && isIncapacitated(next, within)) {
		next = { ...next, combat: { ...combat, concentration: null } };
	}
	return endLostSpells(next);
}

/** What taking damage did. */
export interface DamageOutcome {
	/** The state after (normalized). */
	state: CharacterState;
	/** The concentration save DC to roll, or null when there's no check. */
	concentrationDc: number | null;
	/** HP went from above 0 to 0. */
	droppedToZero: boolean;
	/** The character died (massive damage, or a third failure). */
	died: boolean;
	/** Death-save failures added by damage at 0 HP. */
	failuresAdded: number;
}

/**
 * The concentration save DC for some damage: 10 or half the damage, whichever is higher, at most 30.
 *
 * @param damage - Damage taken.
 * @returns The DC.
 */
export function concentrationDc(damage: number): number {
	return Math.min(30, Math.max(10, Math.floor(damage / 2)));
}

/**
 * Takes damage (already adjusted for resistance):
 *
 * - Temp HP absorbs it first.
 * - Dropping to 0: if the damage left over is at least max HP, the character dies (massive damage).
 * - At 0 HP: any damage adds a death-save failure (two on a critical hit), even damage Temp HP
 *   absorbs; damage past Temp HP of at least max HP kills. A Stable character starts rolling again.
 * - While concentrating and still conscious: a concentration save is due (DC 10 or half the damage).
 * - A dead character takes no more damage.
 *
 * @param state - The state.
 * @param amount - Damage taken.
 * @param maxHp - Maximum HP.
 * @param crit - The damage came from a critical hit (matters at 0 HP).
 * @returns What happened.
 */
export function takeDamage(state: CharacterState, amount: number, maxHp: number, crit = false): DamageOutcome {
	const n = Math.max(0, Math.floor(amount));
	const none: DamageOutcome = { state, concentrationDc: null, droppedToZero: false, died: false, failuresAdded: 0 };
	if (n === 0 || isDead(state)) return none;
	const absorbed = Math.min(state.tempHp, n);
	const rest = n - absorbed;
	let next: CharacterState = { ...state, tempHp: state.tempHp - absorbed };
	let droppedToZero = false;
	let failuresAdded = 0;
	if (state.currentHp > 0) {
		const currentHp = Math.max(0, state.currentHp - rest);
		next = { ...next, currentHp };
		if (currentHp === 0) {
			droppedToZero = true;
			const overflow = rest - state.currentHp;
			next = { ...next, deathSaveSuccesses: 0, deathSaveFailures: overflow >= maxHp ? 3 : 0 };
		}
	} else {
		// Any damage at 0 HP is a failure, even when Temp HP soaks it (2024 rules: "any damage");
		// massive damage counts what gets past Temp HP.
		failuresAdded = rest >= maxHp ? 3 : crit ? 2 : 1;
		// Taking damage while Stable starts the death saves again, from no marks.
		const stable = isStable(state);
		const successes = stable ? 0 : state.deathSaveSuccesses;
		const failures = (stable ? 0 : state.deathSaveFailures) + failuresAdded;
		next = { ...next, deathSaveSuccesses: successes, deathSaveFailures: Math.min(3, failures) };
	}
	const concentrating = !!(state.combat ?? EMPTY_COMBAT).concentration;
	const conscious = next.currentHp > 0;
	next = normalizeVitals(next);
	return {
		state: next,
		concentrationDc: concentrating && conscious ? concentrationDc(n) : null,
		droppedToZero,
		died: !isDead(state) && isDead(next),
		failuresAdded,
	};
}

/** How a death save turned out. */
export type DeathSaveResult = "revived" | "success" | "stable" | "failure" | "dead";

/**
 * Applies a rolled death save:
 *
 * - A natural 20: back up with 1 HP (marks clear).
 * - A total of 10 or more: a success; the third makes the character Stable and clears the failures.
 * - A natural 1: two failures. Below 10: one failure. The third failure kills.
 *
 * @param state - The state (dying).
 * @param natural - The d20 rolled.
 * @param total - The natural plus bonuses and penalties (bonuses to all saves, Exhaustion); defaults to the natural.
 * @returns The state after (normalized) and the result. Unchanged with "dead" or "stable"
 *   when the character isn't dying.
 */
export function applyDeathSaveRoll(state: CharacterState, natural: number, total = natural): { state: CharacterState; result: DeathSaveResult } {
	if (isDead(state)) return { state, result: "dead" };
	if (!isDying(state)) return { state, result: "stable" };
	if (natural >= 20) return { state: normalizeVitals({ ...state, currentHp: 1 }), result: "revived" };
	if (natural > 1 && total >= 10) {
		const successes = Math.min(3, state.deathSaveSuccesses + 1);
		// Stable: the failures are done with; damage later starts the saves fresh.
		if (successes >= 3) return { state: { ...state, deathSaveSuccesses: 3, deathSaveFailures: 0 }, result: "stable" };
		return { state: { ...state, deathSaveSuccesses: successes }, result: "success" };
	}
	const failures = Math.min(3, state.deathSaveFailures + (natural <= 1 ? 2 : 1));
	return { state: { ...state, deathSaveFailures: failures }, result: failures >= 3 ? "dead" : "failure" };
}

/**
 * Brings a dead or dying character back with 1 HP (a raise-dead ruling, or healing from Stable).
 *
 * @param state - The state.
 * @returns The state after (normalized).
 */
export function revive(state: CharacterState): CharacterState {
	return normalizeVitals({ ...state, currentHp: Math.max(1, state.currentHp), deathSaveSuccesses: 0, deathSaveFailures: 0 });
}

// ─── Concentration and casting ──────────────────────────────────────────────

/**
 * Starts concentrating on a spell, ending any concentration held and what it kept active on the character
 * (also for the same spell: cast again, it can be on someone else).
 *
 * @param state - The state.
 * @param spell - The spell.
 * @returns The state after.
 */
export function startConcentration(state: CharacterState, spell: Concentration): CharacterState {
	const spells = activeSpellsOf(state);
	return {
		...state,
		activeSpells: spells.some((s) => s.concentration) ? spells.filter((s) => !s.concentration) : spells,
		combat: { ...(state.combat ?? EMPTY_COMBAT), concentration: { spellId: spell.spellId, name: spell.name } },
	};
}

/**
 * Ends concentration, and the spell it kept active on the character.
 *
 * @param state - The state.
 * @returns The state after (the same object when not concentrating).
 */
export function dropConcentration(state: CharacterState): CharacterState {
	const combat = state.combat ?? EMPTY_COMBAT;
	if (!combat.concentration) return state;
	return endLostSpells({ ...state, combat: { ...combat, concentration: null } });
}

/** How a spell is cast. */
export interface CastChoice {
	/** The slot pool spent ("1"…"9" or "pact"), or null for none (cantrip, ritual, free cast). */
	slotKey: string | null;
	/** The free cast used: the known-spell entry it's on, and its place in that entry's list. */
	freeCast?: { entry: KnownSpellEntry; index: number } | null;
	/** Concentration to start (concentration spells), or null. */
	concentration?: Concentration | null;
}

/**
 * Casts a spell: spends the chosen slot or free cast, and starts concentration when it needs it.
 *
 * @param state - The state.
 * @param choice - Slot, free cast and concentration.
 * @returns The state after, or null when the slot or free cast isn't available.
 */
export function castSpell(state: CharacterState, choice: CastChoice): CharacterState | null {
	let next = state;
	if (choice.slotKey) {
		const slot = state.spellSlots[choice.slotKey];
		if (!slot || slot.current <= 0) return null;
		next = { ...next, spellSlots: { ...next.spellSlots, [choice.slotKey]: { ...slot, current: slot.current - 1 } } };
	}
	if (choice.freeCast) {
		const { entry, index } = choice.freeCast;
		// Looked up again: the state can have changed since the option was made.
		const casts = next.knownSpells.find((k) => sameEntry(k, entry))?.freeCasts?.[index];
		if (!casts || casts.used >= casts.max) return null;
		next = { ...next, knownSpells: setFreeCastsUsed(next.knownSpells, entry, index, casts.used + 1) };
	}
	return choice.concentration ? startConcentration(next, choice.concentration) : next;
}

/** One way to cast a spell, for the Cast picker. */
export interface CastOption {
	/** Shown on the button ("1st-level slot (2 left)", "Free cast · Fey Touched (1 left)", "As a ritual (no slot)"). */
	label: string;
	choice: Omit<CastChoice, "concentration">;
	/** Available now. */
	available: boolean;
}

/**
 * The ways a spell can be cast: a cantrip needs nothing; each feature that gives free
 * casts of it is listed on its own, whichever source the spell was opened from; then each slot level at or above the spell's, numbered and pact alike (2024 multiclassing
 * lets either pool cast spells from either class; the source's own pool comes first); a ritual
 * can also be cast without a slot. An unprepared spell can only be cast with a feature's
 * free cast, or as a ritual when the source allows that (a Wizard's spellbook).
 *
 * @param state - The state.
 * @param spell - The spell's id, level and whether it's a ritual.
 * @param opts - The character's pact slot level (null without Pact Magic), whether the spell's
 *   source uses pact slots (listed first), whether it's a species or feat
 *   source, whether the spell is prepared (default true), whether an unprepared ritual can
 *   still be cast as one, and what names free casts that were saved without one.
 * @returns The options, in order; empty when the spell can't be cast.
 */
export function castOptions(
	state: Pick<CharacterState, "spellSlots" | "knownSpells">,
	spell: { id: string; level: number; ritual: boolean },
	opts: { pactLevel: number | null; species: boolean; prepared?: boolean; unpreparedRitual?: boolean; pactFirst?: boolean; sourceNameOf?: (entry: KnownSpellEntry) => string | null },
): CastOption[] {
	if (spell.level === 0) return opts.prepared === false ? [] : [{ label: "Cast (cantrip)", choice: { slotKey: null }, available: true }];
	const options: CastOption[] = [];
	for (const entry of state.knownSpells.filter((k) => k.contentId === spell.id)) {
		(entry.freeCasts ?? []).forEach((casts, index) => {
			const left = casts.max - casts.used;
			const from = casts.name ?? entry.sourceName ?? opts.sourceNameOf?.(entry);
			options.push({ label: `Free cast${from ? ` · ${from}` : ""} (${left} left)`, choice: { slotKey: null, freeCast: { entry, index } }, available: left > 0 });
		});
	}
	const ritual: CastOption = { label: "As a ritual (no slot)", choice: { slotKey: null }, available: true };
	// A feature's free cast doesn't need the class's copy to be prepared, so those stay.
	if (opts.prepared === false) return spell.ritual && opts.unpreparedRitual ? [...options, ritual] : options;
	// 2024 multiclassing: either pool casts prepared spells from either feature.
	const numbered: CastOption[] = [];
	for (let l = spell.level; l <= 9; l++) {
		const slot = state.spellSlots[String(l)];
		if (!slot?.max) continue;
		numbered.push({ label: `${ordinal(l)}-level slot (${slot.current} left)`, choice: { slotKey: String(l) }, available: slot.current > 0 });
	}
	const pactSlot = state.spellSlots.pact;
	const pact: CastOption[] =
		opts.pactLevel !== null && pactSlot?.max && opts.pactLevel >= spell.level
			? [{ label: `${ordinal(opts.pactLevel)}-level pact slot (${pactSlot.current} left)`, choice: { slotKey: "pact" }, available: pactSlot.current > 0 }]
			: [];
	options.push(...(opts.pactFirst ? [...pact, ...numbered] : [...numbered, ...pact]));
	if (spell.ritual) options.push(ritual);
	if (opts.species && options.length === 0) options.push({ label: "Cast", choice: { slotKey: null }, available: true });
	return options;
}

/**
 * A number's ordinal ("1st", "2nd", "3rd", "4th").
 *
 * @param n - The number.
 * @returns The ordinal.
 */
function ordinal(n: number): string {
	const suffix = n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th";
	return `${n}${suffix}`;
}
