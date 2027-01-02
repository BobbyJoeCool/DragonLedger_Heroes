/**
 * Reads what a condition does to the character from its rules text, the same
 * way engine/featureText, itemEffects and spellEffects do. A custom condition
 * works the same by using these sentences (capitals don't matter):
 *
 * - "You have Disadvantage on attack rolls and ability checks." and everything
 *   else engine/advantageText reads: "Attack rolls against you have Advantage",
 *   "You automatically fail Strength and Dexterity saving throws".
 * - "Your Speed is 0 and can't increase."
 * - "You have the Incapacitated condition." brings that condition's effects too.
 * - Every sentence that works for a spell on the character, said about "you".
 *
 * When the Compendium doesn't have a condition's text (its source was
 * deleted), the 2024 rules' own conditions still work from the short version
 * kept here. Exhaustion has its own rules (engine/conditions).
 * Pure functions, no side effects.
 */

import type { CharacterClass, ConditionEntry, FeatureOverride } from "../types/character";
import type { ContentCondition } from "../types/content";
import type { MechanicalEffect } from "../types/mechanicalEffects";
import { effectKind, sentencesOf, type SourcedEffect, type TextContext } from "./featureText";
import { conditionKey } from "./rolls";
import { readSpellStatement } from "./spellEffects";

/** The start of a source key for a condition's effects; the rest is the condition's content id. */
const CONDITION_PREFIX = "condition:";

/** "You have the Incapacitated and Prone conditions" */
const ALSO_HAVE = /^you have the (.+) conditions?$/;
const STOPPED = /^your speed is 0(?: and can't increase)?$/;
/** Prone, after "An attack roll against you has Advantage if the attacker is within 5 feet of you". */
const OTHERWISE = /^otherwise, (?:that|the) attack roll has (advantage|disadvantage)$/;
/** Invisible, after what it does to attack rolls. */
const WHEN_SEEN = /^if a creature can (?:somehow )?see you, you don't gain this benefit against that creature$/;
/** Between two things a sentence says about the character. */
const NEXT_PART = /,? and (?=your? )/;

/** What the 2024 rules' conditions do that the sheet counts, for when their text isn't there. A Map, since a custom name can be anything ("Constructor"). */
const RULES_TEXT: ReadonlyMap<string, string> = new Map(
	Object.entries({
		blinded: "Attack rolls against you have Advantage, and your attack rolls have Disadvantage.",
		frightened: "You have Disadvantage on ability checks and attack rolls while the source of fear is within line of sight.",
		grappled: "Your Speed is 0 and can't increase. You have Disadvantage on attack rolls against any target other than the grappler.",
		incapacitated: "If you're Incapacitated when you roll Initiative, you have Disadvantage on the roll.",
		invisible: "If you're Invisible when you roll Initiative, you have Advantage on the roll. Attack rolls against you have Disadvantage, and your attack rolls have Advantage. If a creature can somehow see you, you don't gain this benefit against that creature.",
		paralyzed: "You have the Incapacitated condition. Your Speed is 0 and can't increase. You automatically fail Strength and Dexterity saving throws. Attack rolls against you have Advantage.",
		petrified: "You have the Incapacitated condition. Your Speed is 0 and can't increase. Attack rolls against you have Advantage. You automatically fail Strength and Dexterity saving throws. You have Resistance to all damage.",
		poisoned: "You have Disadvantage on attack rolls and ability checks.",
		prone: "You have Disadvantage on attack rolls. An attack roll against you has Advantage if the attacker is within 5 feet of you. Otherwise, that attack roll has Disadvantage.",
		restrained: "Your Speed is 0 and can't increase. Attack rolls against you have Advantage, and your attack rolls have Disadvantage. You have Disadvantage on Dexterity saving throws.",
		stunned: "You have the Incapacitated condition. You automatically fail Strength and Dexterity saving throws. Attack rolls against you have Advantage.",
		unconscious: "You have the Incapacitated and Prone conditions. Your Speed is 0 and can't increase. Attack rolls against you have Advantage. You automatically fail Strength and Dexterity saving throws.",
	}),
);

/** One effect of a condition. */
interface ConditionEffect extends SourcedEffect {
	/** The condition whose text says it: this one, or one it brings. */
	origin: string;
}

/** Condition rows by content id. */
export type ConditionRows = Record<string, ContentCondition>;

/**
 * The key a condition's switches are kept under in the character's settings.
 *
 * @param conditionId - The condition's content id.
 * @returns The key.
 */
export function conditionSourceKey(conditionId: string): string {
	return `${CONDITION_PREFIX}${conditionId}`;
}

/**
 * The condition a source key is about.
 *
 * @param key - The key, from {@link conditionSourceKey}.
 * @returns Its content id, or null when the key isn't a condition's.
 */
export function conditionOfSource(key: string): string | null {
	return key.startsWith(CONDITION_PREFIX) ? key.slice(CONDITION_PREFIX.length) : null;
}

/**
 * A condition's name: its row's, or a tidied id.
 *
 * @param id - The condition's content id.
 * @param rows - Every condition row.
 * @returns The name.
 */
export function nameOfCondition(id: string, rows: Iterable<ContentCondition>): string {
	for (const row of rows) if (row.id === id) return row.name;
	const key = conditionKey(id);
	return key.charAt(0).toUpperCase() + key.slice(1);
}

/** A condition, and the text its effects are read from. */
interface FoundCondition {
	/** Its rules key ("prone"), or the last part of a custom one's id. */
	key: string;
	name: string;
	/** Its row's text, or the short version of the rules' own; "" when the sheet knows nothing about it. */
	text: string;
	/** What tells it apart, however it was named: its row's id, or its key without a row. */
	origin: string;
}

/**
 * Finds a condition by id.
 *
 * @param id - Its content id, or its rules key.
 * @param rows - Condition rows by content id.
 * @returns The condition; without a row, what the rules say about its key.
 */
function findById(id: string, rows: ConditionRows): FoundCondition {
	const key = conditionKey(id);
	const all = Object.values(rows);
	const row = all.find((r) => r.id === id) ?? all.find((r) => conditionKey(r.id) === key);
	return { key, name: row?.name ?? nameOfCondition(id, []), text: row?.description || (RULES_TEXT.get(key) ?? ""), origin: row?.id ?? key };
}

/**
 * Finds the condition another one's text names.
 *
 * @param name - The name, as {@link sentencesOf} writes it.
 * @param rows - Condition rows by content id.
 * @returns The condition: the rules' own first, then a custom one, then a deleted one a character still has. Null when there's none.
 */
function findByName(name: string, rows: ConditionRows): FoundCondition | null {
	const all = Object.values(rows);
	if (RULES_TEXT.has(name) || all.some((r) => conditionKey(r.id) === name)) return findById(name, rows);
	// A custom condition's id doesn't say its name. Written the way sentences are, so quotes and the like can't differ.
	const named = all.filter((r) => sentencesOf(r.name).join(". ") === name);
	const row = named.find((r) => !r.deletedAt) ?? named[0];
	return row ? findById(row.id, rows) : null;
}

/**
 * The conditions part of a sentence says the character also has.
 *
 * @param part - The part: "you have the incapacitated and prone conditions".
 * @param rows - Condition rows by content id.
 * @returns The conditions found (at least one), or null when the part says something else.
 */
function alsoHas(part: string, rows: ConditionRows): FoundCondition[] | null {
	const names = ALSO_HAVE.exec(part)?.[1];
	if (!names) return null;
	// A custom name can have "and" or a comma in it, so the whole is tried first.
	const whole = findByName(names, rows);
	const found = whole ? [whole] : names.split(/,? and |, /).flatMap((name) => findByName(name, rows) ?? []);
	return found.length ? found : null;
}

/**
 * The conditions a condition brings, itself included: Stunned brings Incapacitated, and so does a custom one
 * that says "You have the Incapacitated condition".
 *
 * @param id - The condition's content id.
 * @param rows - Condition rows by content id.
 * @returns What tells each apart (its row's id, or its key without a row), by key ("stunned", "incapacitated").
 */
export function conditionsWithin(id: string, rows: ConditionRows): Map<string, string> {
	const found = new Map<string, string>();
	/**
	 * Adds a condition and everything it brings; one already added ends it, so two can name each other.
	 *
	 * @param c - The condition.
	 */
	const add = (c: FoundCondition) => {
		if (found.has(c.key)) return;
		found.set(c.key, c.origin);
		for (const sentence of sentencesOf(c.text)) for (const part of sentence.split(NEXT_PART)) alsoHas(part, rows)?.forEach(add);
	};
	add(findById(id, rows));
	return found;
}

/**
 * Reads everything a condition does to the character.
 *
 * @param id - The condition's content id.
 * @param rows - Condition rows by content id.
 * @param ctx - The levels that decide its numbers.
 * @returns The effects, each once, its own before those of the conditions it brings.
 */
export function readCondition(id: string, rows: ConditionRows, ctx: TextContext): MechanicalEffect[] {
	return readWithOrigin(findById(id, rows), rows, ctx).map((e) => e.effect);
}

/**
 * Reads a condition's effects, each with the condition whose text says it.
 *
 * @param condition - The condition.
 * @param rows - Condition rows by content id.
 * @param ctx - The levels that decide its numbers.
 * @param seen - The conditions this one is part of, so two that name each other end.
 * @returns The effects, each once, its own before those of the conditions it brings.
 */
function readWithOrigin({ key, name, text, origin }: FoundCondition, rows: ConditionRows, ctx: TextContext, seen: readonly string[] = []): Pick<ConditionEffect, "effect" | "origin">[] {
	// The capsule counts Exhaustion, by level.
	if (key === "exhaustion" || seen.includes(key)) return [];
	const own: MechanicalEffect[] = [];
	const brought: Pick<ConditionEffect, "effect" | "origin">[] = [];
	for (const sentence of sentencesOf(text)) {
		if (WHEN_SEEN.test(sentence)) {
			// Said on the line about attackers. The character's own advantage still counts by itself: most targets can't see them.
			for (const effect of own) if (effect.type === "AttacksAgainst" && !effect.when) effect.when = "unless the attacker can see you";
			continue;
		}
		const otherwise = OTHERWISE.exec(sentence)?.[1];
		if (otherwise) {
			own.push({ type: "AttacksAgainst", id: "text-against-otherwise", state: otherwise as "advantage" | "disadvantage", when: "if the attacker is farther away" });
			continue;
		}
		for (const part of sentence.split(NEXT_PART)) {
			const also = alsoHas(part, rows);
			if (also) brought.push(...also.flatMap((other) => readWithOrigin(other, rows, ctx, [...seen, key])));
			else if (STOPPED.test(part)) own.push({ type: "SpeedModifier", id: "text-stopped", mode: "walk", amount: 0, operation: "multiply" });
			else own.push(...(readSpellStatement(part, name, {}, ctx) ?? []));
		}
	}
	// Stunned and Paralyzed both bring Incapacitated; within one condition the same thing counts once.
	const kinds = new Set<string>();
	return [...own.map((effect) => ({ effect, origin })), ...brought].filter(({ effect }) => {
		const kind = effectKind(effect);
		return !kinds.has(kind) && !!kinds.add(kind);
	});
}

/**
 * Every effect of a character's conditions, switched off or not.
 *
 * @param conditions - The conditions they have.
 * @param rows - Condition rows by content id.
 * @param classes - The character's classes.
 * @param overrides - The player's switches (see {@link conditionSourceKey}).
 * @returns The effects, the conditions in order.
 */
export function conditionEffectList(
	conditions: readonly ConditionEntry[],
	rows: ConditionRows,
	classes: readonly Pick<CharacterClass, "level">[],
	overrides?: Record<string, FeatureOverride>,
): ConditionEffect[] {
	const ctx: TextContext = { level: classes.reduce((sum, c) => sum + c.level, 0), classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map() };
	return conditions.flatMap(({ conditionContentId: id }) => {
		const source = { kind: "condition" as const, key: conditionSourceKey(id), name: nameOfCondition(id, Object.values(rows)) };
		const o = overrides?.[source.key];
		return readWithOrigin(findById(id, rows), rows, ctx).map(({ effect, origin }) => {
			const effectKey = effectKind(effect);
			return { effect, source, effectKey, origin, off: !!o?.switchedOff || !!o?.effectsOff?.includes(effectKey) };
		});
	});
}

/**
 * The effects of a character's conditions that count: the ones not switched off, each once. Stunned and
 * Paralyzed both bring Incapacitated, and the character can have that one by itself too.
 *
 * @param args - The conditions, rows, classes and switches, as {@link conditionEffectList} takes them.
 * @returns The effects.
 */
export function countingConditionEffects(...args: Parameters<typeof conditionEffectList>): SourcedEffect[] {
	const on = conditionEffectList(...args).filter((e) => !e.off);
	const [, rows] = args;
	/**
	 * Whether the condition an effect is listed under is the one whose text says it.
	 *
	 * @param e - The effect.
	 * @returns False when that condition only brings it.
	 */
	const direct = (e: ConditionEffect) => e.origin === findById(conditionOfSource(e.source.key) ?? "", rows).origin;
	const taken = new Set<string>();
	const counting = new Set<ConditionEffect>();
	// The condition's own badge comes first, so the breakdown names it.
	for (const e of [...on.filter(direct), ...on.filter((x) => !direct(x))]) {
		const id = `${e.origin}|${e.effectKey}`;
		if (!taken.has(id)) counting.add(e);
		taken.add(id);
	}
	return on.filter((e) => counting.has(e));
}
