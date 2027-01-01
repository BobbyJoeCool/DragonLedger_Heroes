/**
 * Numbers set by hand (docs/CHARACTER_EFFECTS.md, "Set by hand"): the player
 * can overrule any number on the sheet. This is the last step of every
 * calculation, after penalties and limits, and the number that was worked out
 * is kept so the sheet can show both.
 *
 * They're stored together on the character's state (`numberOverrides`), keyed
 * by {@link numberKeys}. Maximum HP is the exception: it has its own column.
 *
 * Pure functions.
 */

import type { NumberOverrides, SkillEntry, SpellSlotLevel } from "../types/character";
import type { AbilityKey } from "../types/mechanicalEffects";
import type { Breakdown } from "./sheetStats";

/** The breakdown line that takes a number from what was worked out to what the player set. */
export const BY_HAND_LABEL = "Set by hand";

/** The key each number is stored under. */
export const numberKeys = {
	armorClass: "armorClass",
	initiative: "initiative",
	/** Walking speed, after Exhaustion and the load. */
	speed: "speed",
	proficiencyBonus: "proficiencyBonus",
	/** Carrying capacity in pounds. */
	capacity: "capacity",
	/** The drag, lift or push limit in pounds. */
	drag: "drag",
	/** How many items can be attuned. */
	attunement: "attunement",
	/**
	 * A speed other than walking.
	 *
	 * @param mode - The movement mode ("fly").
	 * @returns The key.
	 */
	speedMode: (mode: string) => `speed:${mode}`,
	/**
	 * An ability score.
	 *
	 * @param ability - The ability.
	 * @returns The key.
	 */
	score: (ability: AbilityKey) => `score:${ability}`,
	/**
	 * An ability check's bonus.
	 *
	 * @param ability - The ability.
	 * @returns The key.
	 */
	check: (ability: AbilityKey) => `check:${ability}`,
	/**
	 * A saving throw's bonus.
	 *
	 * @param ability - The ability.
	 * @returns The key.
	 */
	save: (ability: AbilityKey) => `save:${ability}`,
	/**
	 * A skill, tool or custom skill row.
	 *
	 * @param rowId - The row's id.
	 * @returns The key.
	 */
	skill: (rowId: string) => `skill:${rowId}`,
	/**
	 * A passive score.
	 *
	 * @param skill - Its skill ("perception").
	 * @returns The key.
	 */
	passive: (skill: string) => `passive:${skill}`,
	/**
	 * A weapon's attack bonus.
	 *
	 * @param entryId - Its inventory entry.
	 * @returns The key.
	 */
	hit: (entryId: string) => `hit:${entryId}`,
	/**
	 * A weapon's damage modifier.
	 *
	 * @param entryId - Its inventory entry.
	 * @returns The key.
	 */
	damage: (entryId: string) => `damage:${entryId}`,
	/**
	 * A spell source's save DC.
	 *
	 * @param sourceId - The source's id.
	 * @returns The key.
	 */
	spellDc: (sourceId: string) => `spellDc:${sourceId}`,
	/**
	 * A spell source's attack bonus.
	 *
	 * @param sourceId - The source's id.
	 * @returns The key.
	 */
	spellAttack: (sourceId: string) => `spellAttack:${sourceId}`,
	/**
	 * How many spells a class can prepare.
	 *
	 * @param sourceId - The class's id.
	 * @returns The key.
	 */
	prepared: (sourceId: string) => `prepared:${sourceId}`,
	/**
	 * How many hit dice of a size there are.
	 *
	 * @param die - The die ("d10").
	 * @returns The key.
	 */
	hitDice: (die: string) => `hitDice:${die}`,
	/**
	 * How many slots a pool has.
	 *
	 * @param pool - Its key in spellSlots ("1" to "9", or "pact").
	 * @returns The key.
	 */
	slots: (pool: string) => `slots:${pool}`,
} as const;

/** What a number can be set to. */
export interface NumberRange {
	min: number;
	max: number;
	/** How much one tap on − or + changes it. */
	step: number;
	/** Set when it can have a fraction (a Tiny character carries 67.5 lb). */
	fraction?: boolean;
}

/** A bonus, which can be negative. */
const BONUS: NumberRange = { min: -99, max: 99, step: 1 };
/** A score or count. */
const COUNT: NumberRange = { min: 0, max: 99, step: 1 };
/** A speed in feet, in steps of a 5-foot square. */
const FEET: NumberRange = { min: 0, max: 995, step: 5 };
/** At least 1, since the load is divided by the limit. */
const POUNDS: NumberRange = { min: 1, max: 99999, step: 5, fraction: true };

/** The numbers that can be set, by key; the ones with an id after a colon are in the second list. */
const SINGLE: Record<string, NumberRange> = {
	armorClass: COUNT,
	initiative: BONUS,
	speed: FEET,
	proficiencyBonus: COUNT,
	capacity: POUNDS,
	drag: POUNDS,
	attunement: COUNT,
};
const WITH_ID: Record<string, NumberRange> = {
	speed: FEET,
	score: { min: 1, max: 99, step: 1 },
	check: BONUS,
	save: BONUS,
	skill: BONUS,
	passive: COUNT,
	hit: BONUS,
	damage: BONUS,
	spellDc: COUNT,
	spellAttack: BONUS,
	prepared: COUNT,
	hitDice: COUNT,
	slots: COUNT,
};

/**
 * What a number can be set to.
 *
 * @param key - A key from {@link numberKeys}.
 * @returns The range, or null when the key isn't a number the sheet has.
 */
export function numberRange(key: string): NumberRange | null {
	const colon = key.indexOf(":");
	const [table, name] = colon === -1 ? [SINGLE, key] : [WITH_ID, key.slice(0, colon)];
	// An own property only, so "constructor" in a broken file isn't taken for a number.
	if (!Object.prototype.hasOwnProperty.call(table, name) || colon === key.length - 1) return null;
	return table[name];
}

/**
 * Reads the numbers set by hand from stored or imported data.
 *
 * @param raw - Any parsed JSON value.
 * @returns The known numbers, within their range and whole unless they can have a fraction; the rest is left out.
 */
export function readNumberOverrides(raw: unknown): NumberOverrides {
	const out: NumberOverrides = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
	for (const [key, value] of Object.entries(raw)) {
		const range = numberRange(key);
		if (range && typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(range.max, Math.max(range.min, range.fraction ? value : Math.trunc(value)));
	}
	return out;
}

/**
 * The numbers with one set or cleared.
 *
 * @param numbers - The numbers now.
 * @param key - The number's key.
 * @param value - What to set it to, or null to clear it.
 * @returns A new map.
 */
export function withNumber(numbers: NumberOverrides, key: string, value: number | null): NumberOverrides {
	const { [key]: _old, ...rest } = numbers;
	return value === null ? rest : { ...rest, [key]: value };
}

/**
 * The last step of a calculation: the player's number, when there is one. A
 * line makes up the difference, so the lines still add up to the total.
 *
 * @param worked - What was worked out.
 * @param key - The number's key.
 * @param numbers - The numbers set by hand.
 * @returns The breakdown as it was, or with the player's total and what it would be in `worked`.
 */
export function withHandSet<T extends Breakdown>(worked: T, key: string, numbers: NumberOverrides): T & Pick<Breakdown, "worked"> {
	const value = numbers[key];
	if (value === undefined) return worked;
	return { ...worked, total: value, worked: worked.total, parts: [...worked.parts, { label: BY_HAND_LABEL, amount: value - worked.total }] };
}

/**
 * How many slots of a pool are used, with any that don't fit in its maximum.
 *
 * @param slot - The pool, or undefined when the character doesn't have it.
 * @returns The number used.
 */
export function usedSlots(slot: SpellSlotLevel | undefined): number {
	return slot ? Math.max(0, slot.max - slot.current) + (slot.over ?? 0) : 0;
}

/**
 * A pool with a maximum and a number of slots used.
 *
 * @param max - The maximum.
 * @param used - The slots used; more than the maximum are kept as `over`.
 * @returns The pool.
 */
export function slotPool(max: number, used: number): SpellSlotLevel {
	return { current: Math.max(0, max - used), max, ...(used > max ? { over: used - max } : {}) };
}

/**
 * A pool's slots with a new maximum. Slots already used stay used.
 *
 * @param slot - The pool now, or undefined when the character doesn't have it.
 * @param max - The new maximum.
 * @returns The pool.
 */
export function withSlotMax(slot: SpellSlotLevel | undefined, max: number): SpellSlotLevel {
	return slotPool(max, usedSlots(slot));
}

/**
 * Spell slots with every pool the player set by hand at that number.
 *
 * @param slots - The slots.
 * @param numbers - The numbers set by hand.
 * @returns New slots; other pools stay as they are.
 */
export function withSlotsByHand(slots: Record<string, SpellSlotLevel>, numbers: NumberOverrides): Record<string, SpellSlotLevel> {
	const out = { ...slots };
	for (const [key, max] of Object.entries(numbers)) {
		if (!key.startsWith("slots:")) continue;
		const pool = key.slice("slots:".length);
		out[pool] = withSlotMax(slots[pool], max);
	}
	return out;
}

/**
 * Spell slots after the numbers set by hand changed: pools set by hand get
 * their number, and pools no longer set go back to what they were, or to what
 * the classes give after a level-up since.
 *
 * @param slots - The slots now.
 * @param before - The numbers set by hand before the change.
 * @param after - The numbers after it.
 * @param worked - The slots the classes give.
 * @returns New slots.
 */
export function slotsAfterNumbers(
	slots: Record<string, SpellSlotLevel>,
	before: NumberOverrides,
	after: NumberOverrides,
	worked: Record<string, SpellSlotLevel>,
): Record<string, SpellSlotLevel> {
	const out = { ...slots };
	for (const key of Object.keys(before)) {
		if (!key.startsWith("slots:") || key in after) continue;
		const pool = key.slice("slots:".length);
		// A level-up works the pools out again without `own`, so then the classes decide.
		const own = slots[pool]?.own;
		const max = own === undefined ? worked[pool]?.max : own;
		if (typeof max === "number") out[pool] = withSlotMax(slots[pool], max);
		else delete out[pool];
	}
	const set = withSlotsByHand(out, after);
	for (const key of Object.keys(after)) {
		if (!key.startsWith("slots:")) continue;
		const pool = key.slice("slots:".length);
		const own = key in before ? slots[pool]?.own : (slots[pool]?.max ?? null);
		if (own !== undefined) set[pool] = { ...set[pool], own };
	}
	return set;
}

/**
 * Drops the numbers of copied and custom skill rows that are gone, so a new
 * copy with the same ability doesn't start with the old one's number.
 *
 * @param numbers - The numbers set by hand.
 * @param before - The skill entries before the change.
 * @param after - The entries after it.
 * @returns The numbers to keep (the same object when nothing goes).
 */
export function withoutLostSkills(numbers: NumberOverrides, before: readonly SkillEntry[], after: readonly SkillEntry[]): NumberOverrides {
	const kept = new Set(after.map((e) => e.id));
	// A standard skill or tool without an entry still has its row, so its number stays.
	const gone = before.filter((e) => e.id !== e.baseKey && !kept.has(e.id)).map((e) => numberKeys.skill(e.id));
	return gone.reduce((now, key) => (key in now ? withNumber(now, key, null) : now), numbers);
}
