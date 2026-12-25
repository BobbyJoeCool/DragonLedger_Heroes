/**
 * Content for the choices a spellbook, a subclass and an added class bring,
 * with the SRD's own wording: Wizard (Evoker), Bard (College of Lore), Fighter
 * (Champion) and Rogue, a few spells and feats.
 */

import type { BuilderContent } from "../../data/builder";
import type { ContentClass, ContentFeature, ContentSpell, ContentSubclass } from "../../types/content";

/**
 * A content feature row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param description - Its rules text, or null.
 * @param extra - Other fields.
 * @returns The row.
 */
function feature(id: string, name: string, description: string | null = null, extra: Partial<ContentFeature> = {}): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description, extraData: null, ...extra };
}

/**
 * A class table column with a value per level.
 *
 * @param id - Its id.
 * @param values - The value at each level from 1.
 * @returns The row.
 */
function table(id: string, values: number[]): ContentFeature {
	return feature(id, id, null, { extraData: JSON.stringify({ classTableData: values.map((v, i) => ({ level: i + 1, column_value: String(v) })) }) });
}

/**
 * A progression column.
 *
 * @param entries - Level and feature id pairs.
 * @returns The JSON.
 */
function progression(...entries: [number, string][]): string {
	return JSON.stringify(entries.map(([level, featureId]) => ({ level, featureId })));
}

/**
 * A spell row.
 *
 * @param id - Its id (and name).
 * @param level - Its level.
 * @param school - Its school.
 * @param classes - Ids of the classes that have it.
 * @returns The row.
 */
function spell(id: string, level: number, school: string, ...classes: string[]): ContentSpell {
	return { id, sourceId: "srd2024", name: id, level, school, classes: JSON.stringify(classes) } as ContentSpell;
}

/**
 * A class row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param casterType - FULL or NONE.
 * @param levels - Its progression JSON.
 * @returns The row.
 */
function classRow(id: string, name: string, casterType: "FULL" | "NONE", levels: string): ContentClass {
	return { id, sourceId: "srd2024", name, hitDie: 8, casterType, progression: levels, description: null } as ContentClass;
}

/** The content. */
export const CHOICE_CONTENT: BuilderContent = {
	classes: [
		classRow("wiz", "Wizard", "FULL", progression([1, "wiz_spellcasting"], [3, "wiz_subclass"], [4, "wiz_asi"])),
		classRow("bard", "Bard", "FULL", progression([1, "bard_spellcasting"])),
		classRow("fig", "Fighter", "NONE", progression([1, "fig_style"], [4, "fig_asi"])),
		classRow("rogue", "Rogue", "NONE", "[]"),
		classRow("cleric", "Cleric", "FULL", "[]"),
	],
	subclasses: [
		{ id: "evoker", classId: "wiz", sourceId: "srd2024", name: "Evoker", progression: progression([3, "savant"]) } as ContentSubclass,
		{ id: "lore", classId: "bard", sourceId: "srd2024", name: "College of Lore", progression: progression([3, "lore_skills"], [3, "lore_words"], [6, "lore_magic"]) } as ContentSubclass,
		{ id: "champion", classId: "fig", sourceId: "srd2024", name: "Champion", progression: progression([7, "champion_style"]) } as ContentSubclass,
	],
	races: [],
	backgrounds: [],
	feats: [
		feature("grappler", "Grappler", "Grab.", { featureType: "FEAT", prerequisite: "Level 4+, Strength or Dexterity 13+" }),
		feature("alert", "Alert", "Be quick.", { featureType: "FEAT_ORIGIN" }),
		feature("defense", "Defense", "+1 AC.", { featureType: "FEAT_FIGHTING_STYLE", prerequisite: "Fighting Style Feature" }),
		feature("archery", "Archery", "+2 to hit.", { featureType: "FEAT_FIGHTING_STYLE", prerequisite: "Fighting Style Feature" }),
	],
	features: {
		wiz_spellcasting: feature(
			"wiz_spellcasting",
			"Spellcasting",
			"**Spellbook.** The book contains the level 1+ spells you know. It starts with six level 1 Wizard spells of your choice.\n\nWhenever you gain a Wizard level after 1, add two Wizard spells of your choice to your spellbook. Each of these spells must be of a level for which you have spell slots.",
		),
		wiz_subclass: feature("wiz_subclass", "Wizard Subclass"),
		wiz_asi: feature("wiz_asi", "Ability Score Improvement"),
		"wiz_prepared-spells": table("wiz_prepared-spells", [4, 5, 6, 7, 9]),
		savant: feature(
			"savant",
			"Evocation Savant",
			"Choose two Wizard spells from the Evocation school, each of which must be no higher than level 2, and add them to your spellbook for free.\n\nIn addition, whenever you gain access to a new level of spell slots in this class, you can add one Wizard spell from the Evocation school to your spellbook for free. The chosen spell must be of a level for which you have spell slots.",
		),
		bard_spellcasting: feature("bard_spellcasting", "Spellcasting", "You know two Bard cantrips of your choice."),
		"bard_prepared-spells": table("bard_prepared-spells", [4, 5, 6, 7, 9, 10]),
		lore_skills: feature("lore_skills", "Bonus Proficiencies", "You gain proficiency with three skills of your choice."),
		lore_words: feature("lore_words", "Cutting Words", "You learn to use your wit to distract. You can choose one creature."),
		lore_magic: feature(
			"lore_magic",
			"Magical Discoveries",
			"You learn two spells of your choice. These spells can come from the Cleric, Druid, or Wizard spell list or any combination thereof (see a class's section for its spell list). A spell you choose must be a cantrip or a spell for which you have spell slots, as shown in the Bard Features table.\n\nYou always have the chosen spells prepared.",
		),
		fig_style: feature("fig_style", "Fighting Style", "You gain a Fighting Style feat of your choice."),
		fig_asi: feature("fig_asi", "Ability Score Improvement"),
		champion_style: feature("champion_style", "Additional Fighting Style", "You gain another Fighting Style feat of your choice."),
		"rogue_core-traits": feature("rogue_core-traits", "Core Rogue Traits", "|Primary Ability|Dexterity|\n|Skill Proficiencies|Choose 4: Acrobatics, Insight, or Stealth|"),
	},
	spells: [
		spell("Light", 0, "evocation", "wiz", "cleric"),
		spell("Alarm", 1, "abjuration", "wiz"),
		spell("Burning Hands", 1, "evocation", "wiz"),
		spell("Detect Magic", 1, "divination", "wiz", "bard"),
		spell("Mage Armor", 1, "abjuration", "wiz"),
		spell("Magic Missile", 1, "evocation", "wiz"),
		spell("Shield", 1, "abjuration", "wiz"),
		spell("Sleep", 1, "enchantment", "wiz", "bard"),
		spell("Bless", 1, "enchantment", "cleric"),
		spell("Shatter", 2, "evocation", "wiz", "bard"),
		spell("Fireball", 3, "evocation", "wiz"),
		spell("Banishment", 4, "abjuration", "cleric", "wiz"),
	],
	items: [],
	totals: { classes: 5, races: 0, backgrounds: 0 },
};
