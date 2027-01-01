/**
 * Tests for the rest rules in `src/engine/rest.ts`: the before → after lines
 * the rest screens show, applying all of them or (interrupted long rest) only
 * some, and the 1 HP rule for long rests.
 */

import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { hitDiceRegainedOnLongRest } from "../../engine/hp";
import { applyRest, canLongRest, restPlan, type RestContext } from "../../engine/rest";
import { RestType, type CharacterState } from "../../types/character";
import type { ContentItem } from "../../types/content";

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
		numberOverrides: {},
		activeSpells: [],
		money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
		combat: { concentration: null, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
		...change,
	};
}

const resolved = resolveMechanicalEffects([], 5);
resolved.resources = [
	{ resourceKey: "cd", displayName: "Channel Divinity", maxFormula: "2", resetOn: "shortRest", scaling: undefined },
	{ resourceKey: "loh", displayName: "Lay on Hands", maxFormula: "25", resetOn: "longRest", scaling: undefined },
];
const spent = { cd: { current: 0, max: 2 }, loh: { current: 5, max: 25 } };

const wand = { id: "wand", name: "Wand of Magic Missiles", rechargeOn: "longRest" } as ContentItem;
const cloak = { id: "cloak", name: "Cloak of Charms", rechargeOn: "shortRest" } as ContentItem;
const ctx: RestContext = { resolved, maxHp: 52, items: { wand, cloak }, hitDiceTotal: 5 };
const inventory = [
	{ id: "e1", itemContentId: "wand", quantity: 1, equipped: false, attuned: false, charges: { current: 2, max: 7 } },
	{ id: "e2", itemContentId: "cloak", quantity: 1, equipped: false, attuned: false, charges: { current: 0, max: 1 } },
];

describe("restPlan", () => {
	it("short rest lists short-rest resources and items only", () => {
		const lines = restPlan(state({ classResources: spent, inventory, currentHp: 10 }), RestType.Short, ctx);
		expect(lines).toEqual([
			{ key: "resource:cd", label: "Channel Divinity", before: "0", after: "2" },
			{ key: "item:e2", label: "Cloak of Charms charges", before: "0/1", after: "1/1" },
		]);
	});

	it("long rest lists everything in order", () => {
		const lines = restPlan(
			state({
				currentHp: 10,
				tempHp: 4,
				classResources: spent,
				inventory,
				hitDiceUsed: { d10: 3 },
				spellSlots: { "1": { current: 0, max: 3 }, "2": { current: 2, max: 2 } },
				exhaustionLevel: 2,
				conditions: [{ conditionContentId: "poisoned", duration: { amount: 1, unit: "hours" } }],
				knownSpells: [{ contentId: "hellish-rebuke", isPrepared: false, source: "racial", usesSlot: false, freeCasts: [{ used: 1, max: 1 }] }],
			}),
			RestType.Long,
			ctx,
		);
		expect(lines.map((l) => l.key)).toEqual([
			"hp",
			"hitDice",
			"slots",
			"freeCasts",
			"resource:cd",
			"resource:loh",
			"item:e1",
			"item:e2",
			"exhaustion",
			"conditions",
			"tempHp",
		]);
		expect(lines.find((l) => l.key === "hitDice")).toMatchObject({ before: "2", after: "5 (all)" });
		expect(lines.find((l) => l.key === "slots")).toMatchObject({ before: "1st 0/3 · 2nd 2/2", after: "1st 3/3 · 2nd 2/2" });
		expect(lines.find((l) => l.key === "exhaustion")).toMatchObject({ before: "2", after: "1" });
	});

	it("offers spell slots when the only used ones no longer fit in the maximum", () => {
		const lines = restPlan(state({ spellSlots: { "1": { current: 0, max: 0, over: 2 }, "2": { current: 1, max: 1 } } }), RestType.Long, ctx);
		expect(lines).toEqual([{ key: "slots", label: "Spell slots", before: "1st 0/0, 2 more used · 2nd 1/1", after: "2nd 1/1" }]);
	});

	it("lists nothing when the character is already rested", () => {
		expect(restPlan(state(), RestType.Long, ctx)).toEqual([]);
		expect(restPlan(state(), RestType.Short, ctx)).toEqual([]);
	});

	it("keeps conditions with no duration or until removed off the list", () => {
		const kept = [{ conditionContentId: "petrified" }, { conditionContentId: "cursed", duration: { amount: 0, unit: "until_removed" as const } }];
		expect(restPlan(state({ conditions: kept }), RestType.Long, ctx)).toEqual([]);
	});
});

describe("applyRest", () => {
	it("short rest brings back short-rest resources and items, nothing else", () => {
		const r = applyRest(state({ classResources: spent, inventory, currentHp: 10, hitDiceUsed: { d10: 2 } }), RestType.Short, ctx);
		expect(r.classResources).toEqual({ cd: { current: 2, max: 2 }, loh: { current: 5, max: 25 } });
		expect(r.inventory.map((e) => e.charges)).toEqual([{ current: 2, max: 7 }, { current: 1, max: 1 }]);
		expect(r.currentHp).toBe(10);
		expect(r.hitDiceUsed).toEqual({ d10: 2 });
	});

	it("long rest restores HP, hit dice, slots, resources and items, lowers Exhaustion and resets death saves", () => {
		const r = applyRest(
			state({
				currentHp: 10,
				tempHp: 4,
				classResources: spent,
				inventory,
				hitDiceUsed: { d10: 3, d6: 1 },
				spellSlots: { "1": { current: 0, max: 3 } },
				exhaustionLevel: 2,
				conditions: [{ conditionContentId: "poisoned", duration: { amount: 1, unit: "hours" } }],
				deathSaveFailures: 1,
			}),
			RestType.Long,
			ctx,
		);
		expect(r).toMatchObject({
			currentHp: 52,
			tempHp: 0,
			hitDiceUsed: {},
			spellSlots: { "1": { current: 3, max: 3 } },
			classResources: { cd: { current: 2, max: 2 }, loh: { current: 25, max: 25 } },
			exhaustionLevel: 1,
			conditions: [],
			deathSaveFailures: 0,
		});
		expect(r.inventory.map((e) => e.charges?.current)).toEqual([7, 1]);
	});

	it("interrupted long rest applies only the chosen lines", () => {
		const r = applyRest(
			state({ currentHp: 10, classResources: spent, hitDiceUsed: { d10: 3 }, spellSlots: { "1": { current: 0, max: 3 } }, inventory }),
			RestType.Long,
			ctx,
			new Set(["slots", "resource:loh", "item:e1"]),
		);
		expect(r.currentHp).toBe(10);
		expect(r.hitDiceUsed).toEqual({ d10: 3 });
		expect(r.spellSlots).toEqual({ "1": { current: 3, max: 3 } });
		expect(r.classResources).toEqual({ cd: { current: 0, max: 2 }, loh: { current: 25, max: 25 } });
		expect(r.inventory.map((e) => e.charges?.current)).toEqual([7, 0]);
	});

	it("brings back species free casts on a long rest only", () => {
		const knownSpells = [
			{ contentId: "hellish-rebuke", isPrepared: false, source: "racial" as const, usesSlot: false, freeCasts: [{ used: 1, max: 1 }] },
		];
		expect(applyRest(state({ knownSpells }), RestType.Short, ctx).knownSpells).toEqual(knownSpells);
		expect(applyRest(state({ knownSpells }), RestType.Long, ctx).knownSpells[0].freeCasts).toEqual([{ used: 0, max: 1 }]);
	});

	it("keeps HP above the maximum (from an override change) rather than lowering it", () => {
		expect(applyRest(state({ currentHp: 60 }), RestType.Long, ctx).currentHp).toBe(60);
	});
});

describe("canLongRest", () => {
	it("needs at least 1 HP", () => {
		expect(canLongRest({ currentHp: 0 })).toBe(false);
		expect(canLongRest({ currentHp: 1 })).toBe(true);
	});
});

describe("hitDiceRegainedOnLongRest", () => {
	it("gives all hit dice back (2024 rules)", () => {
		expect(hitDiceRegainedOnLongRest(6)).toBe(6);
		expect(hitDiceRegainedOnLongRest(0)).toBe(0);
	});
});
