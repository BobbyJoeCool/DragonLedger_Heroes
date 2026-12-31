/**
 * Tests for `src/engine/combatTurn.ts`: entering and leaving combat, the
 * action chips, movement, and End turn counting down round timers.
 */

import { endTurn, enterCombat, leaveCombat, movementLeft, setInitiative, spendMovement, toggleTurnAction } from "../../engine/combatTurn";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { CharacterState, ConditionEntry } from "../../types/character";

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

const bless = { spellId: "bless", name: "Bless" };

describe("enterCombat", () => {
	it("starts round 1 with the initiative and fresh actions", () => {
		const s = enterCombat(state({ combat: { ...EMPTY_COMBAT, round: 7, actionUsed: true, movementUsed: 20, concentration: bless } }), 17);
		expect(s.inCombat).toBe(true);
		expect(s.combat).toEqual({ ...EMPTY_COMBAT, round: 1, initiative: 17, concentration: bless });
	});

	it("turns minute timers into rounds and leaves the rest", () => {
		const conditions: ConditionEntry[] = [
			{ conditionContentId: "a", duration: { amount: 1, unit: "minutes" } },
			{ conditionContentId: "b", duration: { amount: 3, unit: "rounds" } },
			{ conditionContentId: "c", duration: { amount: 1, unit: "hours" } },
			{ conditionContentId: "d" },
		];
		expect(enterCombat(state({ conditions }), 10).conditions.map((c) => c.duration)).toEqual([
			{ amount: 10, unit: "rounds" },
			{ amount: 3, unit: "rounds" },
			{ amount: 1, unit: "hours" },
			undefined,
		]);
	});
});

describe("actions and movement", () => {
	it("flips an action used and back", () => {
		const once = toggleTurnAction(state(), "bonusUsed");
		expect(once.combat.bonusUsed).toBe(true);
		expect(toggleTurnAction(once, "bonusUsed").combat.bonusUsed).toBe(false);
	});

	it("spends movement between 0 and the speed", () => {
		const moved = spendMovement(state(), 5, 25);
		expect(movementLeft(moved, 25)).toBe(20);
		expect(movementLeft(spendMovement(moved, 100, 25), 25)).toBe(0);
		expect(spendMovement(state(), -5, 25).combat.movementUsed).toBe(0);
	});

	it("sets a new initiative", () => {
		expect(setInitiative(state(), 9).combat.initiative).toBe(9);
	});
});

describe("endTurn", () => {
	it("resets actions and movement and adds a round", () => {
		const s = state({ inCombat: true, combat: { ...EMPTY_COMBAT, round: 2, actionUsed: true, reactionUsed: true, movementUsed: 15 } });
		expect(endTurn(s).state.combat).toEqual({ ...EMPTY_COMBAT, round: 3 });
	});

	it("counts down round timers and removes the ones that run out", () => {
		const conditions: ConditionEntry[] = [
			{ conditionContentId: "srd-2024_frightened", duration: { amount: 1, unit: "rounds" } },
			{ conditionContentId: "srd-2024_prone", duration: { amount: 3, unit: "rounds" } },
			{ conditionContentId: "srd-2024_poisoned", duration: { amount: 1, unit: "hours" } },
		];
		const r = endTurn(state({ conditions }));
		expect(r.expired).toEqual(["srd-2024_frightened"]);
		expect(r.state.conditions).toEqual([
			{ conditionContentId: "srd-2024_prone", duration: { amount: 2, unit: "rounds" } },
			{ conditionContentId: "srd-2024_poisoned", duration: { amount: 1, unit: "hours" } },
		]);
	});
});

describe("leaveCombat", () => {
	it("clears the turn data but keeps concentration", () => {
		const s = leaveCombat(state({ inCombat: true, combat: { ...EMPTY_COMBAT, round: 4, initiative: 12, concentration: bless } }));
		expect(s.inCombat).toBe(false);
		expect(s.combat).toEqual({ ...EMPTY_COMBAT, concentration: bless });
	});
});
