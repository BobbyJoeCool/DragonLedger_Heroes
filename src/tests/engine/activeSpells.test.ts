/**
 * Tests for `src/engine/activeSpells.ts` (#98): durations, starting and
 * ending spells, the link with concentration, and time passing by End turn
 * and by rests.
 */

import { activeSpellName, addActiveSpell, endActiveSpells, spellDuration, switchesByCasting, timeLabel, toActiveSpells } from "../../engine/activeSpells";
import { endTurn, enterCombat, leaveCombat } from "../../engine/combatTurn";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { applyRest, restPlan, type RestContext } from "../../engine/rest";
import { applyUndo, describePatch, undoPatch } from "../../engine/undo";
import { dropConcentration, normalizeVitals, startConcentration, takeDamage } from "../../engine/vitals";
import { RestType, type ActiveSpell, type SpellTime } from "../../types/character";
import { state } from "../helpers/importFixtures";

/**
 * Builds an active spell cast by someone else.
 *
 * @param id - The entry's id; the spell's is the same with "s-" before it.
 * @param timeLeft - The time left.
 * @param fields - Fields that differ.
 * @returns The entry.
 */
function active(id: string, timeLeft: SpellTime | null = null, fields: Partial<ActiveSpell> = {}): ActiveSpell {
	return { id, spellId: `s-${id}`, name: id, castBy: "other", timeLeft, ...fields };
}

/** Concentrating on Bless, with it active on the character. */
const blessed = () => addActiveSpell(startConcentration(state(), { spellId: "s-bless", name: "Bless" }), active("bless", { amount: 1, unit: "minutes" }, { castBy: "self", concentration: true }));

describe("spellDuration", () => {
	it.each([
		["instantaneous", false, null],
		["", false, null],
		[null, false, null],
		["1 round", true, { amount: 1, unit: "rounds" }],
		["Concentration, up to 10 minutes", true, { amount: 10, unit: "minutes" }],
		["8 hours", true, { amount: 8, unit: "hours" }],
		["10 days", true, { amount: 240, unit: "hours" }],
		["until dispelled", true, null],
		["special", true, null],
	])("reads %p", (text, lasts, time) => {
		expect(spellDuration(text)).toEqual({ lasts, time });
	});
});

describe("starting and ending", () => {
	it("replaces the character's own earlier casting, but keeps someone else's", () => {
		let s = addActiveSpell(state(), active("mine", null, { spellId: "s", castBy: "self" }));
		s = addActiveSpell(s, active("theirs", null, { spellId: "s" }));
		s = addActiveSpell(s, active("again", null, { spellId: "s", castBy: "self" }));
		expect(s.activeSpells.map((a) => a.id)).toEqual(["theirs", "again"]);
	});

	it("keeps every casting from someone else, since each ends by itself", () => {
		const fire = { value: "fire", label: "Fire" };
		let s = addActiveSpell(state(), active("a", null, { spellId: "s", choice: fire }));
		s = addActiveSpell(s, active("b", null, { spellId: "s", choice: { value: "cold", label: "Cold" } }));
		s = addActiveSpell(s, active("c", null, { spellId: "s", choice: fire }));
		expect(s.activeSpells.map((a) => a.id)).toEqual(["a", "b", "c"]);
		expect(activeSpellName({ name: "Protection from Energy", choice: fire })).toBe("Protection from Energy (Fire)");
	});

	it("ends with the concentration that holds it, however that ends", () => {
		expect(dropConcentration(blessed()).activeSpells).toEqual([]);
		expect(startConcentration(blessed(), { spellId: "s-fly", name: "Fly" }).activeSpells).toEqual([]);
		// Cast again on someone else: the old casting is over.
		expect(startConcentration(blessed(), { spellId: "s-bless", name: "Bless" }).activeSpells).toEqual([]);
		expect(normalizeVitals({ ...blessed(), conditions: [{ conditionContentId: "srd-2024_stunned" }] })).toMatchObject({ activeSpells: [], combat: { concentration: null } });
		expect(takeDamage(blessed(), 12, 40).state).toMatchObject({ currentHp: 0, activeSpells: [] });
	});

	it("ends the concentration when it's ended itself, and leaves other spells alone", () => {
		const s = addActiveSpell(blessed(), active("shield"));
		expect(endActiveSpells(s, ["bless"])).toMatchObject({ activeSpells: [{ id: "shield" }], combat: { concentration: null } });
		expect(endActiveSpells(s, ["shield"])).toMatchObject({ activeSpells: [{ id: "bless" }], combat: { concentration: { name: "Bless" } } });
		expect(endActiveSpells(s, ["gone"])).toBe(s);
		// Someone else's spell stays when the character loses their own concentration.
		expect(dropConcentration(s).activeSpells.map((a) => a.id)).toEqual(["shield"]);
	});

	it("is undone with the change it was part of, under its own name", () => {
		const before = blessed();
		const patch = undoPatch(before, dropConcentration(before));
		expect(describePatch(patch)).toEqual(["active spells", "concentration"]);
		expect(applyUndo(dropConcentration(before), patch)).toEqual(before);
	});
});

describe("time", () => {
	it("counts minutes in rounds during combat, and ends spells with End turn", () => {
		let s = enterCombat(addActiveSpell(blessed(), active("armor", { amount: 8, unit: "hours" })), 12);
		expect(s.activeSpells.map((a) => a.timeLeft)).toEqual([{ amount: 10, unit: "rounds" }, { amount: 8, unit: "hours" }]);
		// Started during combat, so it's in rounds from the start.
		s = addActiveSpell(s, active("shield", { amount: 1, unit: "rounds" }));
		s = addActiveSpell(s, active("faith", { amount: 10, unit: "minutes" }));
		expect(s.activeSpells[3].timeLeft).toEqual({ amount: 100, unit: "rounds" });
		let turn = endTurn(s);
		expect(turn.endedSpells).toMatchObject([{ id: "shield", timeLeft: { amount: 1, unit: "rounds" } }]);
		expect(turn.state.activeSpells.map((a) => a.timeLeft?.amount)).toEqual([9, 8, 99]);
		for (let i = 0; i < 9; i++) turn = endTurn(turn.state);
		expect(turn.endedSpells).toMatchObject([{ id: "bless" }]);
		expect(turn.state.combat.concentration).toBeNull();
		expect(leaveCombat(turn.state).activeSpells).toHaveLength(2);
	});

	it("counts minutes that Undo brought back during combat, for spells and conditions", () => {
		const minutes = { amount: 1, unit: "minutes" as const };
		const s = { ...enterCombat(state(), 1), activeSpells: [active("bless", minutes)], conditions: [{ conditionContentId: "srd_prone", duration: minutes }] };
		const { state: after } = endTurn(s);
		expect(after.activeSpells[0].timeLeft).toEqual({ amount: 9, unit: "rounds" });
		expect(after.conditions[0].duration).toEqual({ amount: 9, unit: "rounds" });
	});

	it("leaves a state without timers the same, so nothing is worked out again", () => {
		const s = { ...state(), activeSpells: [active("until")] };
		expect(endTurn(s).state.activeSpells).toBe(s.activeSpells);
		expect(enterCombat(s, 1).activeSpells).toBe(s.activeSpells);
	});

	const ctx: RestContext = { resolved: resolveMechanicalEffects([], 1), maxHp: 12, items: {}, hitDiceTotal: 1 };
	/** Spells with 1 hour, 8 hours, 24 hours and no time. */
	const four = () => ({
		...state(),
		activeSpells: [active("hour", { amount: 1, unit: "hours" }), active("eight", { amount: 8, unit: "hours" }), active("day", { amount: 24, unit: "hours" }), active("until")],
	});

	it("takes an hour off in a Short rest and eight in a Long rest", () => {
		expect(restPlan(four(), RestType.Short, ctx).map((l) => `${l.label}: ${l.before} → ${l.after}`)).toEqual(["hour: 1 h → ends", "eight: 8 h → 7 h", "day: 24 h → 23 h"]);
		expect(applyRest(four(), RestType.Short, ctx).activeSpells.map((a) => a.id)).toEqual(["eight", "day", "until"]);
		expect(applyRest(four(), RestType.Long, ctx).activeSpells).toMatchObject([{ id: "day", timeLeft: { amount: 16, unit: "hours" } }, { id: "until" }]);
	});

	it("ends only the chosen spells in an interrupted Long rest", () => {
		expect(applyRest(four(), RestType.Long, ctx, new Set(["spell:eight"])).activeSpells.map((a) => a.id)).toEqual(["hour", "day", "until"]);
	});

	it("ends concentration when a rest outlasts the spell", () => {
		expect(applyRest(blessed(), RestType.Short, ctx)).toMatchObject({ activeSpells: [], combat: { concentration: null } });
	});

	it.each([
		[{ amount: 1, unit: "rounds" }, "1 round"],
		[{ amount: 10, unit: "rounds" }, "10 rounds"],
		[{ amount: 95, unit: "rounds" }, "10 min"],
		[{ amount: 10, unit: "minutes" }, "10 min"],
		[{ amount: 60, unit: "minutes" }, "1 h"],
		[{ amount: 90, unit: "minutes" }, "1 h 30 min"],
		[{ amount: 8, unit: "hours" }, "8 h"],
		[null, null],
	] as [SpellTime | null, string | null][])("writes %p as %p", (time, label) => {
		expect(timeLabel(time)).toBe(label);
	});
});

describe("switchesByCasting", () => {
	const off = { switchedOff: true };
	it("gives a spell's old switches to its castings, and leaves everything else alone", () => {
		const active = [{ id: "a", spellId: "srd_bless" }, { id: "b", spellId: "srd_bless" }];
		expect(switchesByCasting({ "spell:srd_bless": off, "spell:srd_aid": off, "item:x": off }, active)).toEqual({ "spell:a": off, "spell:b": off, "item:x": off });
	});

	it("keeps switches that are by casting already, also of a spell that ended", () => {
		const overrides = { "spell:a": off, "spell:11111111-1111-4111-8111-111111111111": off };
		expect(switchesByCasting(overrides, [{ id: "a", spellId: "srd_bless" }])).toBe(overrides);
		// One set since then wins over the old one.
		expect(switchesByCasting({ "spell:a": {}, "spell:srd_bless": off }, [{ id: "a", spellId: "srd_bless" }])).toEqual({ "spell:a": {} });
	});
});

describe("toActiveSpells", () => {
	it("reads back what was saved, and leaves out what's broken", () => {
		const good = active("a", { amount: 3, unit: "rounds" }, { castBy: "self", castLevel: 3, choice: { value: "fire", label: "Fire" }, concentration: true });
		expect(toActiveSpells([good, null, "x", { id: "b" }, { ...good, id: "" }])).toEqual([good]);
		expect(toActiveSpells([{ id: "a", spellId: "s", name: "A", castBy: "me", castLevel: 40, choice: 3, timeLeft: { amount: 2, unit: "toString" } }])).toEqual([{ id: "a", spellId: "s", name: "A", castBy: "other", timeLeft: null }]);
		expect(toActiveSpells({})).toEqual([]);
	});
});
