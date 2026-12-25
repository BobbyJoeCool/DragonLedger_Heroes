/**
 * Unit tests for the Character Builder and Level up rules (engine/builder):
 * class traits, multiclass requirements, the choices each level brings,
 * ability score methods, the background bonus, hit points, starting
 * equipment and spell slots.
 */

import {
	asiValid,
	abilitiesIn,
	backgroundAbilities,
	bonusValid,
	cantripCount,
	classSkillChoices,
	coreTraits,
	defaultBonus,
	equipmentOptions,
	fixedHp,
	hpTotal,
	levelChoices,
	itemStackSize,
	matchItem,
	maxSpellLevel,
	meetsMulticlass,
	multiclassBlock,
	multiclassSkillSlot,
	pointBuyCost,
	preparedCount,
	primaryAbilities,
	primaryShort,
	roll4d6,
	spellbookGains,
	spellSlotsFor,
	startingHp,
	weaponMasteryCount,
	withBonuses,
	type ChoiceClass,
} from "../../engine/builder";
import { choiceClass } from "../../data/builder";
import type { AbilityScores } from "../../types/character";
import type { ContentFeature } from "../../types/content";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

/**
 * A content feature row for tests.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param extra - Other fields.
 * @returns The row.
 */
function feature(id: string, name: string, extra: Partial<ContentFeature> = {}): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null, ...extra };
}

/**
 * A class table feature with a value per level.
 *
 * @param id - Its id.
 * @param values - Value at each level from 1.
 * @returns The row.
 */
function table(id: string, values: (number | string)[]): ContentFeature {
	return feature(id, id, { extraData: JSON.stringify({ classTableData: values.map((v, i) => ({ level: i + 1, column_value: String(v) })) }) });
}

const PALADIN_TRAITS = [
	"|||",
	"|---|---|",
	"|Primary Ability|Strength and Charisma|",
	"|Hit Point Die|D10 per Paladin level|",
	"|Saving Throw Proficiencies|Wisdom and Charisma|",
	"|Skill Proficiencies|Choose 2: Athletics, Insight, Intimidation, Medicine, Persuasion, or Religion|",
	"|Armor Training|Light, Medium, and Heavy armor and Shields|",
	"|Starting Equipment|Choose A or B: (A) Chain Mail, Shield, Longsword, 6 Javelins, Holy Symbol, Priest's Pack, and 9 GP; or (B) 150 GP|",
].join("\n");

const PALADIN: ChoiceClass = {
	classId: "pal",
	caster: true,
	progression: JSON.stringify([
		{ level: 1, featureId: "pal_weapon-mastery" },
		{ level: 2, featureId: "pal_fighting-style" },
		{ level: 3, featureId: "pal_subclass" },
		{ level: 4, featureId: "pal_asi" },
		{ level: 8, featureId: "pal_asi" },
		{ level: 19, featureId: "pal_boon" },
	]),
};

const FEATURES: Record<string, ContentFeature> = {
	"pal_weapon-mastery": feature("pal_weapon-mastery", "Weapon Mastery"),
	"pal_fighting-style": feature("pal_fighting-style", "Fighting Style"),
	pal_subclass: feature("pal_subclass", "Paladin Subclass"),
	pal_asi: feature("pal_asi", "Ability Score Improvement"),
	pal_boon: feature("pal_boon", "Epic Boon"),
	"pal_prepared-spells": table("pal_prepared-spells", [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15]),
	"wiz_cantrips": table("wiz_cantrips", [3, 3, 3, 4, 4, 4, 4, 4, 4, 5]),
	"fig_weapon-mastery-count": table("fig_weapon-mastery-count", [3, 3, 3, 4]),
};

const SCORES: AbilityScores = { STR: 15, DEX: 12, CON: 14, INT: 8, WIS: 10, CHA: 13 };

describe("class traits", () => {
	it("reads the core traits table and the primary abilities", () => {
		const traits = coreTraits(PALADIN_TRAITS);
		expect(traits["Saving Throw Proficiencies"]).toBe("Wisdom and Charisma");
		expect(primaryAbilities("Paladin", traits)).toEqual({ abilities: ["STR", "CHA"], any: false });
		expect(primaryShort(primaryAbilities("Paladin", traits))).toBe("Str & Cha");
		expect(primaryAbilities("Fighter", { "Primary Ability": "Strength or Dexterity" })).toEqual({ abilities: ["STR", "DEX"], any: true });
	});

	it("falls back to the 2024 defaults by name, and to none for an unknown class", () => {
		expect(primaryAbilities("Monk", {})).toEqual({ abilities: ["DEX", "WIS"], any: false });
		expect(primaryAbilities("Runecaller", {})).toEqual({ abilities: [], any: false });
		expect(coreTraits(null)).toEqual({});
		expect(abilitiesIn("Charisma, then Strength")).toEqual(["CHA", "STR"]);
	});

	it("reads class skill choices", () => {
		const skills = ["Athletics", "Insight", "Religion", "Stealth"];
		expect(classSkillChoices(coreTraits(PALADIN_TRAITS), skills)).toEqual({ count: 2, options: ["Athletics", "Insight", "Intimidation", "Medicine", "Persuasion", "Religion"] });
		expect(classSkillChoices({ "Skill Proficiencies": "Choose any 3 skills" }, skills)).toEqual({ count: 3, options: skills });
		expect(classSkillChoices({}, skills)).toEqual({ count: 0, options: [] });
	});
});

describe("multiclassing", () => {
	it("needs 13 in every primary ability, or any one for an 'or' class", () => {
		expect(meetsMulticlass({ abilities: ["STR", "CHA"], any: false }, SCORES)).toBe(true);
		expect(meetsMulticlass({ abilities: ["DEX", "WIS"], any: false }, SCORES)).toBe(false);
		expect(meetsMulticlass({ abilities: ["STR", "DEX"], any: true }, { ...SCORES, STR: 8, DEX: 13 })).toBe(true);
		expect(meetsMulticlass({ abilities: [], any: false }, SCORES)).toBe(true);
	});

	it("names every class that falls short", () => {
		const block = multiclassBlock(
			[
				{ name: "Paladin", primary: { abilities: ["STR", "CHA"], any: false } },
				{ name: "Monk", primary: { abilities: ["DEX", "WIS"], any: false } },
			],
			SCORES,
		);
		expect(block).toBe("Monk needs Dexterity 13 and Wisdom 13.");
		expect(multiclassBlock([{ name: "Paladin", primary: { abilities: ["STR", "CHA"], any: false } }], SCORES)).toBeNull();
	});
});

describe("levelChoices", () => {
	it("lists Weapon Mastery and spells at 1, Fighting Style at 2, subclass at 3 and ASIs", () => {
		const slots = levelChoices(PALADIN, FEATURES, 0, 8);
		expect(slots.map((s) => `${s.level}:${s.kind}:${s.count}`)).toEqual([
			"1:weaponMastery:2",
			"1:spells:2",
			"2:fightingStyle:1",
			"2:spells:1",
			"3:subclass:1",
			"3:spells:1",
			"4:asi:1",
			"4:spells:1",
			"5:spells:1",
			"7:spells:1",
			"8:asi:1",
		]);
		expect(slots.find((s) => s.kind === "asi")?.featureId).toBe("pal_asi");
		expect(slots[0].key).toBe("pal:weaponMastery:1");
	});

	it("lists only the new level's choices when leveling up, and the Epic Boon at 19", () => {
		expect(levelChoices(PALADIN, FEATURES, 3, 4).map((s) => s.kind)).toEqual(["asi", "spells"]);
		expect(levelChoices(PALADIN, FEATURES, 18, 19).map((s) => s.kind)).toEqual(["epicBoon", "spells"]);
		expect(levelChoices(PALADIN, FEATURES, 5, 6)).toEqual([]);
	});

	it("counts weapons, cantrips and prepared spells from the class tables", () => {
		const fighter: ChoiceClass = { classId: "fig", caster: false, progression: "[]" };
		expect(weaponMasteryCount(fighter, FEATURES, 4)).toBe(4);
		expect(weaponMasteryCount(PALADIN, FEATURES, 5)).toBe(2);
		expect(weaponMasteryCount(PALADIN, FEATURES, 0)).toBe(0);
		expect(cantripCount({ classId: "wiz", caster: true, progression: "[]" }, FEATURES, 4)).toBe(4);
		expect(preparedCount({ ...PALADIN, caster: false }, FEATURES, 5)).toBe(0);
		expect(levelChoices(fighter, FEATURES, 3, 4).map((s) => `${s.kind}:${s.count}`)).toEqual(["weaponMastery:1"]);
	});

	it("puts a later mastery pick under the Weapon Mastery feature gained at level 1", () => {
		const fighter: ChoiceClass = { classId: "fig", caster: false, progression: JSON.stringify([{ level: 1, featureId: "pal_weapon-mastery" }]) };
		expect(levelChoices(fighter, FEATURES, 3, 4)).toEqual([expect.objectContaining({ kind: "weaponMastery", level: 4, count: 1, featureId: "pal_weapon-mastery" })]);
	});

	it("survives unreadable progression", () => {
		expect(levelChoices({ classId: "x", caster: false, progression: "not json" }, {}, 0, 3).map((s) => s.kind)).toEqual(["subclass"]);
	});
});

describe("ability scores", () => {
	it("prices point buy and rejects scores outside 8–15", () => {
		expect(pointBuyCost({ STR: 15, DEX: 15, CON: 15, INT: 8, WIS: 8, CHA: 8 })).toBe(27);
		expect(pointBuyCost({ STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 })).toBe(0);
		expect(pointBuyCost({ ...SCORES, STR: 16 })).toBeNull();
	});

	it("rolls 4d6 and drops the lowest", () => {
		const dice = [3, 6, 1, 5];
		expect(roll4d6(() => dice.shift()!)).toEqual({ dice: [3, 6, 1, 5], total: 14 });
	});

	it("reads the background's abilities and checks its bonus", () => {
		const allowed = backgroundAbilities([{ name: "Ability Scores", description: "Strength, Dexterity, Constitution", featureType: "BACKGROUND_ASI" }]);
		expect(allowed).toEqual(["STR", "DEX", "CON"]);
		expect(defaultBonus("twoOne", allowed)).toEqual({ STR: 2, DEX: 1 });
		expect(defaultBonus("oneOneOne", allowed)).toEqual({ STR: 1, DEX: 1, CON: 1 });
		expect(defaultBonus("oneOneOne", ["STR"])).toEqual({});
		expect(bonusValid({ STR: 2, CON: 1 }, "twoOne", allowed)).toBe(true);
		expect(bonusValid({ STR: 2, CHA: 1 }, "twoOne", allowed)).toBe(false);
		expect(bonusValid({ STR: 2 }, "twoOne", allowed)).toBe(false);
		expect(bonusValid({ STR: 1, DEX: 1, CON: 1 }, "oneOneOne", allowed)).toBe(true);
		expect(bonusValid({ STR: 1, DEX: 1 }, "oneOneOne", allowed)).toBe(false);
		expect(bonusValid({ CHA: 2, WIS: 1 }, "twoOne", [])).toBe(true);
		expect(backgroundAbilities([])).toEqual([]);
	});

	it("checks an Ability Score Improvement: two points, at most +2 each, never past 20", () => {
		expect(asiValid({ STR: 2 }, SCORES)).toBe(true);
		expect(asiValid({ STR: 1, CHA: 1 }, SCORES)).toBe(true);
		expect(asiValid({ STR: 1 }, SCORES)).toBe(false);
		expect(asiValid({ STR: 2 }, { ...SCORES, STR: 19 })).toBe(false);
		expect(asiValid({ STR: 1, CHA: 1 }, { ...SCORES, STR: 19 })).toBe(true);
		expect(withBonuses(SCORES, { STR: 2 }, { STR: 1, CON: 1 })).toEqual({ ...SCORES, STR: 18, CON: 15 });
	});
});

describe("hit points", () => {
	it("takes the maximum at level 1, then the fixed value or the rolls", () => {
		expect(fixedHp(10)).toBe(6);
		expect(fixedHp(6)).toBe(4);
		const fixed = startingHp([{ classId: "pal", hitDie: 10, level: 3 }], null);
		expect(fixed.map((l) => [l.characterLevel, l.method, l.rollValue])).toEqual([
			[1, "max", 10],
			[2, "average", 6],
			[3, "average", 6],
		]);
		expect(hpTotal(fixed, 2)).toBe(28);
		const rolled = startingHp(
			[
				{ classId: "pal", hitDie: 10, level: 2 },
				{ classId: "wiz", hitDie: 6, level: 1 },
			],
			{ "pal:2": 9, "wiz:1": 12 },
		);
		expect(rolled.map((l) => [l.classId, l.method, l.rollValue])).toEqual([
			["pal", "max", 10],
			["pal", "rolled", 9],
			["wiz", "rolled", 6],
		]);
	});

	it("keeps a roll with its class: another class's level takes the fixed value", () => {
		const levels = startingHp([{ classId: "wiz", hitDie: 6, level: 2 }], { "fig:2": 10 });
		expect(levels.map((l) => [l.method, l.rollValue])).toEqual([
			["max", 6],
			["average", 4],
		]);
	});

	it("gives at least 1 HP a level even with a big Constitution penalty", () => {
		expect(hpTotal([{ rollValue: 1 }, { rollValue: 2 }], -3)).toBe(2);
	});
});

describe("starting equipment", () => {
	it("reads options with quantities and gold", () => {
		const options = equipmentOptions(coreTraits(PALADIN_TRAITS)["Starting Equipment"]);
		expect(options).toEqual([
			{
				key: "A",
				items: [
					{ quantity: 1, name: "Chain Mail" },
					{ quantity: 1, name: "Shield" },
					{ quantity: 1, name: "Longsword" },
					{ quantity: 6, name: "Javelins" },
					{ quantity: 1, name: "Holy Symbol" },
					{ quantity: 1, name: "Priest's Pack" },
				],
				gp: 9,
			},
			{ key: "B", items: [], gp: 150 },
		]);
	});

	it("reads three options and backgrounds' markdown", () => {
		const fighter = equipmentOptions("Choose A, B, or C: (A) Chain Mail, Greatsword, and 4 GP; (B) Scimitar, 20 Arrows, Quiver, and 11 GP; or (C) 155 GP");
		expect(fighter.map((o) => [o.key, o.items.length, o.gp])).toEqual([
			["A", 2, 4],
			["B", 3, 11],
			["C", 0, 155],
		]);
		const soldier = equipmentOptions("*Choose A or B:* (A) Spear, Gaming Set (same as above), Healer's Kit, 14 GP; or (B) 50 GP");
		expect(soldier[0].items.map((i) => i.name)).toEqual(["Spear", "Gaming Set (same as above)", "Healer's Kit"]);
		expect(soldier[0].gp).toBe(14);
		expect(equipmentOptions("Choose your own gear")).toEqual([]);
		expect(equipmentOptions(null)).toEqual([]);
	});

	it("matches plural, possessive and parenthesized names to items", () => {
		const items = [{ name: "Javelin" }, { name: "Priests Pack" }, { name: "Quarterstaff" }, { name: "Arrows" }, { name: "Glass" }];
		expect(matchItem("Javelins", items)?.name).toBe("Javelin");
		expect(matchItem("Priest's Pack", items)?.name).toBe("Priests Pack");
		expect(matchItem("Arcane Focus (Quarterstaff)", items)?.name).toBe("Quarterstaff");
		expect(matchItem("20 Arrows".replace(/^\d+ /, ""), items)?.name).toBe("Arrows");
		expect(matchItem("Glass", items)?.name).toBe("Glass");
		expect(matchItem("Gaming Set (same as above)", items)).toBeNull();
	});

	it("joins the words the SRD text splits after \"Ar\"", () => {
		const druid = equipmentOptions("Choose A or B: (A) Leather Ar mor, Shield, Druidic Focus (Quarterstaff), and 9 GP; or (B) 50 GP");
		const ranger = equipmentOptions("Choose A or B: (A) Longbow, 20 Ar rows, Quiver, and 7 GP; or (B) 150 GP");
		const warlock = equipmentOptions("Choose A or B: (A) Sickle, Ar cane Focus (orb), and 15 GP; or (B) 100 GP");
		expect(druid[0].items[0]).toEqual({ quantity: 1, name: "Leather Armor" });
		expect(ranger[0].items[1]).toEqual({ quantity: 20, name: "Arrows" });
		expect(warlock[0].items[1].name).toBe("Arcane Focus (orb)");
	});

	it("finds a stack the compendium names with its size", () => {
		const items = [{ name: "Arrows (20)" }, { name: "Bolts (20)" }];
		expect(matchItem("Arrows", items)?.name).toBe("Arrows (20)");
		expect(matchItem("Sling Bullets", items)).toBeNull();
		expect(itemStackSize("Arrows (20)")).toBe(20);
		expect(itemStackSize("Arcane Focus (Wand)")).toBe(1);
	});
});

describe("spell slots", () => {
	it("works out slots for casters and keeps slots already used", () => {
		expect(spellSlotsFor([{ casterType: "FULL", level: 3 }], {})).toEqual({ "1": { current: 4, max: 4 }, "2": { current: 2, max: 2 } });
		const leveled = spellSlotsFor([{ casterType: "FULL", level: 4 }], { "1": { current: 1, max: 4 }, "2": { current: 0, max: 2 } });
		expect(leveled).toEqual({ "1": { current: 1, max: 4 }, "2": { current: 1, max: 3 } });
		expect(spellSlotsFor([{ casterType: "NONE", level: 5 }], {})).toEqual({});
	});

	it("keeps pact slots apart and lets half casters add up", () => {
		expect(spellSlotsFor([{ casterType: "PACT", level: 3 }], {})).toEqual({ pact: { current: 2, max: 2 } });
		const multi = spellSlotsFor(
			[
				{ casterType: "HALF", level: 2 },
				{ casterType: "FULL", level: 1 },
			],
			{},
		);
		expect(multi["1"].max).toBe(3);
	});

	it("tells the highest spell level a class prepares", () => {
		expect(maxSpellLevel("FULL", 5)).toBe(3);
		expect(maxSpellLevel("HALF", 1)).toBe(1);
		expect(maxSpellLevel("PACT", 7)).toBe(4);
		expect(maxSpellLevel("NONE", 10)).toBe(0);
		expect(maxSpellLevel("FULL", 0)).toBe(0);
	});
});

describe("choices from a spellbook, a subclass and an added class", () => {
	/**
	 * The choices a fixture class brings.
	 *
	 * @param classId - The class.
	 * @param subclassId - Its subclass, or null.
	 * @param from - The class level before.
	 * @param to - The class level after.
	 * @returns The choices.
	 */
	const slots = (classId: string, subclassId: string | null, from: number, to: number) =>
		levelChoices(choiceClass(CHOICE_CONTENT.classes.find((c) => c.id === classId)!, CHOICE_CONTENT.subclasses.find((s) => s.id === subclassId)), CHOICE_CONTENT.features, from, to);
	/**
	 * The same choices as short text.
	 *
	 * @param args - See `slots`.
	 * @returns "kind:level:count" per choice.
	 */
	const kinds = (...args: Parameters<typeof slots>) => slots(...args).map((s) => `${s.kind}:${s.level}:${s.count}`);

	it("fills a Wizard's spellbook apart from the prepared spells", () => {
		expect(kinds("wiz", null, 0, 1)).toEqual(["spellbook:1:6", "prepared:1:4"]);
		expect(kinds("wiz", null, 1, 2)).toEqual(["spellbook:2:2", "prepared:2:1"]);
		// Several levels at once: the book fills level by level, and the prepared spells come last, together.
		expect(kinds("wiz", null, 0, 3)).toEqual(["spellbook:1:6", "spellbook:2:2", "subclass:3:1", "spellbook:3:2", "prepared:3:6"]);
		// The starting level can change without losing the prepared picks.
		expect(slots("wiz", null, 0, 1).pop()?.key).toBe(slots("wiz", null, 0, 3).pop()?.key);
	});

	it("reads the 2014 spellbook wording, and finds none for other casters", () => {
		const description =
			"At 1st level, you have a spellbook containing six 1st-level wizard spells of your choice. Each time you gain a wizard level, you can add two wizard spells of your choice to your spellbook for free.";
		const old = { classId: "w", caster: true, progression: JSON.stringify([{ level: 1, featureId: "f" }]) };
		expect(spellbookGains(old, { f: feature("f", "Spellbook", { description }) })).toEqual({ first: 6, later: 2 });
		expect(kinds("bard", null, 0, 1)).toEqual(["spells:1:4"]);
	});

	it("adds an Evoker's free spells at 3 and at each new spell level", () => {
		expect(slots("wiz", "evoker", 2, 3).filter((s) => s.featureId === "savant")).toEqual([
			expect.objectContaining({ kind: "spellbook", count: 2, school: "evocation", spellLevelCap: 2, title: "Evocation Savant" }),
		]);
		// Wizard 4 opens no new spell level; Wizard 5 opens level 3.
		expect(slots("wiz", "evoker", 3, 4).some((s) => s.featureId === "savant")).toBe(false);
		expect(slots("wiz", "evoker", 4, 5).filter((s) => s.featureId === "savant")).toEqual([expect.objectContaining({ kind: "spellbook", level: 5, count: 1, school: "evocation" })]);
	});

	it("adds a College of Lore Bard's skills and spells, and nothing for text that only sounds like a choice", () => {
		expect(slots("bard", "lore", 2, 3).filter((s) => s.title)).toEqual([expect.objectContaining({ kind: "skills", count: 3, featureId: "lore_skills", key: "bard:skills:3:lore_skills" })]);
		expect(slots("bard", "lore", 5, 6).filter((s) => s.title)).toEqual([
			expect.objectContaining({ kind: "bonusSpells", count: 2, featureId: "lore_magic", spellListNames: ["Cleric", "Druid", "Wizard"] }),
		]);
	});

	it("adds a Champion's second Fighting Style at 7", () => {
		expect(slots("fig", "champion", 6, 7)).toEqual([expect.objectContaining({ kind: "fightingStyle", level: 7, featureId: "champion_style" })]);
		expect(kinds("fig", null, 6, 7)).toEqual([]);
	});

	it("gives an added Bard any skill, a Rogue one of theirs, and other classes none", () => {
		const all = ["Acrobatics", "Arcana", "Insight", "Stealth"];
		const traits = coreTraits(CHOICE_CONTENT.features["rogue_core-traits"].description);
		expect(multiclassSkillSlot({ id: "rogue", name: "Rogue" }, traits, all)).toMatchObject({ kind: "skills", count: 1, skillOptions: ["Acrobatics", "Insight", "Stealth"], featureId: null });
		expect(multiclassSkillSlot({ id: "bard", name: "Bard" }, {}, all)?.skillOptions).toEqual(all);
		// A list that can't be read offers every skill instead of none.
		expect(multiclassSkillSlot({ id: "ranger", name: "Ranger" }, {}, all)?.skillOptions).toEqual(all);
		expect(multiclassSkillSlot({ id: "fig", name: "Fighter" }, traits, all)).toBeNull();
	});
});
