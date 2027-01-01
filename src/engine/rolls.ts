/**
 * The roll engine behind every roll popup (docs/UI_DESIGN.md, "Interaction
 * rules → Rolls"): d20 tests with advantage and disadvantage, what of it the
 * character's own effects give, saves that fail by themselves, Exhaustion's
 * penalty, and damage rolls under each critical-hit rule.
 *
 * Pure functions. Dice come from {@link rollDie}, which uses Math.random.
 */

import type { CritRule } from "../types/character";
import { rollDice, rollDie, type AdvantageState } from "./dice";
import { EXHAUSTION_EFFECTS } from "./conditions";
import type { DiceBonus, EffectSource, RollAdvantage, SaveFailure } from "./mechanicalEffects";
import { situationText } from "./situationText";

/** What kind of d20 test is being rolled; decides which effects apply. */
export type D20TestKind = "attack" | "check" | "save" | "initiative" | "deathSave";

/** One labelled part of a bonus, shown in breakdowns ("Strength modifier +4"). */
export interface BonusPart {
	label: string;
	amount: number;
	/** The feature or item it comes from, when the player can open it. */
	source?: EffectSource;
	/** The dice the amount was rolled with ("1d4", for Bless); missing for a fixed amount. */
	dice?: string;
}

/** Advantage or disadvantage from one source, with the reason shown to the player. */
export interface AdvantageSource {
	state: Exclude<AdvantageState, null>;
	reason: string;
}

/** Advantage or disadvantage that depends on what the roll is for, which only the player knows. */
export interface AdvantageSituation extends AdvantageSource {
	/** Tells the situations of a roll apart. */
	key: string;
	/** When it counts, in the rules' words ("against spells"). */
	when: string;
}

/** What a d20 test is, for finding what applies to it. */
export interface D20Test {
	kind: D20TestKind;
	/** The ability of a check or save ("DEX"). Initiative is always a Dexterity check. */
	ability?: string;
	/** For a skill check, the skill ("stealth"). */
	skillKey?: string;
	/** The save is to keep concentrating, so what helps with that counts by itself. */
	concentration?: boolean;
	/** The character is Incapacitated now, which stops some advantage (Danger Sense). */
	incapacitated?: boolean;
}

/**
 * Turns a condition content id into its rules key: "poisoned" and
 * "srd-2024_poisoned" both give "poisoned".
 *
 * @param conditionId - The condition's content id.
 * @returns The lowercase key after any source prefix.
 */
export function conditionKey(conditionId: string): string {
	const parts = conditionId.toLowerCase().split("_");
	return parts[parts.length - 1];
}

/**
 * Whether advantage on some roll covers a test.
 *
 * @param a - The advantage.
 * @param test - The test.
 * @returns True when the test is one of its rolls.
 */
function covers(a: Pick<RollAdvantage, "roll" | "ability" | "skillKey">, test: D20Test): boolean {
	switch (a.roll) {
		case "d20":
			return true;
		case "save":
			// A Death Saving Throw is a saving throw without an ability.
			return test.kind === "save" ? !a.ability || a.ability === test.ability : test.kind === "deathSave" && !a.ability;
		case "check":
			if (test.kind !== "check" && test.kind !== "initiative") return false;
			if (a.skillKey !== undefined) return a.skillKey === test.skillKey;
			return !a.ability || a.ability === (test.kind === "initiative" ? "DEX" : test.ability);
		default:
			return a.roll === test.kind;
	}
}

/** "To maintain concentration", for every concentration save and not only some of them. */
const ANY_CONCENTRATION = /^to (?:maintain|keep) (?:your )?concentration(?: on (?:an?|any) spells?)?(?: when you take damage)?$/;

/**
 * The advantage and disadvantage a d20 test has: what always applies, and what
 * depends on the situation. Sources that give the same in the same situation are one entry.
 *
 * @param advantages - What the character's features, items, spells and conditions give.
 * @param test - The test.
 * @returns The sources that count by themselves, and the situations the player can add.
 */
export function advantageForTest(advantages: readonly RollAdvantage[], test: D20Test): { always: AdvantageSource[]; situations: AdvantageSituation[] } {
	const always: AdvantageSource[] = [];
	const situations = new Map<string, AdvantageSituation>();
	for (const a of advantages) {
		if (!covers(a, test) || (a.unlessIncapacitated && test.incapacitated)) continue;
		const reason = a.source?.name ?? "An effect";
		if (!a.when || (test.concentration && ANY_CONCENTRATION.test(a.when))) {
			if (!always.some((x) => x.state === a.state && x.reason === reason)) always.push({ state: a.state, reason });
			continue;
		}
		const key = `${a.state}:${a.when}`;
		const same = situations.get(key);
		if (!same) situations.set(key, { key, state: a.state, when: a.when, reason });
		else if (!same.reason.split(", ").includes(reason)) same.reason += `, ${reason}`;
	}
	return { always, situations: [...situations.values()] };
}

/**
 * What makes a saving throw fail whatever is rolled (Paralyzed, for Strength and Dexterity).
 *
 * @param failures - What the character's effects say about failing saves.
 * @param test - The test.
 * @returns The names of the causes; none when the roll decides.
 */
export function automaticFailures(failures: readonly SaveFailure[], test: D20Test): string[] {
	if (test.kind !== "save") return [];
	return [...new Set(failures.flatMap((f) => (f.abilities.some((a) => a === test.ability) ? [f.source?.name ?? "An effect"] : [])))];
}

/**
 * Says what a situation is and gives, for its button: "Against spells: Advantage".
 *
 * @param situation - The situation.
 * @returns The label.
 */
export function situationLabel({ when, state }: Pick<AdvantageSituation, "when" | "state">): string {
	const text = situationText(when);
	return `${text[0].toUpperCase()}${text.slice(1)}: ${state === "advantage" ? "Advantage" : "Disadvantage"}`;
}

/**
 * Combines advantage sources by the rules: any advantage and any
 * disadvantage cancel out, however many of each there are.
 *
 * @param sources - Every source that applies.
 * @returns The resulting state, or null for a straight roll.
 */
export function combineAdvantage(sources: AdvantageSource[]): AdvantageState {
	const adv = sources.some((s) => s.state === "advantage");
	const dis = sources.some((s) => s.state === "disadvantage");
	if (adv && !dis) return "advantage";
	if (dis && !adv) return "disadvantage";
	return null;
}

/**
 * Writes the sentence a roll popup shows about automatic advantage, e.g.
 * "Rolled with disadvantage: Poisoned." or, when sources cancel,
 * "Advantage and disadvantage cancel: Invisible, Poisoned."
 *
 * @param sources - The sources that applied.
 * @returns The sentence, or null when there were none.
 */
export function describeAdvantage(sources: AdvantageSource[]): string | null {
	if (sources.length === 0) return null;
	const reasons = sources.map((s) => s.reason).join(", ");
	const state = combineAdvantage(sources);
	if (state === null) return `Advantage and disadvantage cancel: ${reasons}.`;
	return `Rolled with ${state}: ${reasons}.`;
}

/**
 * The bonus parts Exhaustion adds to a d20 test (2024: −2 per level).
 *
 * @param exhaustionLevel - Current Exhaustion level, 0–6.
 * @param setByHand - Whether the roll's bonus was set by hand.
 * @returns One "Exhaustion" part, or none at level 0.
 */
export function exhaustionParts(exhaustionLevel: number, setByHand = false): BonusPart[] {
	// The player's own number is the last word (engine/byHand), so nothing comes off it.
	if (setByHand) return [];
	const penalty = EXHAUSTION_EFFECTS.d20Penalty(exhaustionLevel);
	return penalty > 0 ? [{ label: `Exhaustion ${exhaustionLevel}`, amount: -penalty }] : [];
}

/**
 * The dice that are rolled along with a d20 test (Bless, Bane, Guidance).
 *
 * @param bonuses - The character's dice, from their effects.
 * @param kind - The kind of test. Initiative is an ability check.
 * @param skillKey - For a skill check, the skill ("stealth").
 * @returns The ones that apply.
 */
export function diceForTest(bonuses: readonly DiceBonus[], kind: D20TestKind, skillKey?: string): DiceBonus[] {
	const target = kind === "initiative" ? "check" : kind === "deathSave" ? "save" : kind;
	return bonuses.filter((b) => b.target === target && (b.skillKey === undefined || b.skillKey === skillKey));
}

/**
 * Rolls the dice that go with a d20 test.
 *
 * @param bonuses - The dice, from {@link diceForTest}.
 * @returns A part for each, named after what gives it: "Bless (1d4)".
 */
export function rollBonusDice(bonuses: readonly DiceBonus[]): BonusPart[] {
	return bonuses.map(({ dice, subtract, source }) => {
		const rolled = (parseDamageFormula(dice)?.dice ?? []).reduce((sum, d) => sum + rollDice(d.count, d.sides).reduce((a, b) => a + b, 0), 0);
		return { label: `${source?.name ?? "Bonus"} (${dice})`, amount: subtract ? -rolled : rolled, dice, ...(source ? { source } : {}) };
	});
}

/**
 * Says which dice will be rolled along, for the popup before a roll.
 *
 * @param bonuses - The dice that apply.
 * @returns "Bless adds 1d4 to this roll.", one sentence each, or null when there are none.
 */
export function describeBonusDice(bonuses: readonly DiceBonus[]): string | null {
	const lines = bonuses.map(({ dice, subtract, damageType, source }) => {
		const what = `${dice}${damageType ? ` ${damageType}` : ""}`;
		return `${source?.name ?? "An effect"} ${subtract ? `takes ${what} off` : `adds ${what} to`} this roll.`;
	});
	return lines.length ? lines.join(" ") : null;
}

/** The outcome of a d20 test. */
export interface D20TestResult {
	/** Both d20s for advantage or disadvantage, otherwise one. */
	dice: number[];
	/** Index into dice of the one that counts. */
	keptIndex: number;
	/** The d20 that counts. */
	natural: number;
	/** Sum of every bonus part. */
	bonus: number;
	/** Natural roll plus bonus. */
	total: number;
	/** The bonus parts, for breakdowns and Roll history. */
	parts: BonusPart[];
	/** Advantage state the roll used. */
	advantage: AdvantageState;
	/** Automatic sources that were applied, for the popup's reason line. */
	sources: AdvantageSource[];
	isNat20: boolean;
	isNat1: boolean;
}

/**
 * Rolls a d20 test.
 *
 * @param parts - Bonus parts to add (modifier, proficiency, Exhaustion...).
 * @param chosen - Advantage the player chose (long press), or null.
 * @param sources - Automatic sources (from the character's effects) to combine with the choice.
 * @returns The result.
 */
export function rollD20Test(
	parts: BonusPart[],
	chosen: AdvantageState = null,
	sources: AdvantageSource[] = [],
): D20TestResult {
	return readD20Test([rollDie(20)], parts, chosen, sources);
}

/**
 * Works out a d20 test from dice already rolled, so advantage can be added to
 * a roll or taken off it without rolling it again. The first d20 always stays.
 *
 * @param rolled - The d20s so far, first one first. A second is rolled when the test needs it and it isn't there.
 * @param parts - Bonus parts to add.
 * @param chosen - Advantage the player chose, or null.
 * @param sources - The sources to combine with the choice.
 * @returns The result.
 */
export function readD20Test(rolled: readonly number[], parts: BonusPart[], chosen: AdvantageState, sources: AdvantageSource[]): D20TestResult {
	const all: AdvantageSource[] = chosen ? [{ state: chosen, reason: "Chosen" }, ...sources] : sources;
	const advantage = combineAdvantage(all);
	const dice = advantage ? [rolled[0], rolled[1] ?? rollDie(20)] : [rolled[0]];
	let keptIndex = 0;
	if (advantage === "advantage") keptIndex = dice[1] > dice[0] ? 1 : 0;
	if (advantage === "disadvantage") keptIndex = dice[1] < dice[0] ? 1 : 0;
	const natural = dice[keptIndex];
	const bonus = sumParts(parts);
	return {
		dice,
		keptIndex,
		natural,
		bonus,
		total: natural + bonus,
		parts,
		advantage,
		sources,
		isNat20: natural === 20,
		isNat1: natural === 1,
	};
}

/**
 * Adds up bonus parts.
 *
 * @param parts - The parts.
 * @returns Their sum.
 */
export function sumParts(parts: BonusPart[]): number {
	return parts.reduce((sum, p) => sum + p.amount, 0);
}

/**
 * Formats a bonus with its sign: 3 → "+3", −1 → "−1", 0 → "+0".
 *
 * @param n - The bonus.
 * @returns The signed text (with a true minus sign).
 */
export function signed(n: number): string {
	return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

/** Dice in a damage roll: count of one die size. */
export interface DiceTerm {
	count: number;
	sides: number;
}

/** A damage roll before it is rolled: "1d12 + 4 slashing". */
export interface DamageSpec {
	dice: DiceTerm[];
	modifier: number;
	damageType: string | null;
	/** What adds this part, when it isn't the attack itself ("Divine Favor"). */
	from?: string;
	/**
	 * Damage of more than one type ("2d4 + 4 slashing plus 1d6 acid"): each
	 * part is rolled and totalled on its own. dice, modifier and damageType
	 * then hold all the parts together.
	 */
	parts?: DamageSpec[];
}

/** The most dice one formula can roll; the Tarrasque's Hit Points are 33d20. Every die is rolled and shown, so a huge count would freeze the app. */
const MAX_DICE = 100;
/** The most sides a die can have. */
const MAX_SIDES = 1000;

/**
 * Reads a dice formula such as "1d12", "2d6+3" or "1d8 + 1d6 - 1".
 *
 * @param formula - The formula.
 * @returns Its dice and flat modifier, or null when it isn't a dice formula, has a die or a count of 0, or is far past any real roll.
 */
export function parseDamageFormula(formula: string): { dice: DiceTerm[]; modifier: number } | null {
	const compact = formula.replace(/\s+/g, "").replace(/−/g, "-");
	if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/i.test(compact)) return null;
	const dice: DiceTerm[] = [];
	let modifier = 0;
	for (const term of compact.match(/[+-]?[^+-]+/g) ?? []) {
		const sign = term.startsWith("-") ? -1 : 1;
		const body = term.replace(/^[+-]/, "");
		const m = body.match(/^(\d*)d(\d+)$/i);
		if (m) {
			if (sign < 0) return null;
			dice.push({ count: m[1] ? parseInt(m[1], 10) : 1, sides: parseInt(m[2], 10) });
		} else {
			modifier += sign * parseInt(body, 10);
		}
	}
	const count = dice.reduce((n, d) => n + d.count, 0);
	if (count > MAX_DICE || dice.some((d) => d.count < 1 || d.sides < 1 || d.sides > MAX_SIDES)) return null;
	return { dice, modifier };
}

/**
 * Writes dice terms as text: [{1,12}] → "1d12".
 *
 * @param dice - The dice.
 * @returns The formula, or "0" when there are none.
 */
export function formatDice(dice: DiceTerm[]): string {
	return dice.length ? dice.map((d) => `${d.count}d${d.sides}`).join(" + ") : "0";
}

/**
 * Writes a damage spec as text: "1d12 + 4 slashing".
 *
 * @param spec - The damage.
 * @returns The formula with its type.
 */
export function formatDamage(spec: DamageSpec): string {
	if (spec.parts && spec.parts.length > 1) return spec.parts.map(formatDamage).join(" plus ");
	if (spec.dice.length === 0) return spec.damageType ? `${spec.modifier} ${spec.damageType}` : String(spec.modifier);
	let text = formatDice(spec.dice);
	if (spec.modifier > 0) text += ` + ${spec.modifier}`;
	if (spec.modifier < 0) text += ` − ${Math.abs(spec.modifier)}`;
	return spec.damageType ? `${text} ${spec.damageType}` : text;
}

/** One die in a damage result. */
export interface DamageDie {
	sides: number;
	value: number;
	/** Set to its maximum by the Max dice + roll crit rule (shown in gold). */
	maxed: boolean;
}

/** The outcome of a damage roll. */
export interface DamageResult {
	dice: DamageDie[];
	/** Sum of the dice before any doubling. */
	diceTotal: number;
	modifier: number;
	total: number;
	/** The crit rule used, or null for normal damage. */
	crit: CritRule | null;
	/** The formula as rolled, e.g. "Max dice + roll: 12 + 1d12 + 4". */
	formula: string;
	/** How the total was reached, e.g. "12 (max) + (7) + 4 slashing". */
	breakdown: string;
	damageType: string | null;
	/** What adds this part, when it isn't the attack itself. */
	from?: string;
	/** Each damage type's own result, when the spec had parts. */
	parts?: DamageResult[];
}

/**
 * One part of a damage roll as text.
 *
 * @param part - Its total, damage type and what adds it.
 * @returns "9 slashing", or "3 radiant (Divine Favor)".
 */
export function damagePartText({ total, damageType, from }: Pick<DamageResult, "total" | "damageType" | "from">): string {
	return `${total}${damageType ? ` ${damageType}` : ""}${from ? ` (${from})` : ""}`;
}

/**
 * Rolls damage, as a critical hit when a crit rule is given.
 *
 * - rollTwice (2024): the damage dice are rolled twice, the modifier once.
 * - maxPlusRoll: each die counts its maximum once, plus a normal roll.
 * - double: one roll of the dice, doubled, plus the modifier.
 *
 * Flat damage (no dice) isn't changed by a critical hit. A spec with parts
 * rolls each part on its own and keeps each one's total.
 *
 * @param spec - The damage to roll.
 * @param crit - The crit rule, or null for normal damage.
 * @returns The result. The total is never below 0.
 */
export function rollDamage(spec: DamageSpec, crit: CritRule | null = null): DamageResult {
	if (spec.parts && spec.parts.length > 1) {
		const parts = spec.parts.map((p) => ({ ...rollDamage(p, crit), ...(p.from ? { from: p.from } : {}) }));
		const dice = parts.flatMap((r) => r.dice);
		return {
			dice,
			diceTotal: sum(dice),
			modifier: parts.reduce((n, r) => n + r.modifier, 0),
			total: parts.reduce((n, r) => n + r.total, 0),
			crit,
			formula: parts.map((r) => r.formula).join(" plus "),
			breakdown: parts.map(damagePartText).join(" + "),
			damageType: spec.damageType,
			parts,
		};
	}
	if (spec.dice.length === 0) {
		const flat = Math.max(0, spec.modifier);
		return { dice: [], diceTotal: 0, modifier: spec.modifier, total: flat, crit, formula: formatDamage(spec), breakdown: formatDamage(spec), damageType: spec.damageType };
	}
	/**
	 * Rolls every damage die once.
	 *
	 * @returns The dice.
	 */
	const rollAll = (): DamageDie[] =>
		spec.dice.flatMap((d) =>
			Array.from({ length: d.count }, () => ({ sides: d.sides, value: rollDie(d.sides), maxed: false })),
		);
	/**
	 * Every damage die at its maximum.
	 *
	 * @returns The dice, marked maxed.
	 */
	const maxAll = (): DamageDie[] =>
		spec.dice.flatMap((d) =>
			Array.from({ length: d.count }, () => ({ sides: d.sides, value: d.sides, maxed: true })),
		);
	const type = spec.damageType ? ` ${spec.damageType}` : "";
	const mod = spec.modifier === 0 ? "" : spec.modifier > 0 ? ` + ${spec.modifier}` : ` − ${Math.abs(spec.modifier)}`;
	/**
	 * The dice values as text ("3 + 5").
	 *
	 * @param dice - The dice.
	 * @returns The text.
	 */
	const dieList = (dice: DamageDie[]) => dice.map((d) => d.value).join(" + ");
	const doubled: DiceTerm[] = spec.dice.map((d) => ({ count: d.count * 2, sides: d.sides }));

	let dice: DamageDie[];
	let total: number;
	let formula: string;
	let breakdown: string;
	if (crit === "rollTwice") {
		dice = [...rollAll(), ...rollAll()];
		total = sum(dice) + spec.modifier;
		formula = `Roll dice twice: ${formatDice(doubled)}${mod}`;
		breakdown = `(${dieList(dice)})${mod}${type}`;
	} else if (crit === "maxPlusRoll") {
		const maxed = maxAll();
		const rolled = rollAll();
		dice = [...maxed, ...rolled];
		total = sum(dice) + spec.modifier;
		formula = `Max dice + roll: ${sum(maxed)} + ${formatDice(spec.dice)}${mod}`;
		breakdown = `${sum(maxed)} (max) + (${dieList(rolled)})${mod}${type}`;
	} else if (crit === "double") {
		dice = rollAll();
		total = sum(dice) * 2 + spec.modifier;
		formula = `Roll once and double: (${formatDice(spec.dice)} × 2)${mod}`;
		breakdown = `(${dieList(dice)}) × 2${mod}${type}`;
	} else {
		dice = rollAll();
		total = sum(dice) + spec.modifier;
		formula = formatDamage(spec);
		breakdown = `(${dieList(dice)})${mod}${type}`;
	}
	return {
		dice,
		diceTotal: sum(dice),
		modifier: spec.modifier,
		total: Math.max(0, total),
		crit,
		formula,
		breakdown,
		damageType: spec.damageType,
	};
}

/**
 * Describes a crit rule for the Critical hits setting, using a damage spec as
 * the example ("Critical: 2d12 + 4").
 *
 * @param rule - The crit rule.
 * @param example - Damage to describe it with.
 * @returns The example text.
 */
export function describeCritRule(rule: CritRule, example: DamageSpec): string {
	const mod = example.modifier ? ` + ${example.modifier}` : "";
	const maxDice = example.dice.reduce((s, d) => s + d.count * d.sides, 0);
	if (rule === "rollTwice") {
		return `Critical: ${formatDice(example.dice.map((d) => ({ count: d.count * 2, sides: d.sides })))}${mod}`;
	}
	if (rule === "maxPlusRoll") return `Critical: ${maxDice} + ${formatDice(example.dice)}${mod}`;
	return `Critical: (${formatDice(example.dice)} × 2)${mod}`;
}

/**
 * Adds up dice values.
 *
 * @param dice - The dice.
 * @returns Their sum.
 */
function sum(dice: DamageDie[]): number {
	return dice.reduce((s, d) => s + d.value, 0);
}
