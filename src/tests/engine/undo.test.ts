/**
 * Tests for `src/engine/undo.ts`: patches keep only the fields a change
 * touched, undoing leaves later edits alone, and combat data is compared
 * field by field.
 */

import { applyUndo, describePatch, undoPatch } from "../../engine/undo";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { CharacterState } from "../../types/character";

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
