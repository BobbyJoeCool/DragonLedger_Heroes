/**
 * Tests for numbers set by hand (engine/byHand.ts and the calculations that
 * end with them): the player's number is the last step, what was worked out is
 * kept, the lines still add up, and numbers that follow from it follow it.
 */


import { effectiveAbilityScores } from "../../engine/abilities";
import { spellSlotsFor } from "../../engine/builder";
import { numberKeys, numberRange, readNumberOverrides, slotPool, slotsAfterNumbers, usedSlots, withHandSet, withNumber, withoutLostSkills } from "../../engine/byHand";
import { attunementCap, carryingLimits, toggleAttune } from "../../engine/inventory";
import { clampHitDiceUsed } from "../../engine/levelUp";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { sumParts } from "../../engine/rolls";
import { armorClass, hitDicePools, initiativeBreakdown, passiveBreakdown, scoreBreakdown, speed, weaponAttack } from "../../engine/sheetStats";
import { abilityCheckBreakdown, customRows, proficiencyBreakdown, saveBreakdown, skillBreakdown } from "../../engine/skills";
import { buildSpellbook, slotLevelsFor } from "../../engine/spellbook";
import { recoverSpellSlots } from "../../engine/spells";
import { RestType, type InventoryEntry, type NumberOverrides, type SkillEntry } from "../../types/character";
import type { ContentClass, ContentItem } from "../../types/content";
import type { MechanicalEffect } from "../../types/mechanicalEffects";

const SCORES = { STR: 16, DEX: 14, CON: 12, INT: 10, WIS: 12, CHA: 8 };

/**
 * A level 5 character's effects.
 *
 * @param byHand - The numbers set by hand.
 * @param effects - The effects.
 * @returns The resolved effects.
 */
const resolved = (byHand: NumberOverrides, effects: MechanicalEffect[] = []) => resolveMechanicalEffects(effects, 5, byHand);

describe("stored numbers", () => {
	it("keeps known numbers, whole and in range, and drops the rest", () => {
		expect(
			readNumberOverrides({ armorClass: 18.9, "score:STR": 0, "save:DEX": -200, speed: "40", "speed:fly": 60, constructor: 3, "nope:x": 1, "hit:": 2, initiative: null, capacity: 0 }),
		).toEqual({ armorClass: 18, "score:STR": 1, "save:DEX": -99, "speed:fly": 60, capacity: 1 });
		// A Tiny character carries 67.5 lb, so weights keep their fraction.
		expect(readNumberOverrides({ capacity: 67.5, drag: 135.5, speed: 27.5 })).toEqual({ capacity: 67.5, drag: 135.5, speed: 27 });
		for (const broken of [null, undefined, "x", 3, [1, 2]]) expect(readNumberOverrides(broken)).toEqual({});
	});

	it("has a range for every number the sheet can set", () => {
		const keys = Object.values(numberKeys).map((k) => (typeof k === "string" ? k : (k as (id: string) => string)("STR")));
		expect(keys.filter((k) => !numberRange(k))).toEqual([]);
	});

	it("sets and clears one number without changing the map it was given", () => {
		const before = { speed: 40 };
		expect(withNumber(before, "armorClass", 0)).toEqual({ speed: 40, armorClass: 0 });
		expect(withNumber(before, "speed", null)).toEqual({});
		expect(before).toEqual({ speed: 40 });
	});

	it("drops the numbers of deleted copies and custom skills only", () => {
		/**
		 * A skill row.
		 *
		 * @param id - Its id.
		 * @param baseKey - The skill it's for, or null for a custom one.
		 * @returns The row.
		 */
		const entry = (id: string, baseKey: string | null): SkillEntry => ({ id, baseKey, kind: "skill", name: null, ability: "STR", proficiency: null, description: null });
		const numbers = { "skill:stealth": 9, "skill:stealth@STR": 7, "skill:mine": 3 };
		const before = [entry("stealth", "stealth"), entry("stealth@STR", "stealth"), entry("mine", null)];
		expect(withoutLostSkills(numbers, before, [before[2]])).toEqual({ "skill:stealth": 9, "skill:mine": 3 });
		expect(withoutLostSkills(numbers, before, before)).toBe(numbers);
	});
});

describe("the last step", () => {
	it("keeps what was worked out, with a line that makes the lines add up", () => {
		const worked = { total: 5, parts: [{ label: "A", amount: 5 }] };
		expect(withHandSet(worked, "initiative", {})).toBe(worked);
		expect(withHandSet(worked, "initiative", { initiative: 3 })).toEqual({ total: 3, worked: 5, parts: [{ label: "A", amount: 5 }, { label: "Set by hand", amount: -2 }] });
		// Set to the same number, it still no longer follows its sources.
		expect(withHandSet(worked, "initiative", { initiative: 5 }).worked).toBe(5);
	});

	it("replaces each number on its own", () => {
		const r = resolved({ armorClass: 20, initiative: 9, "check:STR": 6, "save:STR": 7, "passive:perception": 25 });
		const all = [armorClass(SCORES, r, []), initiativeBreakdown(SCORES, r), abilityCheckBreakdown("STR", SCORES, r), saveBreakdown("STR", SCORES, 5, r)];
		expect(all.map((b) => [b.total, b.worked])).toEqual([[20, 12], [9, 2], [6, 3], [7, 3]]);
		for (const b of all) expect(sumParts(b.parts)).toBe(b.total);
		// Skills use the score, not the ability check.
		expect(skillBreakdown("athletics", SCORES, 5, r, []).total).toBe(3);
		const perception = skillBreakdown("perception", SCORES, 5, r, []);
		expect(passiveBreakdown(perception, "perception", r.byHand)).toMatchObject({ total: 25, worked: 11 });
		expect(passiveBreakdown(perception, "insight", r.byHand).worked).toBeUndefined();
	});

	it("lets a score set by hand change what follows from it", () => {
		const r = resolved({ "score:STR": 20 }, [{ type: "AbilityScoreBonus", id: "a", ability: "STR", amount: 2 }]);
		const scores = effectiveAbilityScores(SCORES, r);
		expect(scores).toEqual({ ...SCORES, STR: 20 });
		expect(scoreBreakdown("STR", SCORES, r)).toMatchObject({ total: 20, worked: 18 });
		expect(saveBreakdown("STR", scores, 5, r).total).toBe(5);
	});

	it("lets a skill set by hand change its passive score, and says so", () => {
		const r = resolved({ "skill:perception": 8 });
		const passive = passiveBreakdown(skillBreakdown("perception", SCORES, 5, r, []), "perception", r.byHand);
		expect(passive.total).toBe(18);
		expect(passive.parts).toContainEqual({ label: "Skill bonus set by hand", amount: 7 });
	});

	it("uses a proficiency bonus set by hand everywhere", () => {
		const r = resolved({ proficiencyBonus: 6 }, [
			{ type: "ProficiencyGrant", id: "p", category: "savingThrow", options: ["DEX"], choose: 1 } as unknown as MechanicalEffect,
			{ type: "FlatBonus", id: "f", target: "initiative", amount: 0, proficiency: true } as MechanicalEffect,
		]);
		expect(proficiencyBreakdown(5, r.byHand)).toMatchObject({ total: 6, worked: 3 });
		expect(saveBreakdown("DEX", SCORES, 5, r).total).toBe(8);
		expect(initiativeBreakdown(SCORES, r).total).toBe(8);
		const custom: SkillEntry = { id: "x", kind: "custom", baseKey: null, name: "Sailing", ability: "WIS", proficiency: "expertise", description: null };
		expect(customRows({ scores: SCORES, level: 5, resolved: r, entries: [custom] })[0].breakdown.total).toBe(13);
	});
});

describe("speed", () => {
	const wings: MechanicalEffect[] = [
		{ type: "SpeedModifier", id: "c", mode: "climb", operation: "set", amount: 0, equalsWalk: true } as MechanicalEffect,
		{ type: "SpeedModifier", id: "f", mode: "fly", operation: "set", amount: 60 } as MechanicalEffect,
	];

	it("isn't slowed when set by hand, and speeds equal to it follow", () => {
		const s = speed(30, resolved({ speed: 50 }, wings), 2, { feet: 5, label: "Over" });
		expect(s).toMatchObject({ walk: 50, worked: 5 });
		expect(sumParts(s.parts)).toBe(50);
		expect(s.others).toEqual([{ mode: "fly", feet: 5 }, { mode: "climb", feet: 50 }]);
		expect(speed(30, resolved({ speed: 10 }, wings), 0).others).toContainEqual({ mode: "climb", feet: 10 });
	});

	it("still lists another speed set to 0, or whose feature is gone, so it can be cleared", () => {
		expect(speed(30, resolved({ "speed:fly": 0 }, wings), 0).others[0]).toEqual({ mode: "fly", feet: 0, worked: 60 });
		expect(speed(30, resolved({ "speed:swim": 30 }), 0).others).toEqual([{ mode: "swim", feet: 30, worked: 0 }]);
	});
});

it("sets a weapon's attack bonus and damage modifier, for that weapon only", () => {
	const sword = { id: "sword", name: "Longsword", damageDice: "1d8", weaponProperties: null, damageType: "slashing" } as unknown as ContentItem;
	/**
	 * An equipped longsword.
	 *
	 * @param id - The entry's id.
	 * @returns The inventory entry.
	 */
	const entry = (id: string) => ({ id, itemContentId: "sword", quantity: 1, equipped: true, attuned: false }) as InventoryEntry;
	const r = resolved({ "hit:a": 11, "damage:a": -1 });
	const set = weaponAttack(entry("a"), sword, SCORES, 5, true, r)!;
	expect([set.hit.total, set.hit.worked, set.damage.modifier, set.damageWorked]).toEqual([11, 6, -1, 3]);
	expect(sumParts(set.damageParts)).toBe(-1);
	const other = weaponAttack(entry("b"), sword, SCORES, 5, true, r)!;
	expect([other.hit.total, other.damage.modifier, other.damageWorked]).toEqual([6, 3, undefined]);
});

it("sets carrying limits and attunement", () => {
	expect(carryingLimits(10, "Medium", { capacity: 200 })).toEqual({ capacity: 200, drag: 400 });
	expect(carryingLimits(10, "Medium", { drag: 1000 })).toEqual({ capacity: 150, drag: 1000 });
	// A drag limit below the capacity is the most they can carry, too.
	expect(carryingLimits(10, "Medium", { drag: 100 })).toEqual({ capacity: 100, drag: 100 });
	expect(carryingLimits(10, "Medium", { capacity: 200, drag: 100 })).toEqual({ capacity: 100, drag: 100 });
	expect([attunementCap({}), attunementCap({ attunement: 0 })]).toEqual([3, 0]);
	const ring = { id: "r", itemContentId: "ring", quantity: 1, equipped: false, attuned: false } as InventoryEntry;
	expect(toggleAttune([ring], "r", attunementCap({ attunement: 0 }))).toEqual([ring]);
});

it("sets how many hit dice there are", () => {
	const classes = [{ id: "k", characterId: "c", classId: "fig", subclassId: null, level: 5, order: 0 }];
	expect(hitDicePools(classes, { fig: { hitDie: 10, name: "Fighter" } }, { d10: 2 }, { "hitDice:d10": 8 })).toEqual([{ die: "d10", sides: 10, total: 8, worked: 5, remaining: 6, classNames: ["Fighter"] }]);
	expect(clampHitDiceUsed({ d10: 7, d6: 1 }, [{ hitDie: 10, level: 5 }], { "hitDice:d10": 8, "hitDice:d6": 2 })).toEqual({ d10: 7 });
});

describe("spells", () => {
	const wizard = { id: "srd_wizard", name: "Wizard", casterType: "FULL", progression: "[]" } as unknown as ContentClass;
	/**
	 * A level 5 Wizard's spell source.
	 *
	 * @param byHand - The numbers set by hand.
	 * @returns The source.
	 */
	const source = (byHand: NumberOverrides) =>
		buildSpellbook(
			{
				known: [],
				classes: [{ id: "k", characterId: "c", classId: wizard.id, subclassId: null, level: 5, order: 0 }],
				classRows: { [wizard.id]: wizard },
				subclassRows: {},
				features: { "srd_wizard_prepared-spells": { id: "p", extraData: JSON.stringify({ classTableData: [{ level: 5, column_value: "9" }] }) } as never },
				spells: [],
				scores: { ...SCORES, INT: 16 },
				level: 5,
				speciesName: null,
				byHand,
				effects: resolveMechanicalEffects([], 5),
			},
			"all",
		)[0].source;

	it("sets the save DC and attack bonus apart from each other", () => {
		expect(source({})).toMatchObject({ saveDc: 14, attackBonus: 6 });
		const s = source({ "spellDc:srd_wizard": 17 });
		expect(s).toMatchObject({ saveDc: 17, attackBonus: 6, numbers: { saveDc: { worked: 14 } } });
		expect(sumParts(s.numbers!.saveDc.parts)).toBe(17);
		expect(source({ "spellAttack:srd_wizard": 1 })).toMatchObject({ saveDc: 14, attackBonus: 1 });
		expect(source({ proficiencyBonus: 5 })).toMatchObject({ saveDc: 16, attackBonus: 8 });
	});

	it("sets how many spells can be prepared", () => {
		expect(source({}).prepared).toEqual({ count: 0, max: 9 });
		expect(source({ "prepared:srd_wizard": 12 }).prepared).toEqual({ count: 0, max: 12, worked: 9 });
	});

	it("keeps slots set by hand when the classes' slots are worked out again", () => {
		const third = [{ casterType: "FULL", level: 3 }];
		expect(spellSlotsFor(third, { "1": { current: 5, max: 7 } }, { "slots:1": 7, "slots:9": 1 })).toEqual({
			"1": { current: 5, max: 7 },
			"2": { current: 2, max: 2 },
			"9": { current: 1, max: 1 },
		});
	});

	it("goes back to the classes' slots when cleared, with used slots still used", () => {
		const worked = { "1": { current: 4, max: 4 } };
		const now = { "1": { current: 5, max: 7 }, "9": { current: 1, max: 1 } };
		expect(slotsAfterNumbers(now, { "slots:1": 7, "slots:9": 1 }, {}, worked)).toEqual({ "1": { current: 2, max: 4 } });
		expect(slotsAfterNumbers(worked, {}, { "slots:1": 0 }, {})).toEqual({ "1": { current: 0, max: 0, own: 4 } });
	});

	it("remembers slots used past a lower maximum, and the maximum from before", () => {
		expect([usedSlots(undefined), usedSlots({ current: 1, max: 4 }), usedSlots({ current: 0, max: 1, over: 2 })]).toEqual([0, 3, 3]);
		expect([slotPool(4, 1), slotPool(1, 3)]).toEqual([{ current: 3, max: 4 }, { current: 0, max: 1, over: 2 }]);
		// 3 of 4 used, set to 1, then to 2, then cleared: still 3 used.
		const start = { "1": { current: 1, max: 4 } };
		const one = slotsAfterNumbers(start, {}, { "slots:1": 1 }, {});
		expect(one).toEqual({ "1": { current: 0, max: 1, over: 2, own: 4 } });
		const two = slotsAfterNumbers(one, { "slots:1": 1 }, { "slots:1": 2 }, {});
		expect(two).toEqual({ "1": { current: 0, max: 2, over: 1, own: 4 } });
		// Back to what it was, even when the classes give something else (a sample's or an import's own slots).
		expect(slotsAfterNumbers(two, { "slots:1": 2 }, {}, { "1": { current: 2, max: 2 } })).toEqual(start);
	});

	it("forgets slots used past the maximum on a long rest, but not what the maximum was", () => {
		expect(recoverSpellSlots({ "1": { current: 0, max: 1, over: 2, own: 4 } }, RestType.Long)).toEqual({ "1": { current: 1, max: 1, own: 4 } });
	});

	it("still shows a slot level set to 0", () => {
		const none = { "1": { current: 0, max: 0 }, "2": { current: 0, max: 0 } };
		expect(slotLevelsFor(null, none, { "slots:1": 0 })).toEqual([1]);
	});
});
