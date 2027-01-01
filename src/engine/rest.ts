/**
 * Short and long rests (2024 rules) for the rest screens: what a rest will
 * change, as before → after lines, and the state after applying all of them
 * or (for an interrupted long rest) only the ones chosen. Pure functions.
 *
 * - Short rest: resources that reset on a short rest, and items that recharge
 *   on one. (Hit dice are spent on the Short rest screen.) Active spells lose 1 hour.
 * - Long rest: HP to the maximum, Temp HP gone, all hit dice and spell slots
 *   back, species free casts back, every short- and long-rest resource back,
 *   items that recharge on a long rest, Exhaustion −1, timed conditions end,
 *   active spells lose 8 hours, death saves reset. It needs at least 1 HP.
 */

import { RestType, type CharacterState, type ClassResourcePool, type InventoryEntry } from "../types/character";
import type { ContentItem } from "../types/content";
import type { ResolvedEffects } from "./mechanicalEffects";
import { REST_HOURS, activeSpellName, activeSpellsOf, passHours, timeAfterHours, timeLabel } from "./activeSpells";
import { clearConditionsOnRest, recoverExhaustion } from "./conditions";
import { usedSlots } from "./byHand";
import { recoverSpellSlots } from "./spells";
import { recoverFreeCasts } from "./freeCasts";
import { itemName, rechargeItems } from "./inventory";

/** One thing a rest changes, shown before → after. */
export interface RestLine {
	/** Stable key, used to choose lines in an interrupted rest ("hp", "resource:channel-divinity", "item:<entry id>", "spell:<active spell id>"). */
	key: string;
	label: string;
	before: string;
	after: string;
}

/** What a rest needs besides the state. */
export interface RestContext {
	resolved: ResolvedEffects;
	maxHp: number;
	/** Content rows by id, for item charges. */
	items: Record<string, ContentItem>;
	/** Total hit dice (character level). */
	hitDiceTotal: number;
}

/**
 * Whether a resource comes back on this rest.
 *
 * @param resetOn - The resource's reset ("shortRest", "longRest", "dawn", "never").
 * @param restType - The rest.
 * @returns True when it resets.
 */
function resets(resetOn: string, restType: RestType.Short | RestType.Long): boolean {
	return resetOn === "shortRest" || (resetOn === "longRest" && restType === RestType.Long);
}

/**
 * The resource pools that would come back on a rest and aren't full.
 *
 * @param state - The state.
 * @param restType - The rest.
 * @param resolved - Resolved feature effects.
 * @returns One line per pool.
 */
function resourceLines(state: CharacterState, restType: RestType.Short | RestType.Long, resolved: ResolvedEffects): RestLine[] {
	const lines: RestLine[] = [];
	for (const r of resolved.resources) {
		const pool = state.classResources[r.resourceKey];
		if (!pool || pool.current >= pool.max || !resets(r.resetOn, restType)) continue;
		lines.push({ key: `resource:${r.resourceKey}`, label: r.displayName, before: String(pool.current), after: String(pool.max) });
	}
	return lines;
}

/**
 * Items whose charges would come back on a rest and aren't full.
 *
 * @param state - The state.
 * @param restType - The rest.
 * @param items - Content rows by id.
 * @returns One line per item.
 */
function itemLines(state: CharacterState, restType: RestType.Short | RestType.Long, items: Record<string, ContentItem>): RestLine[] {
	const after = rechargeItems(state.inventory, restType, new Map(Object.entries(items)));
	const lines: RestLine[] = [];
	state.inventory.forEach((e, i) => {
		const now = after[i];
		if (!e.charges || !now.charges || now.charges.current === e.charges.current) return;
		const item = items[e.itemContentId] ?? null;
		lines.push({
			key: `item:${e.id}`,
			label: `${itemName(e, item)} charges`,
			before: `${e.charges.current}/${e.charges.max}`,
			after: `${now.charges.current}/${now.charges.max}`,
		});
	});
	return lines;
}

/**
 * Active spells that end or have less time left after a rest.
 *
 * @param state - The state.
 * @param restType - The rest.
 * @returns One line per spell that has a timer.
 */
function spellLines(state: CharacterState, restType: RestType.Short | RestType.Long): RestLine[] {
	return activeSpellsOf(state).flatMap((s) => {
		if (!s.timeLeft) return [];
		const left = timeAfterHours(s.timeLeft, REST_HOURS[restType]);
		return [{ key: `spell:${s.id}`, label: activeSpellName(s), before: timeLabel(s.timeLeft)!, after: timeLabel(left) ?? "ends" }];
	});
}

/**
 * Writes spell slots for a line ("1st 1/4 · 2nd 0/2"). Used slots that no longer fit in a
 * lowered maximum are named too ("1st 0/0, 2 more used"): they count again when it's raised.
 *
 * @param slots - The slots.
 * @returns The text.
 */
function slotsText(slots: CharacterState["spellSlots"]): string {
	return Object.entries(slots)
		.filter(([, s]) => s.max > 0 || s.over)
		.sort(([a], [b]) => (a === "pact" ? 10 : Number(a)) - (b === "pact" ? 10 : Number(b)))
		.map(([k, s]) => `${k === "pact" ? "Pact" : ordinal(Number(k))} ${s.current}/${s.max}${s.over ? `, ${s.over} more used` : ""}`)
		.join(" · ");
}

/**
 * A number's ordinal ("1st", "2nd", "3rd", "4th").
 *
 * @param n - The number.
 * @returns The ordinal.
 */
function ordinal(n: number): string {
	return `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
}

/**
 * Lists what a rest will change.
 *
 * @param state - The state.
 * @param restType - RestType.Short or RestType.Long.
 * @param ctx - Resolved effects, max HP, items and the hit dice total.
 * @returns The lines, in display order; empty when nothing would change.
 */
export function restPlan(state: CharacterState, restType: RestType.Short | RestType.Long, ctx: RestContext): RestLine[] {
	if (restType === RestType.Short) return [...resourceLines(state, restType, ctx.resolved), ...itemLines(state, restType, ctx.items), ...spellLines(state, restType)];
	const lines: RestLine[] = [];
	if (state.currentHp < ctx.maxHp) lines.push({ key: "hp", label: "Hit points", before: String(state.currentHp), after: String(ctx.maxHp) });
	const spent = Object.values(state.hitDiceUsed ?? {}).reduce((a, b) => a + b, 0);
	if (spent > 0) {
		lines.push({ key: "hitDice", label: "Hit dice", before: String(Math.max(0, ctx.hitDiceTotal - spent)), after: `${ctx.hitDiceTotal} (all)` });
	}
	const slots = recoverSpellSlots(state.spellSlots, RestType.Long);
	if (Object.values(state.spellSlots).some((s) => usedSlots(s) > 0)) {
		lines.push({ key: "slots", label: "Spell slots", before: slotsText(state.spellSlots), after: slotsText(slots) || "all back" });
	}
	if (recoverFreeCasts(state.knownSpells ?? []).changed) lines.push({ key: "freeCasts", label: "Free casts", before: "used", after: "refreshed" });
	lines.push(...resourceLines(state, restType, ctx.resolved));
	lines.push(...itemLines(state, restType, ctx.items));
	const exhaustion = recoverExhaustion(state.exhaustionLevel, RestType.Long);
	if (exhaustion < state.exhaustionLevel) {
		lines.push({ key: "exhaustion", label: "Exhaustion", before: String(state.exhaustionLevel), after: String(exhaustion) });
	}
	if (clearConditionsOnRest(state.conditions, RestType.Long).length < state.conditions.length) {
		lines.push({ key: "conditions", label: "Timed conditions", before: "active", after: "end" });
	}
	lines.push(...spellLines(state, restType));
	if (state.tempHp > 0) lines.push({ key: "tempHp", label: "Temp HP", before: String(state.tempHp), after: "cleared" });
	return lines;
}

/**
 * Applies a rest: every line of its plan, or only the chosen keys (an interrupted long rest).
 *
 * @param state - The state.
 * @param restType - RestType.Short or RestType.Long.
 * @param ctx - Resolved effects, max HP, items and the hit dice total.
 * @param keys - Line keys to apply; omit for all.
 * @returns The state after.
 */
export function applyRest(
	state: CharacterState,
	restType: RestType.Short | RestType.Long,
	ctx: RestContext,
	keys?: ReadonlySet<string>,
): CharacterState {
	/**
	 * Whether a line is applied.
	 *
	 * @param key - The line's key.
	 * @returns True when chosen (or no choice was made).
	 */
	const on = (key: string) => !keys || keys.has(key);
	const classResources: Record<string, ClassResourcePool> = { ...state.classResources };
	for (const r of ctx.resolved.resources) {
		const pool = classResources[r.resourceKey];
		if (pool && resets(r.resetOn, restType) && on(`resource:${r.resourceKey}`)) classResources[r.resourceKey] = { ...pool, current: pool.max };
	}
	const recharged = rechargeItems(state.inventory, restType, new Map(Object.entries(ctx.items)));
	const inventory: InventoryEntry[] = state.inventory.map((e, i) => (on(`item:${e.id}`) ? recharged[i] : e));
	let next: CharacterState = passHours({ ...state, classResources, inventory }, REST_HOURS[restType], (s) => on(`spell:${s.id}`));
	if (restType === RestType.Short) return next;
	if (on("hp")) next = { ...next, currentHp: Math.max(next.currentHp, ctx.maxHp) };
	if (on("tempHp")) next = { ...next, tempHp: 0 };
	if (on("hitDice")) next = { ...next, hitDiceUsed: {} };
	if (on("slots")) next = { ...next, spellSlots: recoverSpellSlots(next.spellSlots, RestType.Long) };
	if (on("freeCasts")) {
		const free = recoverFreeCasts(next.knownSpells ?? []);
		if (free.changed) next = { ...next, knownSpells: free.known };
	}
	if (on("exhaustion")) next = { ...next, exhaustionLevel: recoverExhaustion(next.exhaustionLevel, RestType.Long) };
	if (on("conditions")) next = { ...next, conditions: clearConditionsOnRest(next.conditions, RestType.Long) };
	return { ...next, deathSaveSuccesses: 0, deathSaveFailures: 0 };
}

/**
 * Whether a long rest can be taken: it needs at least 1 HP (2024 rules).
 *
 * @param state - The state.
 * @returns True with 1 HP or more.
 */
export function canLongRest(state: Pick<CharacterState, "currentHp">): boolean {
	return state.currentHp > 0;
}
