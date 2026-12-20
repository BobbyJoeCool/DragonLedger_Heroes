/**
 * Tests for the interim rest rules in `src/engine/rest.ts`: what short and
 * long rests reset and the list of changes the rest popup shows.
 */

import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { hitDiceRegainedOnLongRest } from "../../engine/hp";
import { takeRest } from "../../engine/rest";
import { RestType, type CharacterState } from "../../types/character";

/**
 * Makes a character state with only the fields a test sets.
 *
 * @param change - Fields to set.
 * @returns The state.
 */
function state(change: Partial<CharacterState> = {}): CharacterState {
	return {
		currentHp: 52,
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
		...change,
	};
}

const resolved = resolveMechanicalEffects([], 5);
resolved.resources = [
	{ resourceKey: "cd", displayName: "Channel Divinity", maxFormula: "2", resetOn: "shortRest", scaling: undefined },
	{ resourceKey: "loh", displayName: "Lay on Hands", maxFormula: "25", resetOn: "longRest", scaling: undefined },
];
const spent = { cd: { current: 0, max: 2 }, loh: { current: 5, max: 25 } };

describe("takeRest", () => {
	it("short rest brings back short-rest resources only", () => {
		const r = takeRest(state({ classResources: spent, currentHp: 10, hitDiceUsed: { d10: 2 } }), RestType.Short, resolved, 52);
		expect(r.state.classResources).toEqual({ cd: { current: 2, max: 2 }, loh: { current: 5, max: 25 } });
		expect(r.state.currentHp).toBe(10);
		expect(r.state.hitDiceUsed).toEqual({ d10: 2 });
		expect(r.changes).toEqual(["Channel Divinity recovers"]);
	});

	it("long rest restores HP, all hit dice, slots, resources, and lowers Exhaustion", () => {
		const r = takeRest(
			state({
				currentHp: 10,
				tempHp: 4,
				classResources: spent,
				hitDiceUsed: { d10: 3, d6: 1 },
				spellSlots: { "1": { current: 0, max: 3 } },
				exhaustionLevel: 2,
				conditions: [{ conditionContentId: "poisoned", duration: { amount: 1, unit: "hours" } }],
				deathSaveFailures: 1,
			}),
			RestType.Long,
			resolved,
			52,
		);
		expect(r.state).toMatchObject({
			currentHp: 52,
			tempHp: 0,
			hitDiceUsed: {},
			spellSlots: { "1": { current: 3, max: 3 } },
			classResources: { cd: { current: 2, max: 2 }, loh: { current: 25, max: 25 } },
			exhaustionLevel: 1,
			conditions: [],
			deathSaveFailures: 0,
		});
		expect(r.changes).toEqual([
			"HP 10 → 52",
			"Channel Divinity recovers",
			"Lay on Hands recovers",
			"Temp HP 4 → 0",
			"All hit dice back (4 regained)",
			"Spell slots recover",
			"Exhaustion 2 → 1",
			"Timed conditions end",
			"Death saves reset",
		]);
	});

	it("keeps conditions with no duration or until removed", () => {
		const kept = [{ conditionContentId: "petrified" }, { conditionContentId: "cursed", duration: { amount: 0, unit: "until_removed" as const } }];
		const r = takeRest(state({ conditions: kept }), RestType.Long, resolved, 52);
		expect(r.state.conditions).toEqual(kept);
		expect(r.changes).not.toContain("Timed conditions end");
	});

	it("lists nothing when the character is already rested", () => {
		expect(takeRest(state(), RestType.Long, resolved, 52).changes).toEqual([]);
	});

	it("long rest brings back species free casts; a short rest doesn't", () => {
		const knownSpells = [
			{ contentId: "hellish-rebuke", isPrepared: false, source: "racial" as const, usesSlot: false, freeCasts: { used: 1, max: 1 } },
		];
		const short = takeRest(state({ knownSpells }), RestType.Short, resolved, 52);
		expect(short.state.knownSpells).toEqual(knownSpells);
		const long = takeRest(state({ knownSpells }), RestType.Long, resolved, 52);
		expect(long.state.knownSpells[0].freeCasts).toEqual({ used: 0, max: 1 });
		expect(long.changes).toContain("Free casts recover");
	});

	it("keeps HP above the maximum (from an override change) rather than lowering it", () => {
		expect(takeRest(state({ currentHp: 60 }), RestType.Long, resolved, 52).state.currentHp).toBe(60);
	});
});

describe("hitDiceRegainedOnLongRest", () => {
	it("gives all hit dice back (2024 rules)", () => {
		expect(hitDiceRegainedOnLongRest(6)).toBe(6);
		expect(hitDiceRegainedOnLongRest(0)).toBe(0);
	});
});
