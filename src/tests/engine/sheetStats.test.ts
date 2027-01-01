/**
 * Tests for the Character pane's numbers: Armor Class, speed, weapon attacks,
 * weapon sets, hit dice, and skill, passive and initiative breakdowns.
 */

import { DAMAGE_TYPES } from "../../engine/hp";
import { resolveMechanicalEffects, resolveSourcedEffects, type EffectSource, type ResolvedEffects } from "../../engine/mechanicalEffects";
import {
	armorClass,
	equipWeaponSet,
	hitDicePools,
	initiativeBreakdown,
	isShield,
	isWeaponProficient,
	passiveBreakdown,
	speed,
	speedLines,
	speedSources,
	spendHitDice,
	traitLines,
	weaponAttack,
	weaponProficiency,
	weaponProperties,
	weaponSets,
} from "../../engine/sheetStats";
import { skillBreakdown } from "../../engine/skills";
import type { AbilityScores, CharacterClass, InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";

const SCORES: AbilityScores = { STR: 18, DEX: 14, CON: 14, INT: 10, WIS: 12, CHA: 16 };

/**
 * Makes resolved effects with no features, with optional changes.
 *
 * @param change - Edits applied to the empty result.
 * @returns The resolved effects.
 */
function resolved(change: (r: ResolvedEffects) => void = () => {}): ResolvedEffects {
	const r = resolveMechanicalEffects([], 1);
	change(r);
	return r;
}

/**
 * Makes an item row with only the fields a test sets.
 *
 * @param fields - Fields to set.
 * @returns The item.
 */
function item(fields: Partial<ContentItem>): ContentItem {
	return {
		id: "x",
		sourceId: "srd2024",
		name: "Thing",
		type: "weapon",
		weight: 0,
		cost: "0",
		featureIds: null,
		actionIds: null,
		damageDice: null,
		damageType: null,
		weaponProperties: null,
		weaponRange: null,
		baseAc: null,
		armorType: null,
		stealthDisadvantage: null,
		maxDexBonus: null,
		requiresAttunement: null,
		charges: null,
		rechargeOn: null,
		rarity: null,
		description: null,
		extraData: null,
		...fields,
	};
}

/**
 * Makes an inventory entry.
 *
 * @param id - Entry id.
 * @param equipped - Whether it's equipped.
 * @returns The entry.
 */
function entry(id: string, equipped = true): InventoryEntry {
	return { id, itemContentId: id, quantity: 1, equipped, attuned: false };
}

/**
 * A weapon property as the content stores it.
 *
 * @param name - Its name.
 * @param type - Its type ("Mastery"), or null.
 * @param detail - Its detail ("range 20/60"), or null.
 * @returns The property.
 */
const prop = (name: string, type: string | null = null, detail: string | null = null) => ({ property: { name, type }, detail });

const GREATAXE = item({
	id: "srd-2024_greataxe",
	name: "Greataxe",
	damageDice: "1d12",
	damageType: "slashing",
	weaponProperties: JSON.stringify([prop("Cleave", "Mastery"), prop("Heavy"), prop("Two-Handed")]),
	extraData: JSON.stringify({ isSimple: false }),
});
const RAPIER = item({
	id: "srd-2024_rapier",
	name: "Rapier",
	damageDice: "1d8",
	damageType: "piercing",
	weaponProperties: JSON.stringify([prop("Vex", "Mastery"), prop("Finesse")]),
	extraData: JSON.stringify({ isSimple: false }),
});
const LONGBOW = item({
	name: "Longbow",
	damageDice: "1d8",
	weaponProperties: JSON.stringify([prop("Ammunition", null, "Range 150/600; Arrow"), prop("Heavy")]),
	extraData: JSON.stringify({ isSimple: false }),
});
const SHIELD = item({ name: "Shield", baseAc: 2, armorType: "heavy" });
const CHAIN_MAIL = item({ name: "Chain Mail", baseAc: 16, armorType: "heavy" });
const SCALE = item({ name: "Scale Mail", baseAc: 14, armorType: "medium", maxDexBonus: 2 });
const LEATHER = item({ name: "Leather Armor", baseAc: 11, armorType: "light" });

describe("armorClass", () => {
	it("is 10 + Dexterity with no armor", () => {
		expect(armorClass(SCORES, resolved(), []).total).toBe(12);
	});

	it("uses heavy armor's base without Dexterity, plus a shield", () => {
		const ac = armorClass(SCORES, resolved(), [CHAIN_MAIL, SHIELD]);
		expect(ac.total).toBe(18);
		expect(ac.parts).toEqual([
			{ label: "Chain Mail", amount: 16, source: expect.objectContaining({ kind: "item", name: "Chain Mail" }) },
			{ label: "Shield", amount: 2, source: expect.objectContaining({ kind: "item", name: "Shield" }) },
		]);
	});

	it("caps Dexterity for medium armor and adds it all for light", () => {
		expect(armorClass({ ...SCORES, DEX: 18 }, resolved(), [SCALE]).total).toBe(16);
		expect(armorClass({ ...SCORES, DEX: 18 }, resolved(), [LEATHER]).total).toBe(15);
	});

	it("uses a better unarmored formula and adds feature bonuses", () => {
		const r = resolved((x) => {
			x.ac = { formulas: [{ formula: "Unarmored Defense", amount: 15, abilities: [], requiresUnarmored: true, requiresNoShield: false }], bonuses: 1, armorBonuses: 0, unarmoredBonuses: [], minimums: [] };
		});
		expect(armorClass(SCORES, r, []).total).toBe(16);
		expect(armorClass(SCORES, r, [CHAIN_MAIL]).total).toBe(17);
	});

	it("drops a formula that doesn't allow a shield, for one that does if there is any", () => {
		const monk = { type: "AC" as const, id: "m", mode: "formula" as const, formula: "Monk", amount: 16, requiresUnarmored: true, requiresNoShield: true };
		const barbarian = { ...monk, id: "b", formula: "Barbarian", amount: 14, requiresNoShield: false };
		const dex = 10 + Math.floor((SCORES.DEX - 10) / 2);
		expect(armorClass(SCORES, resolveMechanicalEffects([monk], 1), []).total).toBe(16);
		expect(armorClass(SCORES, resolveMechanicalEffects([monk], 1), [SHIELD]).total).toBe(dex + 2);
		expect(armorClass(SCORES, resolveMechanicalEffects([monk, barbarian], 1), [SHIELD]).total).toBe(16);
		expect(armorClass(SCORES, resolveMechanicalEffects([barbarian], 1), [SHIELD]).total).toBe(16);
	});

	it("recognizes the SRD Shield even though it's listed as heavy armor", () => {
		expect(isShield(SHIELD)).toBe(true);
		expect(isShield(CHAIN_MAIL)).toBe(false);
	});
});

describe("speed", () => {
	it("uses the species speed, less 5 ft per Exhaustion level", () => {
		expect(speed(30, resolved(), 0).walk).toBe(30);
		expect(speed(30, resolved(), 2).walk).toBe(20);
		expect(speed(10, resolved(), 6).walk).toBe(0);
	});

	it("adds feature bonuses to the species speed, and uses a higher set speed", () => {
		const fast = resolveMechanicalEffects([{ type: "SpeedModifier", mode: "walk", amount: 10, operation: "add" } as never], 1);
		expect(speed(30, fast, 0).walk).toBe(40);
		expect(speed(30, fast, 1).parts).toEqual([
			{ label: "Species", amount: 30 },
			{ label: "Features", amount: 10 },
			{ label: "Exhaustion 1", amount: -5 },
		]);
		const set = resolveMechanicalEffects(
			[
				{ type: "SpeedModifier", mode: "walk", amount: 40, operation: "set" },
				{ type: "SpeedModifier", mode: "walk", amount: 5, operation: "add" },
			] as never,
			1,
		);
		expect(speed(30, set, 0).walk).toBe(45);
		expect(speed(50, set, 0).walk).toBe(55);
	});

	it("stops every speed with a Speed of 0, whatever else there is, and names it", () => {
		const grappled = { kind: "condition" as const, key: "condition:grappled", name: "Grappled" };
		const effects = [
			{ effect: { type: "SpeedModifier", id: "f", mode: "fly", amount: 60, operation: "set" }, source: null },
			{ effect: { type: "SpeedModifier", id: "h", mode: "walk", amount: 2, operation: "multiply" }, source: null },
			{ effect: { type: "SpeedModifier", id: "g", mode: "walk", amount: 0, operation: "multiply" }, source: grappled },
		] as never[];
		const info = speed(30, resolveSourcedEffects(effects, 5), 2);
		expect(info).toMatchObject({ walk: 0, others: [{ mode: "fly", feet: 0 }] });
		expect(info.parts.at(-1)).toEqual({ label: "Grappled (Speed 0)", amount: -60, source: grappled });
		// A speed set by hand is the last word.
		expect(speed(30, resolveSourcedEffects(effects, 5, { speed: 15 }), 0)).toMatchObject({ walk: 15, worked: 0 });
	});

	it("shows another movement mode", () => {
		const r = resolved((x) => {
			x.speeds.fly = 30;
		});
		expect(speed(25, r, 0).others).toEqual([{ mode: "fly", feet: 30 }]);
		expect(speed(25, r, 2).others).toEqual([{ mode: "fly", feet: 20 }]);
		expect(speed(25, r, 6).others).toEqual([{ mode: "fly", feet: 0 }]);
	});

	it("shows every speed, with the ones equal to walking following it", () => {
		const roving = resolveMechanicalEffects(
			[
				{ type: "SpeedModifier", id: "w", mode: "walk", amount: 10, operation: "add", condition: "noHeavyArmor" },
				{ type: "SpeedModifier", id: "c", mode: "climb", amount: 0, operation: "set", equalsWalk: true },
				{ type: "SpeedModifier", id: "s", mode: "swim", amount: 0, operation: "set", equalsWalk: true },
				{ type: "SpeedModifier", id: "f", mode: "fly", amount: 60, operation: "set" },
			],
			6,
		);
		const { walk, others } = speed(30, roving, 0);
		expect(walk).toBe(40);
		expect(speedLines(others)).toEqual(["fly 60 ft", "climb, swim 40 ft"]);
		// Heavy armor takes the bonus from all three; Exhaustion and a heavy load slow every speed.
		expect(speedLines(speed(30, roving, 0, null, [CHAIN_MAIL]).others)).toEqual(["fly 60 ft", "climb, swim 30 ft"]);
		expect(speedLines(speed(30, roving, 1).others)).toEqual(["fly 55 ft", "climb, swim 35 ft"]);
		expect(speedLines(speed(30, roving, 0, { feet: 5, label: "Load" }).others)).toEqual(["fly, climb, swim 5 ft"]);
	});

	it("names what gives a speed besides walking, and marks one set by hand", () => {
		const wings: EffectSource = { kind: "spell", key: "spell:fly", name: "Fly" };
		const boots: EffectSource = { kind: "item", key: "item:b", name: "Winged Boots" };
		const fly = { type: "SpeedModifier" as const, id: "f", mode: "fly" as const, amount: 60, operation: "set" as const };
		const r = resolveSourcedEffects([{ effect: fly, source: wings }, { effect: { ...fly, amount: 30 }, source: boots }, { effect: { ...fly, id: "w", mode: "walk", amount: 10, operation: "add" }, source: boots }], 5);
		expect(speedSources(r, "fly")).toEqual([wings, boots]);
		expect(speedSources(r, "climb")).toEqual([]);
		expect(speedLines(speed(30, { ...r, byHand: { "speed:fly": 45 } }, 0).others)).toEqual(["fly ✎ 45 ft"]);
	});

	it("keeps a set climb speed that is higher than walking", () => {
		const both = resolveMechanicalEffects(
			[
				{ type: "SpeedModifier", id: "a", mode: "climb", amount: 50, operation: "set" },
				{ type: "SpeedModifier", id: "b", mode: "climb", amount: 0, operation: "set", equalsWalk: true },
			],
			1,
		);
		expect(speed(30, both, 0).others).toEqual([{ mode: "climb", feet: 50 }]);
		expect(speed(60, both, 0).others).toEqual([{ mode: "climb", feet: 60 }]);
		expect(speedLines([])).toEqual([]);
	});
});

describe("weaponProperties", () => {
	it("separates mastery and keeps details", () => {
		expect(weaponProperties(LONGBOW)).toEqual({ properties: ["Ammunition (Range 150/600; Arrow)", "Heavy"], mastery: null });
		expect(weaponProperties(GREATAXE).mastery).toBe("Cleave");
	});

	it("copes with missing or broken property data", () => {
		expect(weaponProperties(item({ weaponProperties: "not json" }))).toEqual({ properties: [], mastery: null });
	});
});

describe("isWeaponProficient", () => {
	it("follows the first class's weapon training", () => {
		expect(isWeaponProficient(GREATAXE, [{ name: "Paladin", order: 0 }], resolved())).toBe(true);
		expect(isWeaponProficient(GREATAXE, [{ name: "Wizard", order: 0 }], resolved())).toBe(false);
		expect(isWeaponProficient(RAPIER, [{ name: "Rogue", order: 0 }], resolved())).toBe(true);
		expect(isWeaponProficient(GREATAXE, [{ name: "Rogue", order: 0 }], resolved())).toBe(false);
	});

	it("gives Martial weapons from a later Fighter class but not a later Rogue", () => {
		expect(isWeaponProficient(GREATAXE, [{ name: "Wizard", order: 0 }, { name: "Fighter", order: 1 }], resolved())).toBe(true);
		expect(isWeaponProficient(RAPIER, [{ name: "Wizard", order: 0 }, { name: "Rogue", order: 1 }], resolved())).toBe(false);
	});

	it("counts weapon proficiencies from features", () => {
		const r = resolved((x) => {
			x.proficiencies.push({ key: "greataxe", category: "weapon", level: "full" });
		});
		expect(isWeaponProficient(GREATAXE, [{ name: "Wizard", order: 0 }], r)).toBe(true);
	});

	it("says what gives it, and the attack names it", () => {
		const source: EffectSource = { kind: "feature", key: "custom:t", name: "Axe Training" };
		const taught = resolved((x) => {
			x.proficiencies.push({ key: "greataxe", category: "weapon", level: "full", source });
		});
		const wizard = [{ name: "Wizard", order: 0 }];
		expect(weaponProficiency(GREATAXE, [{ name: "Paladin", order: 0 }], resolved())).toEqual({ from: "Paladin" });
		expect(weaponProficiency(GREATAXE, wizard, resolved())).toBeNull();
		/**
		 * The attack's lines, without the ability's.
		 *
		 * @param by - What gives the proficiency.
		 * @returns The other lines.
		 */
		const lines = (by: ReturnType<typeof weaponProficiency>) => weaponAttack(entry("a"), GREATAXE, SCORES, 5, by, resolved())!.hit.parts.slice(1);
		expect(lines(weaponProficiency(GREATAXE, [{ name: "Paladin", order: 0 }], resolved()))).toEqual([{ label: "Proficiency: Paladin", amount: 3 }]);
		expect(lines(weaponProficiency(GREATAXE, wizard, taught))).toEqual([{ label: "Proficiency: Axe Training", amount: 3, source }]);
		expect(lines(null)).toEqual([]);
	});
});

describe("weaponAttack", () => {
	it("uses Strength and proficiency for a melee weapon", () => {
		const a = weaponAttack(entry("srd-2024_greataxe"), GREATAXE, SCORES, 5, true, resolved())!;
		expect(a.hit.total).toBe(7);
		expect(a.damage).toEqual({ dice: [{ count: 1, sides: 12 }], modifier: 4, damageType: "slashing" });
		expect(a.mastery).toBe("Cleave");
	});

	it("uses the better of Strength and Dexterity for Finesse, and Dexterity for ranged", () => {
		const dexy = { ...SCORES, STR: 10, DEX: 18 };
		expect(weaponAttack(entry("r"), RAPIER, dexy, 1, true, resolved())!.ability).toBe("DEX");
		expect(weaponAttack(entry("r"), RAPIER, SCORES, 1, true, resolved())!.ability).toBe("STR");
		expect(weaponAttack(entry("b"), LONGBOW, SCORES, 1, false, resolved())!.hit.total).toBe(2);
	});

	it("adds feature bonuses and returns null without damage dice", () => {
		const r = resolved((x) => {
			x.flatBonuses.attackRoll = 1;
			x.flatBonuses.damageRoll = 2;
		});
		const a = weaponAttack(entry("a"), GREATAXE, SCORES, 1, true, r)!;
		expect(a.hit.total).toBe(4 + 2 + 1);
		expect(a.damage.modifier).toBe(6);
		expect(weaponAttack(entry("n"), item({ damageDice: "special" }), SCORES, 1, true, r)).toBeNull();
	});
});

describe("weaponSets and equipWeaponSet", () => {
	const inv = [entry("axe"), entry("sword", false), entry("shield", false), entry("rope", false)];

	it("falls back to one Equipped set without loadouts", () => {
		expect(weaponSets([], inv)).toEqual([{ id: "equipped", name: "Equipped", entryIds: ["axe"], equipped: true }]);
	});

	it("puts the equipped loadout first", () => {
		const sets = weaponSets(
			[
				{ id: "a", name: "Sword and board", equippedItemIds: ["sword", "shield"] },
				{ id: "b", name: "Big axe", equippedItemIds: ["axe"] },
			],
			inv,
		);
		expect(sets.map((s) => [s.id, s.equipped])).toEqual([
			["b", true],
			["a", false],
		]);
	});

	it("picks the larger set when one set contains another", () => {
		const loadouts = [
			{ id: "s", name: "Sword", equippedItemIds: ["sword"] },
			{ id: "sd", name: "Sword and dagger", equippedItemIds: ["sword", "dagger"] },
		];
		const both = [entry("sword"), entry("dagger"), entry("ring")];
		expect(weaponSets(loadouts, both).map((s) => [s.id, s.equipped])).toEqual([
			["sd", true],
			["s", false],
		]);
		const swordOnly = [entry("sword"), entry("dagger", false)];
		expect(weaponSets(loadouts, swordOnly)[0]).toMatchObject({ id: "s", equipped: true });
		const sets = weaponSets(loadouts, swordOnly);
		expect(weaponSets(loadouts, equipWeaponSet(swordOnly, sets, "sd"))[0]).toMatchObject({ id: "sd", equipped: true });
	});

	it("takes a set's items out of their container when it's equipped", () => {
		const stored = [{ ...entry("sword", false), containerId: "bag" }, entry("bag", false)];
		const sets = weaponSets([{ id: "s", name: "Sword", equippedItemIds: ["sword"] }], stored);
		expect(equipWeaponSet(stored, sets, "s").find((e) => e.id === "sword")).toMatchObject({ equipped: true, containerId: undefined });
	});

	it("marks no set equipped when none is fully equipped", () => {
		const sets = weaponSets([{ id: "a", name: "A", equippedItemIds: ["x", "y"] }], [entry("x"), entry("y", false)]);
		expect(sets).toEqual([{ id: "a", name: "A", entryIds: ["x", "y"], equipped: false }]);
	});

	it("equips one set and unequips the others, leaving other items alone", () => {
		const loadouts = [
			{ id: "a", name: "A", equippedItemIds: ["sword", "shield"] },
			{ id: "b", name: "B", equippedItemIds: ["axe"] },
		];
		const next = equipWeaponSet([...inv, entry("ring")], weaponSets(loadouts, inv), "a");
		expect(next.filter((e) => e.equipped).map((e) => e.id)).toEqual(["sword", "shield", "ring"]);
		expect(equipWeaponSet(inv, [], "missing")).toBe(inv);
	});
});

describe("hit dice", () => {
	const classes: CharacterClass[] = [
		{ id: "1", characterId: "c", classId: "pal", subclassId: null, level: 5, order: 0 },
		{ id: "2", characterId: "c", classId: "fig", subclassId: null, level: 2, order: 1 },
		{ id: "3", characterId: "c", classId: "wiz", subclassId: null, level: 1, order: 2 },
	];
	const content = { pal: { hitDie: 10, name: "Paladin" }, fig: { hitDie: 10, name: "Fighter" }, wiz: { hitDie: 6, name: "Wizard" } };

	it("groups by die size, largest first, less those spent", () => {
		expect(hitDicePools(classes, content, { d10: 3 }, {})).toEqual([
			{ die: "d10", sides: 10, total: 7, remaining: 4, classNames: ["Paladin", "Fighter"] },
			{ die: "d6", sides: 6, total: 1, remaining: 1, classNames: ["Wizard"] },
		]);
	});

	it("skips classes whose content is missing", () => {
		expect(hitDicePools(classes, {}, {}, {})).toEqual([]);
	});

	it("rolls each die plus Constitution, at least 1 each, up to what's left", () => {
		const pool = hitDicePools(classes, content, { d10: 5 }, {})[0];
		const faces = [7, 1, 9];
		const spend = spendHitDice(pool, 3, -1, { d10: 5 }, () => faces.shift()!);
		expect(spend.rolls).toEqual([7, 1]);
		expect(spend.healed).toBe(6 + 1);
		expect(spend.used).toEqual({ d10: 7 });
	});

	it("spends nothing when none are left", () => {
		const pool = hitDicePools(classes, content, { d6: 1 }, {})[1];
		const spend = spendHitDice(pool, 2, 2, { d6: 1 }, () => 6);
		expect(spend).toEqual({ rolls: [], healed: 0, conModifier: 2, used: { d6: 1 } });
	});
});

describe("skill, passive and initiative breakdowns", () => {
	it("adds proficiency and expertise", () => {
		const r = resolved((x) => {
			x.proficiencies.push({ key: "perception", category: "skill", level: "expertise" });
		});
		const b = skillBreakdown("perception", SCORES, 5, r, []);
		expect(b.parts).toEqual([
			{ label: "Wisdom modifier", amount: 1 },
			{ label: "Expertise", amount: 6 },
		]);
		expect(passiveBreakdown(b, "perception", {}).total).toBe(17);
	});

	it("follows a skill's changed ability, but not a copy's", () => {
		const moved = { id: "insight", kind: "skill" as const, baseKey: "insight", name: null, ability: "CHA" as const, proficiency: null, description: null };
		expect(skillBreakdown("insight", SCORES, 1, resolved(), [moved]).total).toBe(3);
		expect(skillBreakdown("insight", SCORES, 1, resolved(), [{ ...moved, id: "insight@CHA" }]).total).toBe(1);
	});

	it("adds feature bonuses to initiative", () => {
		const r = resolved((x) => {
			x.flatBonuses.initiative = 5;
		});
		expect(initiativeBreakdown(SCORES, r).total).toBe(7);
	});
});

describe("traitLines", () => {
	/**
	 * Makes a source with a name.
	 *
	 * @param name - The name, also its key.
	 * @returns The source.
	 */
	const source = (name: string) => ({ kind: "condition" as const, key: name, name });

	it("lists what others have on attacks against the character, what always counts first", () => {
		const effects = [
			{ effect: { type: "AttacksAgainst", id: "a", state: "advantage", when: "if the attacker is within 5 feet of you" }, source: source("Prone") },
			{ effect: { type: "AttacksAgainst", id: "b", state: "disadvantage" }, source: source("Blur") },
			{ effect: { type: "AttacksAgainst", id: "c", state: "disadvantage" }, source: source("Invisible") },
		] as never[];
		expect(traitLines(resolveSourcedEffects(effects, 5))).toEqual([
			{
				kind: "attacksAgainst",
				title: "Attacks against you",
				entries: [
					{ label: "Disadvantage", sources: [source("Blur"), source("Invisible")] },
					{ label: "Advantage if the attacker is within 5 feet of you", sources: [source("Prone")] },
				],
			},
		]);
	});

	it("says All damage for what covers every type, and lists what gives one type as well", () => {
		const effects = [
			{ effect: { type: "DamageResistance", id: "a", damageTypes: [...DAMAGE_TYPES], level: "resistance" }, source: source("Petrified") },
			{ effect: { type: "DamageResistance", id: "b", damageTypes: ["fire"], level: "resistance" }, source: source("Ring") },
		] as never[];
		expect(traitLines(resolveSourcedEffects(effects, 5))[0].entries).toEqual([
			{ label: "All damage", sources: [source("Petrified")] },
			{ label: "Fire", sources: [source("Ring")] },
		]);
	});
});
