/**
 * Spells that are active on a character, cast by them or by someone else
 * (docs/CHARACTER_EFFECTS.md): starting and ending them, and the time they
 * have left. What they do to the sheet's numbers is in engine/spellEffects.
 *
 * - Time is counted by the End turn button (rounds) and by rests: a Short rest
 *   takes 1 hour off, a Long rest 8. Entering combat turns minutes into rounds.
 * - A spell the character concentrates on ends with their concentration, and
 *   ending it ends the concentration. Someone else's concentration isn't
 *   known here, so those spells end by hand or by time.
 *
 * Pure functions, no side effects.
 */

import type { ActiveSpell, CharacterState, FeatureOverride, SpellTime } from "../types/character";

/** Rounds in one minute (a round is 6 seconds). */
export const ROUNDS_PER_MINUTE = 10;

/** How many rounds one of each unit is. */
const UNIT_ROUNDS: Record<SpellTime["unit"], number> = { rounds: 1, minutes: ROUNDS_PER_MINUTE, hours: 60 * ROUNDS_PER_MINUTE };

/** The start of a source key for a spell's effects; the rest is the active spell's entry id. */
export const SPELL_KEY = "spell:";

/** The ids the app gives its own rows, so also active spells. A spell's content id ("srd-2024_aid") never looks like one. */
const ENTRY_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** The hours a rest takes off every spell. */
export const REST_HOURS = { short: 1, long: 8 } as const;

/**
 * Reads a spell's duration ("1 minute", "Concentration, up to 8 hours", "10 days").
 *
 * @param duration - The duration as the spell gives it.
 * @returns Whether the spell lasts at all, and for how long; null when it lasts until something ends it.
 */
export function spellDuration(duration: string | null | undefined): { lasts: boolean; time: SpellTime | null } {
	const text = (duration ?? "").toLowerCase().trim();
	if (!text || /^instant/.test(text)) return { lasts: false, time: null };
	const m = /(\d+)[ -]*(round|minute|hour|day)/.exec(text);
	if (!m) return { lasts: true, time: null };
	const amount = Number(m[1]);
	if (m[2] === "day") return { lasts: true, time: { amount: amount * 24, unit: "hours" } };
	return { lasts: true, time: { amount, unit: `${m[2]}s` as SpellTime["unit"] } };
}

/**
 * The spells active on a character; none for a state saved before they were kept.
 *
 * @param state - The state.
 * @returns The list.
 */
export function activeSpellsOf(state: Partial<Pick<CharacterState, "activeSpells">> | null | undefined): ActiveSpell[] {
	return state?.activeSpells ?? [];
}

/**
 * Reads active spells from stored or imported data.
 *
 * @param raw - Any parsed JSON value.
 * @returns The entries that name a spell, with anything broken in them left out.
 */
export function toActiveSpells(raw: unknown): ActiveSpell[] {
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((r: unknown): ActiveSpell[] => {
		if (!r || typeof r !== "object") return [];
		const s = r as Record<string, unknown>;
		if (typeof s.id !== "string" || typeof s.spellId !== "string" || typeof s.name !== "string" || !s.id || !s.spellId) return [];
		const time = s.timeLeft as Partial<SpellTime> | null | undefined;
		const timed = !!time && typeof time === "object" && typeof time.amount === "number" && time.amount > 0 && typeof time.unit === "string" && Object.hasOwn(UNIT_ROUNDS, time.unit);
		const pick = s.choice as { value?: unknown; label?: unknown } | null | undefined;
		return [
			{
				id: s.id,
				spellId: s.spellId,
				name: s.name,
				castBy: s.castBy === "self" ? "self" : "other",
				...(typeof s.castLevel === "number" && s.castLevel >= 0 && s.castLevel <= 9 ? { castLevel: Math.floor(s.castLevel) } : {}),
				...(pick && typeof pick === "object" && typeof pick.value === "string" && typeof pick.label === "string" ? { choice: { value: pick.value, label: pick.label } } : {}),
				...(s.concentration === true ? { concentration: true } : {}),
				timeLeft: timed ? { amount: Math.ceil(time.amount!), unit: time.unit! } : null,
			},
		];
	});
}

/**
 * Moves the switches of a spell's effects to its castings. They used to be kept
 * by the spell's content id, for every casting at once. The castings active now
 * keep them; later ones start with everything on.
 *
 * @param overrides - The character's changes to features, items and spells, by source key.
 * @param active - The active spells.
 * @returns The changes (the same object when there was nothing to move).
 */
export function switchesByCasting(overrides: Record<string, FeatureOverride>, active: readonly Pick<ActiveSpell, "id" | "spellId">[]): Record<string, FeatureOverride> {
	/**
	 * Whether a key is one of the old ones.
	 *
	 * @param key - The source key.
	 * @returns True for a spell's content id.
	 */
	const old = (key: string) => {
		const id = key.slice(SPELL_KEY.length);
		return key.startsWith(SPELL_KEY) && !ENTRY_ID.test(id) && !active.some((s) => s.id === id);
	};
	const entries = Object.entries(overrides);
	if (!entries.some(([key]) => old(key))) return overrides;
	return Object.fromEntries([
		...entries.flatMap(([key, o]) => (old(key) ? active.filter((s) => `${SPELL_KEY}${s.spellId}` === key).map((s) => [`${SPELL_KEY}${s.id}`, o] as const) : [])),
		...entries.filter(([key]) => !old(key)),
	]);
}

/**
 * Time in rounds when it was in minutes, for combat; hours stay.
 *
 * @param time - The time, or null.
 * @returns The time to keep in combat; null stays null.
 */
function combatTime(time: SpellTime | null): SpellTime | null {
	return time?.unit === "minutes" ? { amount: time.amount * ROUNDS_PER_MINUTE, unit: "rounds" } : time;
}

/**
 * Turns minute timers into rounds, when combat starts.
 *
 * @param spells - The active spells.
 * @returns The spells, timed for combat (the same list when none are timed in minutes).
 */
export function spellsIntoCombat(spells: ActiveSpell[]): ActiveSpell[] {
	if (!spells.some((s) => s.timeLeft?.unit === "minutes")) return spells;
	return spells.map((s) => ({ ...s, timeLeft: combatTime(s.timeLeft) }));
}

/**
 * Starts a spell on the character.
 *
 * Casting a spell again replaces the character's own earlier one. The same
 * spell from someone else is kept beside the ones already there: each caster's
 * ends by itself, and only the strongest counts (engine/spellEffects).
 *
 * @param state - The state; for a concentration spell, with the concentration already started.
 * @param entry - The spell.
 * @returns The state with it, timed in rounds while in combat.
 */
export function addActiveSpell(state: CharacterState, entry: ActiveSpell): CharacterState {
	/**
	 * Whether the new entry takes the place of an earlier one: both are the character's own.
	 *
	 * @param s - The earlier one.
	 * @returns True when it does.
	 */
	const replaced = (s: ActiveSpell) => entry.castBy === "self" && s.castBy === "self" && s.spellId === entry.spellId;
	const added = state.inCombat ? { ...entry, timeLeft: combatTime(entry.timeLeft) } : entry;
	return { ...state, activeSpells: [...activeSpellsOf(state).filter((s) => !replaced(s)), added] };
}

/**
 * Ends the spells that depended on a concentration that's gone or now on another spell.
 *
 * @param state - The state.
 * @returns The state without them (the same object when there are none).
 */
export function endLostSpells(state: CharacterState): CharacterState {
	const held = state.combat?.concentration?.spellId;
	const spells = activeSpellsOf(state);
	const kept = spells.filter((s) => !s.concentration || s.spellId === held);
	return kept.length === spells.length ? state : { ...state, activeSpells: kept };
}

/**
 * Ends the given spells on the character, and the character's concentration when it held one of them.
 *
 * @param state - The state.
 * @param ids - The entries to end.
 * @returns The state after.
 */
export function endActiveSpells(state: CharacterState, ids: readonly string[]): CharacterState {
	const spells = activeSpellsOf(state);
	const ending = spells.filter((s) => ids.includes(s.id));
	if (!ending.length) return state;
	const next = { ...state, activeSpells: spells.filter((s) => !ids.includes(s.id)) };
	return ending.some((s) => s.concentration) ? { ...next, combat: { ...next.combat, concentration: null } } : next;
}

/**
 * Lets time pass for every active spell that has a timer.
 *
 * @param state - The state.
 * @param left - Gives the time a spell has left afterwards, or null when it's over; the same object when it isn't affected.
 * @returns The state after (the same one when no spell has a timer) and the spells that ended.
 */
function passTime(state: CharacterState, left: (time: SpellTime, spell: ActiveSpell) => SpellTime | null): { state: CharacterState; ended: ActiveSpell[] } {
	// The same list keeps its identity, so saving can tell that no number changed.
	if (!activeSpellsOf(state).some((s) => s.timeLeft)) return { state, ended: [] };
	const ended: ActiveSpell[] = [];
	const spells = activeSpellsOf(state).map((s) => {
		if (!s.timeLeft) return s;
		const time = left(s.timeLeft, s);
		if (!time) ended.push(s);
		return time && time !== s.timeLeft ? { ...s, timeLeft: time } : s;
	});
	return { state: endActiveSpells({ ...state, activeSpells: spells }, ended.map((s) => s.id)), ended };
}

/**
 * Takes one round off every spell timed in rounds or minutes. Undo can bring back
 * a spell that was still timed in minutes from before combat; it counts in rounds from here.
 *
 * @param state - The state, in combat.
 * @returns The state after and the spells that ended.
 */
export function passRound(state: CharacterState): { state: CharacterState; ended: ActiveSpell[] } {
	return passTime(state, (time) => {
		const t = combatTime(time)!;
		if (t.unit !== "rounds") return time;
		return t.amount > 1 ? { ...t, amount: t.amount - 1 } : null;
	});
}

/**
 * What a spell has left after some hours.
 *
 * @param time - What it has now.
 * @param hours - The hours that pass.
 * @returns What's left, or null when it's over.
 */
export function timeAfterHours(time: SpellTime, hours: number): SpellTime | null {
	const rounds = time.amount * UNIT_ROUNDS[time.unit] - hours * UNIT_ROUNDS.hours;
	if (rounds <= 0) return null;
	return rounds % UNIT_ROUNDS.hours === 0 ? { amount: rounds / UNIT_ROUNDS.hours, unit: "hours" } : { amount: Math.ceil(rounds / ROUNDS_PER_MINUTE), unit: "minutes" };
}

/**
 * Takes a rest's hours off the chosen spells.
 *
 * @param state - The state.
 * @param hours - The hours.
 * @param on - Whether a spell is one of the chosen ones.
 * @returns The state after.
 */
export function passHours(state: CharacterState, hours: number, on: (spell: ActiveSpell) => boolean): CharacterState {
	return passTime(state, (t, s) => (on(s) ? timeAfterHours(t, hours) : t)).state;
}

/**
 * Time left in a few letters, for a badge.
 *
 * @param time - The time, or null when nothing counts it.
 * @returns "8 rounds", "10 min" (also for more than 10 rounds), "8 h", or null.
 */
export function timeLabel(time: SpellTime | null): string | null {
	if (!time) return null;
	if (time.unit === "hours") return `${time.amount} h`;
	if (time.unit === "minutes") {
		const hours = Math.floor(time.amount / 60);
		return [hours ? `${hours} h` : "", time.amount % 60 ? `${time.amount % 60} min` : ""].filter(Boolean).join(" ");
	}
	if (time.amount > ROUNDS_PER_MINUTE) return `${Math.ceil(time.amount / ROUNDS_PER_MINUTE)} min`;
	return `${time.amount} round${time.amount === 1 ? "" : "s"}`;
}

/**
 * An active spell's name with what was picked for it.
 *
 * @param spell - The spell.
 * @returns "Protection from Energy (Fire)".
 */
export function activeSpellName(spell: Pick<ActiveSpell, "name" | "choice">): string {
	return spell.choice ? `${spell.name} (${spell.choice.label})` : spell.name;
}
