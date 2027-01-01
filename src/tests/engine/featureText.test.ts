/**
 * Tests for reading a feature's numbers from its rules text
 * (engine/featureText): the wording it knows, what it must leave alone, and
 * counting a feature once when the character has it twice.
 */

import { armorClass, initiativeBreakdown, speed } from "../../engine/sheetStats";
import { effectiveAbilityScores } from "../../engine/abilities";
import { characterEffects, featText, readFeatureText, ruleFeaturesOf, withEditedText, type RuleFeature, type TextContext } from "../../engine/featureText";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import type { CharacterFeature } from "../../types/character";
import type { ContentFeature, ContentItem } from "../../types/content";
import type { MechanicalEffect } from "../../types/mechanicalEffects";

const SCORES = { STR: 10, DEX: 15, CON: 16, INT: 8, WIS: 14, CHA: 18 };
const CHAIN_MAIL = { id: "chain", name: "Chain Mail", baseAc: 16, armorType: "HEAVY" } as unknown as ContentItem;
const LEATHER = { id: "leather", name: "Leather Armor", baseAc: 11, armorType: "LIGHT" } as unknown as ContentItem;
const SHIELD = { id: "shield", name: "Shield", baseAc: 2, armorType: "HEAVY" } as unknown as ContentItem;

// The SRD 5.2 wording, as Open5e gives it.
const BARBARIAN_AC = "While you aren't wearing any armor, your base Armor Class equals 10 plus your Dexterity and Constitution modifiers. You can use a Shield and still gain this benefit.";
const MONK_AC = "While you aren't wearing armor or wielding a Shield, your base Armor Class equals 10 plus your Dexterity and Wisdom modifiers.";
const DRACONIC =
	"The magic in your body manifests physical traits of your draconic gift. Your Hit Point maximum increases by 3, and it increases by 1 whenever you gain another Sorcerer level.\n\nParts of you are also covered by dragon-like scales. While you aren't wearing armor, your base Armor Class equals 10 plus your Dexterity and Charisma modifiers.";
const DWARF = "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.";
const ALERT = "You gain the following benefits.\n\n**Initiative Proficiency.** When you roll Initiative, you can add your Proficiency Bonus to the roll.";
const DEFENSE = "While you're wearing Light, Medium, or Heavy armor, you gain a +1 bonus to Armor Class.";
const MONK_SPEED = "Your speed increases by 10 feet while you aren't wearing armor or wielding a Shield. This bonus increases when you reach certain Monk levels, as shown on the Monk Features table.";

/**
 * Reads a text's effects at a level.
 *
 * @param text - The rules text.
 * @param ctx - What differs from a level 5 character with no class known.
 * @returns The effects.
 */
function read(text: string, ctx: Partial<TextContext> = {}): MechanicalEffect[] {
	return readFeatureText("Test", text, { level: 5, classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map(), ...ctx }).map((e) => e.effect);
}

/**
 * A feature from the content.
 *
 * @param name - Its name.
 * @param text - Its text.
 * @param fields - Other fields.
 * @returns The feature.
 */
function rule(name: string, text: string, fields: Partial<RuleFeature> = {}): RuleFeature {
	return { id: `srd_${name.toLowerCase().replace(/ /g, "-")}`, name, text, classLevel: 5, gainedAt: 1, tableValue: null, ...fields };
}

/**
 * A feature row on the character.
 *
 * @param name - Its name.
 * @param description - Its text.
 * @param effects - Its saved effects.
 * @returns The row.
 */
function own(name: string, description: string | null, effects: MechanicalEffect[] | null = null): CharacterFeature {
	return { id: name, characterId: "c", grantSource: "manual", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: effects, snapshot: null, name, description };
}

/**
 * The numbers of a character with some features.
 *
 * @param rows - Their own rows.
 * @param rules - Their content features.
 * @param level - Their level, all in one class.
 * @returns The resolved effects.
 */
function resolve(rows: CharacterFeature[], rules: RuleFeature[], level = 5) {
	return resolveMechanicalEffects(characterEffects(rows, rules, [{ classId: "srd_monk", level }]), level);
}

describe("armor class", () => {
	it("counts a Barbarian's Constitution without armor, with or without a shield", () => {
		const r = resolve([], [rule("Unarmored Defense", BARBARIAN_AC)]);
		expect(armorClass(SCORES, r, [])).toEqual({
			total: 15,
			parts: [
				{ label: "Unarmored Defense", amount: 10 },
				{ label: "Dexterity modifier", amount: 2 },
				{ label: "Constitution modifier", amount: 3 },
			],
		});
		expect(armorClass(SCORES, r, [SHIELD]).total).toBe(17);
		expect(armorClass(SCORES, r, [LEATHER]).total).toBe(13);
	});

	it("counts a Monk's Wisdom only without a shield, and follows the scores", () => {
		const r = resolve([], [rule("Unarmored Defense", MONK_AC)]);
		expect(armorClass(SCORES, r, []).total).toBe(14);
		expect(armorClass(SCORES, r, [SHIELD]).total).toBe(14); // 10 + 2, and 2 for the shield
		expect(armorClass({ ...SCORES, WIS: 20 }, r, []).total).toBe(17);
		expect(armorClass({ ...SCORES, WIS: 6 }, r, []).total).toBe(12);
	});

	it("uses the best of two formulas for what's worn", () => {
		const r = resolve([], [rule("Unarmored Defense", MONK_AC), rule("Draconic Resilience", DRACONIC)]);
		expect(armorClass(SCORES, r, []).total).toBe(16);
		expect(armorClass({ ...SCORES, WIS: 20 }, r, []).total).toBe(17);
		expect(armorClass({ ...SCORES, WIS: 20 }, r, [SHIELD]).total).toBe(18);
	});

	it("reads the 2014 wording", () => {
		expect(read("While you are not wearing any armor, your Armor Class equals 10 + your Dexterity modifier + your Constitution modifier.")).toMatchObject([{ amount: 10, abilities: ["DEX", "CON"] }]);
		expect(read("Beginning at 1st level, while you are wearing no armor and not wielding a shield, your AC equals 10 + your Dexterity modifier + your Wisdom modifier.")).toMatchObject([{ abilities: ["DEX", "WIS"], requiresNoShield: true }]);
		expect(read("When you aren’t wearing armor, your AC equals 13 + your Dexterity modifier.")).toMatchObject([{ amount: 13, abilities: ["DEX"] }]);
	});

	it("adds the Defense style only in armor", () => {
		const r = resolve([], [rule("Defense", DEFENSE)]);
		expect(armorClass(SCORES, r, [CHAIN_MAIL]).total).toBe(17);
		expect(armorClass(SCORES, r, []).total).toBe(12);
		expect(armorClass(SCORES, r, [SHIELD]).total).toBe(14);
	});
});

describe("hit points", () => {
	it("grows Dwarven Toughness with the character and Draconic Resilience with the class", () => {
		expect(read(DWARF, { gainedAt: 1 })).toMatchObject([{ target: "maxHp", amount: 5 }]);
		const levels = new Map([["sorcerer", 4]]);
		expect(read(DRACONIC, { level: 9, gainedAt: 3, classLevels: levels })[0]).toMatchObject({ target: "maxHp", amount: 4 });
		// An imported row doesn't say when it was gained.
		expect(read(DRACONIC, { level: 9, classLevels: levels })[0]).toMatchObject({ amount: 4 });
		// Without the class there's no level to count.
		expect(read(DRACONIC, { level: 9 }).map((e) => e.type)).toEqual(["AC"]);
	});

	it("reads twice the level for Tough", () => {
		const text = "Your Hit Point maximum increases by an amount equal to twice your character level when you gain this feat. Whenever you gain a character level thereafter, your Hit Point maximum increases by an additional 2 Hit Points.";
		expect(resolve([own("Tough", text)], [], 7).flatBonuses.maxHp).toBe(14);
	});

	it("counts a feature written in by hand from the level it was added", () => {
		const five = "Your Hit Point maximum increases by 5, and it increases by 1 again whenever you gain a level.";
		expect(resolve([{ ...own("Hardy", five), grantedAtLevel: 3 }], [], 4).flatBonuses.maxHp).toBe(6);
		// "1, and 1 again" is 1 for every level, whenever it was written in.
		expect(resolve([{ ...own("Dwarf blood", DWARF), grantedAtLevel: 3 }], [], 4).flatBonuses.maxHp).toBe(4);
	});

	it("counts a class level written as \"in this class\"", () => {
		const text = "At 1st level, your hit point maximum increases by 1 and increases by 1 again whenever you gain a level in this class.";
		expect(read(text, { classLevel: 3, gainedAt: 1 })).toMatchObject([{ amount: 3 }]);
		expect(read(text)).toEqual([]);
	});
});

describe("ability scores", () => {
	const CHAMPION = "You embody primal power. Your Strength and Constitution scores increase by 4, to a maximum of 25.";
	const BODY_AND_MIND = "You have developed your body and mind to new heights. Your Dexterity and Wisdom scores increase by 4, to a maximum of 25.";

	it("raises the two scores a level 20 feature names, up to its maximum", () => {
		const base = { STR: 20, DEX: 15, CON: 22, INT: 8, WIS: 14, CHA: 18 };
		expect(effectiveAbilityScores(base, resolve([], [rule("Primal Champion", CHAMPION)], 20))).toEqual({ ...base, STR: 24, CON: 25 });
		expect(effectiveAbilityScores(base, resolve([], [rule("Body and Mind", BODY_AND_MIND)], 20))).toEqual({ ...base, DEX: 19, WIS: 18 });
	});

	it("counts the maximum after every other bonus", () => {
		const asi: MechanicalEffect = { type: "AbilityScoreBonus", id: "asi", ability: "STR", amount: 3 };
		expect(effectiveAbilityScores({ ...SCORES, STR: 20 }, resolve([own("Ability Score Improvement", null, [asi])], [rule("Primal Champion", CHAMPION)], 20)).STR).toBe(25);
	});

	it("counts a feature the character has twice once", () => {
		const r = resolve([own("Primal Champion", CHAMPION)], [rule("Primal Champion", CHAMPION)], 20);
		expect(r.scoreIncreases).toHaveLength(2);
		const saved: MechanicalEffect = { type: "AbilityScoreBonus", id: "s", ability: "STR", amount: 4 };
		const both = resolve([own("Primal Champion", null, [saved])], [rule("Primal Champion", CHAMPION)], 20);
		expect(effectiveAbilityScores({ ...SCORES, STR: 20 }, both).STR).toBe(24);
	});

	it("reads the 2014 wording", () => {
		const text = "At 20th level, you embody the power of the wilds. Your Strength and Constitution scores increase by 4. Your maximum for those scores is now 24.";
		expect(read(text, { level: 20 })).toMatchObject([
			{ ability: "STR", amount: 4, max: 24 },
			{ ability: "CON", amount: 4, max: 24 },
		]);
		// The level it opens with is for the sentences after it too.
		expect(read(text, { level: 19 })).toEqual([]);
	});

	it.each(["\n", "\n\n"])("reads the 2014 maximum on a line of its own (%j)", (gap) => {
		const text = `Your Strength and Constitution scores increase by 4.${gap}Your maximum for those scores is now 24.`;
		expect(read(text)).toMatchObject([{ ability: "STR", max: 24 }, { ability: "CON", max: 24 }]);
		// With nothing before it, it changes nothing.
		expect(read("Your maximum for those scores is now 24.")).toEqual([]);
	});

	it.each([
		// A 2014 species' increase, and picks the builder already saved.
		"Your Dexterity score increases by 2.",
		"Increase your Strength or Dexterity score by 1, to a maximum of 20.",
		"Your Strength or Dexterity score increases by 1, to a maximum of 20.",
		"Your Strength score increases by 4, to a maximum of 25, until you finish a Long Rest.",
	])("leaves alone: %s", (text) => expect(read(text)).toEqual([]));
});

describe("climb and swim speeds", () => {
	const ROVING = "Your Speed increases by 10 feet while you aren't wearing Heavy armor. You also have a Climb Speed and a Swim Speed equal to your Speed.";
	const SECOND_STORY = "You've trained to get into especially hard-to-reach places, granting you these benefits.\n\n**Climber.** You gain a Climb Speed equal to your Speed.\n\n**Jumper.** You can determine your jump distance using your Dexterity rather than your Strength.";

	it("follow the walking speed, with its bonus and the armor that stops it", () => {
		const r = resolve([], [rule("Roving", ROVING)], 6);
		expect(speed(30, r, 0)).toMatchObject({ walk: 40, others: [{ mode: "climb", feet: 40 }, { mode: "swim", feet: 40 }] });
		expect(speed(30, r, 0, null, [CHAIN_MAIL])).toMatchObject({ walk: 30, others: [{ mode: "climb", feet: 30 }, { mode: "swim", feet: 30 }] });
		expect(speed(35, resolve([], [rule("Second-Story Work", SECOND_STORY)], 3), 0).others).toEqual([{ mode: "climb", feet: 35 }]);
	});

	it("reads the 2014 wording, and leaves alone speeds that end or say something else", () => {
		expect(read("You gain a climbing speed equal to your walking speed.")).toMatchObject([{ mode: "climb", equalsWalk: true }]);
		expect(read("You have a climbing speed, a swimming speed, and a flying speed equal to your walking speed.")).toMatchObject([{ mode: "climb" }, { mode: "swim" }, { mode: "fly" }]);
		expect(read("As a Bonus Action, you sprout wings that last for 10 minutes. During that time, you have a Fly Speed equal to your Speed.")).toEqual([]);
		expect(read("You have a Climb Speed and a hover speed equal to your Speed.")).toEqual([]);
	});

	it.each([
		["While transformed, you gain the following benefits. You have a Fly Speed equal to your Speed.", 0],
		["You gain these benefits while you're transformed:\n\n**Wings.** You have a Fly Speed equal to your Speed.", 0],
		["When you gain this feat, you gain the following benefits. You have a Fly Speed equal to your Speed.", 1],
		["You gain the following benefits. You have a Fly Speed equal to your Speed.", 1],
	])("only counts a listed speed that's always there: %s", (text, count) => expect(read(text)).toHaveLength(count));
});

describe("initiative and speed", () => {
	it("adds the proficiency bonus for Alert, growing with the level", () => {
		expect(initiativeBreakdown(SCORES, resolve([own("Alert", ALERT)], [], 4)).total).toBe(4);
		expect(initiativeBreakdown(SCORES, resolve([own("Alert", ALERT)], [], 5)).total).toBe(5);
		expect(read("You gain a +5 bonus to initiative.")).toMatchObject([{ target: "initiative", amount: 5 }]);
	});

	it("ends a sentence at \"ft.\" only before a new one", () => {
		expect(read("Your speed increases by 10 ft. You can stand up using 5 feet of movement.")).toMatchObject([{ amount: 10 }]);
		expect(read("Your speed increases by 10 ft. while you aren't wearing armor.")).toMatchObject([{ amount: 10, condition: "noArmor" }]);
	});

	it("still counts a saved speed with a condition it doesn't know", () => {
		const old = { type: "SpeedModifier", id: "s", mode: "walk", amount: 10, operation: "add", condition: "while raging" } as unknown as MechanicalEffect;
		expect(speed(30, resolve([own("Fast", null, [old])], []), 0, null, [CHAIN_MAIL]).walk).toBe(40);
	});

	it("stops a speed bonus in the armor its text names", () => {
		const fast = resolve([], [rule("Fast Movement", "Your speed increases by 10 feet while you aren't wearing Heavy armor.")]);
		expect(speed(30, fast, 0, null, [LEATHER, SHIELD]).walk).toBe(40);
		expect(speed(30, fast, 0, null, [CHAIN_MAIL]).walk).toBe(30);
		const monk = resolve([], [rule("Unarmoed Movement", MONK_SPEED, { id: "srd_monk_unarmored-movement", tableValue: 15 })]);
		expect(speed(30, monk, 0).walk).toBe(45);
		expect(speed(30, monk, 0, null, [SHIELD]).walk).toBe(30);
		expect(speed(30, monk, 0, null, [LEATHER]).walk).toBe(30);
	});
});

it("reads a sentence wrapped over lines", () => {
	expect(read("While you aren't wearing any armor, your base\nArmor Class equals 10 plus your Dexterity\nand Constitution modifiers.")).toMatchObject([{ abilities: ["DEX", "CON"] }]);
	// A title on its own line isn't part of it.
	expect(read("Swift\nYour speed increases by 10 feet while you aren't wearing armor.")).toMatchObject([{ amount: 10 }]);
});

it("uses the player's edited text for a custom feature, not for a rules one", () => {
	const text = (n: number) => `Your speed increases by ${n} feet.`;
	const rows = [{ ...own("Mine", text(10)), id: "a" }, { ...own("Theirs", text(10)), id: "b", grantSource: "feat" as const }];
	const edited = withEditedText(rows, { "custom:a": { text: text(20) }, "custom:b": { text: text(30) }, "saved:b": { text: text(30) } });
	expect(edited.map((f) => f.description)).toEqual([text(20), text(10)]);
});

it("leaves alone what isn't always on", () => {
	for (const text of [
		"For that duration, you have Advantage on Strength checks, and your Speed increases by 10 feet.",
		"You enter a trance for 1 minute. Your Speed increases by 10 feet.",
		"Your Hit Point maximum increases by 5 for the duration.",
		"While raging, you gain a +2 bonus to Armor Class.",
		"While you aren't wearing armor, your base Armor Class equals 10 plus your Dexterity and Constitution modifiers until the spell ends.",
		"Choose one of the following options.\n\n**Swift.** Your speed increases by 10 feet while you aren't wearing armor.",
		"You have practiced climbing. You can add your Proficiency Bonus to the roll.",
		"As a Bonus Action, you can enter a stance for 1 minute. While you're wearing armor, you gain a +2 bonus to Armor Class.",
		"Your speed increases by 10 feet\nwhile you are transformed.",
		"### Mobile\n\nYour speed increases by 10 feet while you aren't wearing armor.",
		"| 3 | Your speed increases by 10 feet while you aren't wearing armor. |",
		"At 6th level, your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level.",
		"",
	]) {
		expect([text, read(text)]).toEqual([text, []]);
	}
});

describe("a feature the character has twice", () => {
	const HP: MechanicalEffect = { type: "FlatBonus", id: "hp", target: "maxHp", amount: 3 };

	it("counts once, and grows even if it was saved as a number", () => {
		expect(resolve([own("Dwarven Toughness", DWARF, [HP])], [rule("Dwarven Toughness", DWARF)]).flatBonuses.maxHp).toBe(5);
		expect(resolve([own("Dwarven Toughness (Dwarf) 2024", null, [HP])], [rule("Dwarven Toughness", DWARF)]).flatBonuses.maxHp).toBe(5);
	});

	it("keeps a saved number that fixed text would lower", () => {
		const saved: MechanicalEffect = { type: "SpeedModifier", id: "s", mode: "walk", amount: 15, operation: "add" };
		expect(speed(30, resolve([own("Unarmored Movement", MONK_SPEED, [saved])], []), 0).walk).toBe(45);
		// The matched class knows the table, and that armor stops it. Its misspelled name still matches.
		const both = resolve([own("Unarmored Movement", MONK_SPEED, [saved])], [rule("Unarmoed Movement", MONK_SPEED, { id: "srd_monk_unarmored-movement", tableValue: 20 })]);
		expect(speed(30, both, 0).walk).toBe(50);
		expect(speed(30, both, 0, null, [SHIELD]).walk).toBe(30);
	});

	it("keeps the armor condition when a bigger saved speed wins", () => {
		const saved: MechanicalEffect = { type: "SpeedModifier", id: "s", mode: "walk", amount: 15, operation: "add" };
		const r = resolve([own("Unarmored Movement", MONK_SPEED, [saved])], []);
		expect(speed(30, r, 0, null, [SHIELD]).walk).toBe(30);
		expect(speed(30, r, 0).walk).toBe(45);
	});

	it("keeps a Monk's and a Barbarian's Unarmored Defense apart", () => {
		const r = resolve([], [rule("Unarmored Defense", MONK_AC, { id: "srd_monk_unarmored-defense" }), rule("Unarmored Defense", BARBARIAN_AC, { id: "srd_barbarian_unarmored-defense" })]);
		expect(armorClass(SCORES, r, [SHIELD]).total).toBe(17);
		expect(armorClass({ ...SCORES, WIS: 20 }, r, []).total).toBe(17);
	});

	it("counts a species' bonus once when one row stands for all its traits", () => {
		const poison: MechanicalEffect = { type: "DamageResistance", id: "r", damageTypes: ["poison"], level: "resistance" };
		const perLevel: MechanicalEffect = { type: "FlatBonus", id: "hp", target: "maxHp", amount: 1, perLevel: true };
		const trait = rule("Dwarven Toughness", DWARF, { id: "srd-2024_dwarf_dwarven-toughness", classLevel: null });
		const r = resolve([own("Dwarf Traits", DWARF, [perLevel, poison])], [trait]);
		expect(r.flatBonuses.maxHp).toBe(5);
		expect(r.damageResistances).toEqual({ poison: "resistance" });
		// Another species' traits are something else.
		expect(resolve([own("Elf Traits", null, [perLevel])], [trait]).flatBonuses.maxHp).toBe(10);
	});

	it("replaces an imported fixed Unarmored Defense and leaves other saved effects", () => {
		const r = resolve([own("Unarmored Defense", MONK_AC, [{ type: "AC", id: "ac", mode: "formula", formula: "Unarmored Defense", amount: 18, requiresUnarmored: true }, HP])], []);
		expect(armorClass(SCORES, r, []).total).toBe(14);
		expect(r.flatBonuses.maxHp).toBe(3);
	});

	it("takes a missing shield rule from the text for a saved formula", () => {
		const text = "While you aren't wearing armor or wielding a Shield, your base Armor Class equals 10 plus your Constitution and Dexterity modifiers.";
		const saved: MechanicalEffect = { type: "AC", id: "ac", mode: "formula", formula: "Stone Skin", amount: 10, abilities: ["DEX", "CON"], requiresUnarmored: true };
		const r = resolve([own("Stone Skin", text, [saved])], []);
		expect(armorClass(SCORES, r, []).total).toBe(15);
		expect(armorClass(SCORES, r, [SHIELD]).total).toBe(14);
	});

	it("keeps two bonuses that one feature gives", () => {
		const text = "You gain a +1 bonus to Initiative. When you roll Initiative, you can add your Proficiency Bonus to the roll.";
		expect(resolve([own("Quick", text)], []).flatBonuses.initiative).toBe(4);
		expect(resolve([own("Quick", text)], [rule("Quick", text)]).flatBonuses.initiative).toBe(4);
		expect(resolve([own("Quick", text, [{ type: "FlatBonus", id: "i", target: "initiative", amount: 9 }])], []).flatBonuses.initiative).toBe(4);
	});

	it("keeps the armor condition of a saved Defense bonus", () => {
		const r = resolve([own("Defense", DEFENSE, [{ type: "AC", id: "ac", mode: "bonus", amount: 2 }])], []);
		expect(armorClass(SCORES, r, []).total).toBe(12);
		expect(armorClass(SCORES, r, [CHAIN_MAIL]).total).toBe(18);
	});

	it("adds up different features", () => {
		expect(resolve([own("Blessing", null, [HP])], [rule("Dwarven Toughness", DWARF)]).flatBonuses.maxHp).toBe(8);
	});
});

it("finds features by class level, and a background's feat by its name", () => {
	const row = (id: string, name: string, description: string, extra: object = {}) => ({ id, name, description, mechanicalEffects: null, ...extra }) as unknown as ContentFeature;
	const table = JSON.stringify({ classTableData: [{ level: 6, column_value: "+15 ft." }, { level: 2, column_value: "+10 ft." }] });
	const found = ruleFeaturesOf({
		classes: [{ classId: "monk", subclassId: "hand", level: 5 }],
		progressions: { monk: { progression: '[{"level":2,"featureId":"move"},{"level":7,"featureId":"later"}]' }, hand: { progression: '[{"level":3,"featureId":"sub"},{"level":3,"featureId":"bare"}]' } },
		otherIds: ["bgFeat", "missing"],
		features: { bare: { ...row("bare", "Bare", ""), description: null }, move: row("move", "Move", MONK_SPEED, { extraData: table }), later: row("later", "Later", "x"), sub: row("sub", "Sub", "y"), bgFeat: row("bgFeat", "Feat", "Alert") },
		feats: [row("alert", "Alert", "You gain the following benefits.", { mechanicalEffects: JSON.stringify(["When you roll Initiative, you can add your Proficiency Bonus to the roll."]) })],
	});
	expect(found.map((f) => [f.id, f.gainedAt, f.classLevel, f.tableValue])).toEqual([
		["move", 2, 5, 10],
		["sub", 3, 5, null],
		// One without text is there too, so a choice made for it is found in Notes.
		["bare", 3, 5, null],
		["alert", 1, null, null],
	]);
	expect(found[2].text).toBe("");
	expect(found[3].text).toContain("Proficiency Bonus");
	expect(featText({ description: null, mechanicalEffects: "[]" })).toBeNull();
});
