/**
 * Tests for `src/engine/undo.ts`: patches keep only the fields a change
 * touched, undoing leaves later edits alone, and combat data is compared
 * field by field.
 */

import { applyUndo, describePatch, undoPatch } from "../../engine/undo";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { ActiveSpell, CharacterState } from "../../types/character";

/**
 * Makes a character state with only the fields a test sets.
 *
 * @param change - Fields to set.
 * @returns The state.
 */
function state(change: Partial<CharacterState> = {}): CharacterState {
	return {
		currentHp: 20,
		tempHp: 0,
		exhaustionLevel: 0,
		inventory: [],
		spellSlots: {},
		knownSpells: [],
		classResources: {},
		conditions: [],
		loadouts: [],
		deathSaveSuccesses: 0,
		deathSaveFailures: 0,
		inCombat: false,
		activeTransformId: null,
		transformTempHp: null,
		skillEntries: [],
		quickAccessPins: [],
		hitDiceUsed: {},
		inspiration: false,
		maxHpOverride: null,
		numberOverrides: {},
		activeSpells: [],
		money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
		combat: EMPTY_COMBAT,
		...change,
	};
}

describe("undoPatch", () => {
	it("keeps only changed fields, as they were", () => {
		expect(undoPatch(state(), state({ currentHp: 12, tempHp: 0 }))).toEqual({ currentHp: 20 });
		expect(undoPatch(state(), state())).toEqual({});
	});

	it("compares combat data field by field", () => {
		const before = state({ combat: { ...EMPTY_COMBAT, concentration: { spellId: "bless", name: "Bless" } } });
		expect(undoPatch(before, state())).toEqual({ combat: { concentration: { spellId: "bless", name: "Bless" } } });
	});
});

describe("active spells", () => {
	/**
	 * An active spell with a round timer.
	 *
	 * @param id - The entry's id.
	 * @param amount - The rounds left.
	 * @returns The entry.
	 */
	const spell = (id: string, amount: number): ActiveSpell => ({ id, spellId: `s-${id}`, name: id, castBy: "other", timeLeft: { amount, unit: "rounds" } });
	/** The spells as "id:rounds". */
	const times = (s: CharacterState) => s.activeSpells.map((a) => `${a.id}:${a.timeLeft?.amount}`);

	it("takes back only the spell that was started: the others keep their time, and one that ran out stays gone", () => {
		const before = state({ activeSpells: [spell("bless", 5), spell("shield", 1)] });
		const patch = undoPatch(before, state({ activeSpells: [spell("bless", 5), spell("shield", 1), spell("faith", 10)] }));
		expect(patch).toEqual({ spellChanges: { before: [], started: ["faith"] } });
		expect(times(applyUndo(state({ activeSpells: [spell("bless", 3), spell("faith", 8)] }), patch))).toEqual(["bless:3"]);
	});

	it("brings back only the spell that was ended", () => {
		const patch = undoPatch(state({ activeSpells: [spell("bless", 5), spell("faith", 9)] }), state({ activeSpells: [spell("bless", 5)] }));
		expect(times(applyUndo(state({ activeSpells: [spell("bless", 3)] }), patch))).toEqual(["bless:3", "faith:9"]);
	});

	it("puts back the time a rest took", () => {
		const patch = undoPatch(state({ activeSpells: [spell("bless", 5)] }), state({ activeSpells: [spell("bless", 1)] }));
		expect(times(applyUndo(state({ activeSpells: [spell("bless", 1), spell("faith", 9)] }), patch))).toEqual(["bless:5", "faith:9"]);
	});
});

describe("applyUndo after a level-up was undone", () => {
	it("stops HP at today's maximum and keeps today's slot maximums", () => {
		const now = { currentHp: 30, spellSlots: { "1": { current: 1, max: 4 }, "2": { current: 0, max: 2 } } } as unknown as CharacterState;
		const patch = { currentHp: 49, spellSlots: { "1": { current: 4, max: 4 }, "2": { current: 3, max: 3 }, "3": { current: 2, max: 2 } } } as never;
		const out = applyUndo(now, patch, 40);
		expect(out.currentHp).toBe(40);
		expect(out.spellSlots).toEqual({ "1": { current: 4, max: 4 }, "2": { current: 2, max: 2 } });
		expect(applyUndo(now, { currentHp: 49 } as never).currentHp).toBe(49);
	});
});

describe("applyUndo past a level-up still in effect", () => {
	it("gives back the slot used and keeps the slots the level added", () => {
		// Cast at Wizard 2 (3 slots, 1 used), then level 3 (4 slots, 1 used).
		const now = state({ spellSlots: { "1": { current: 3, max: 4 }, "2": { current: 2, max: 2 } } });
		// Slots used past the maximum come back as used, too, and a leftover mark goes.
		const past = state({ spellSlots: { "1": { current: 0, max: 1, over: 2 } } });
		expect(applyUndo(past, { spellSlots: { "1": { current: 2, max: 4 } } }).spellSlots).toEqual({ "1": { current: 0, max: 1, over: 1 } });
		expect(applyUndo(past, { spellSlots: { "1": { current: 4, max: 4 } } }).spellSlots).toEqual({ "1": { current: 1, max: 1 } });
		const out = applyUndo(now, { spellSlots: { "1": { current: 3, max: 3 } } });
		expect(out.spellSlots).toEqual({ "1": { current: 4, max: 4 }, "2": { current: 2, max: 2 } });
	});

	it("keeps the HP later level-ups gave, except on a character who was at 0", () => {
		expect(applyUndo(state({ currentHp: 18 }), { currentHp: 20 }, 40, [8, 6]).currentHp).toBe(34);
		expect(applyUndo(state({ currentHp: 5 }), { currentHp: 0 }, 40, [8]).currentHp).toBe(0);
		expect(applyUndo(state({ currentHp: 18 }), { tempHp: 5 }, 40, [8]).currentHp).toBe(18);
	});

	it("reads free casts logged before they had names, and tells a feat's from the species'", () => {
		const misty = { contentId: "misty", isPrepared: true, source: "racial" as const, usesSlot: false };
		const now = state({ knownSpells: [{ ...misty, freeCasts: [{ used: 1, max: 1 }] }, { ...misty, sourceName: "Fey Touched", freeCasts: [{ used: 1, max: 1 }] }] });
		const out = applyUndo(now, { knownSpells: [{ ...misty, freeCasts: { used: 0, max: 1 } as never }] });
		expect(out.knownSpells.map((k) => k.freeCasts)).toEqual([[{ used: 0, max: 1 }], [{ used: 1, max: 1 }]]);
	});

	it("puts free casts back without losing spells learned since", () => {
		const misty = { contentId: "misty", isPrepared: true, source: "racial" as const, usesSlot: false };
		const learned = { contentId: "web", isPrepared: true, source: "class" as const, sourceClassId: "wiz", usesSlot: true };
		const now = state({ knownSpells: [{ ...misty, freeCasts: [{ used: 1, max: 1 }] }, learned] });
		const out = applyUndo(now, { knownSpells: [{ ...misty, freeCasts: [{ used: 0, max: 1 }] }] });
		expect(out.knownSpells).toEqual([{ ...misty, freeCasts: [{ used: 0, max: 1 }] }, learned]);
	});
});

describe("applyUndo", () => {
	it("puts back the patched fields and leaves later edits alone", () => {
		const before = state({ currentHp: 20 });
		const patch = undoPatch(before, state({ currentHp: 8 }));
		const later = state({ currentHp: 8, money: { pp: 0, gp: 50, ep: 0, sp: 0, cp: 0 } });
		expect(applyUndo(later, patch)).toMatchObject({ currentHp: 20, money: { gp: 50 } });
	});

	it("restores concentration without touching the round", () => {
		const patch = { combat: { concentration: { spellId: "bless", name: "Bless" } } };
		const now = state({ combat: { ...EMPTY_COMBAT, round: 4 } });
		expect(applyUndo(now, patch).combat).toEqual({ ...EMPTY_COMBAT, round: 4, concentration: { spellId: "bless", name: "Bless" } });
	});
});

describe("describePatch", () => {
	it("names what comes back, once each", () => {
		expect(describePatch({ currentHp: 3, tempHp: 0, deathSaveSuccesses: 0, deathSaveFailures: 1, hitDiceUsed: {} })).toEqual([
			"HP",
			"Temp HP",
			"death saves",
			"hit dice",
		]);
	});
});
