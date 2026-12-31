/** Spell rows with the SRD's own text, for the tests of active spells (#98). */

import type { ContentSpell } from "../../types/content";

/**
 * Builds a spell row.
 *
 * @param name - The name; the id is made from it ("srd-2024_mage-armor").
 * @param description - The rules text.
 * @param fields - Fields that differ from a level 1 action with a range of Touch that lasts 1 hour.
 * @returns The row.
 */
export function spellRow(name: string, description: string, fields: Partial<ContentSpell> = {}): ContentSpell {
	return {
		id: `srd-2024_${name.toLowerCase().replace(/ /g, "-")}`,
		sourceId: "srd2024",
		name,
		level: 1,
		school: "abjuration",
		castingTime: "action",
		range: "Touch",
		duration: "1 hour",
		concentration: false,
		ritual: false,
		components: "{}",
		classes: "[]",
		description,
		extraData: null,
		...fields,
	} as ContentSpell;
}

/** The spells, by name in camel case. */
export const SPELLS = {
	aid: spellRow("Aid", "Choose up to three creatures within range. Each target's Hit Point maximum and current Hit Points increase by 5 for the duration.", {
		level: 2,
		range: "30 feet",
		duration: "8 hours",
		extraData: JSON.stringify({ higherLevel: "Each target's Hit Points increase by 5 for each spell slot level above 2." }),
	}),
	bane: spellRow("Bane", "Up to three creatures of your choice that you can see within range must each make a Charisma saving throw. Whenever a target that fails this save makes an attack roll or a saving throw before the spell ends, the target must subtract 1d4 from the attack roll or save.", { range: "30 feet", duration: "1 minute", concentration: true }),
	barkskin: spellRow("Barkskin", "You touch a willing creature. Until the spell ends, the target's skin assumes a bark-like appearance, and the target has an Armor Class of 17 if its AC is lower than that.", { level: 2 }),
	bless: spellRow("Bless", "You bless up to three creatures within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target adds 1d4 to the attack roll or save.", { range: "30 feet", duration: "1 minute", concentration: true }),
	divineFavor: spellRow("Divine Favor", "Until the spell ends, your attacks with weapons deal an extra 1d4 Radiant damage on a hit.", { range: "Self", duration: "1 minute" }),
	fly: spellRow("Fly", "You touch a willing creature. For the duration, the target gains a Fly Speed of 60 feet and can hover. When the spell ends, the target falls if it is still aloft unless it can stop the fall.", { level: 3, duration: "10 minutes", concentration: true }),
	guidance: spellRow("Guidance", "You touch a willing creature and choose a skill. Until the spell ends, the creature adds 1d4 to any ability check using the chosen skill.", { level: 0, duration: "1 minute", concentration: true }),
	haste: spellRow("Haste", "Choose a willing creature that you can see within range. Until the spell ends, the target's Speed is doubled, it gains a +2 bonus to Armor Class, it has Advantage on Dexterity saving throws, and it gains an additional action on each of its turns.", { level: 3, range: "30 feet", duration: "1 minute", concentration: true }),
	mageArmor: spellRow("Mage Armor", "You touch a willing creature who isn't wearing armor. Until the spell ends, the target's base AC becomes 13 plus its Dexterity modifier. The spell ends early if the target dons armor.", { duration: "8 hours" }),
	magicWeapon: spellRow("Magic Weapon", "You touch a nonmagical weapon. Until the spell ends, that weapon becomes a magic weapon with a +1 bonus to attack rolls and damage rolls. The spell ends early if you cast it again.", {
		level: 2,
		extraData: JSON.stringify({ higherLevel: "The bonus increases to +2 with a level 3–5 spell slot. The bonus increases to +3 with a level 6+ spell slot." }),
	}),
	passWithoutTrace: spellRow("Pass without Trace", "You radiate a concealing aura in a 30-foot Emanation for the duration. While in the aura, you and each creature you choose have a +10 bonus to Dexterity (Stealth) checks and leave no tracks.", { level: 2, range: "Self", concentration: true }),
	protectionFromEnergy: spellRow("Protection from Energy", "For the duration, the willing creature you touch has Resistance to one damage type of your choice: Acid, Cold, Fire, Lightning, or Thunder.", { level: 3, concentration: true }),
	shield: spellRow("Shield", "An imperceptible barrier of magical force protects you. Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack, and you take no damage from Magic Missile.", { range: "Self", duration: "1 round", castingTime: "reaction" }),
	shieldOfFaith: spellRow("Shield of Faith", "A shimmering field surrounds a creature of your choice within range, granting it a +2 bonus to AC for the duration.", { range: "60 feet", duration: "10 minutes", concentration: true }),
	slow: spellRow("Slow", "Each target must succeed on a Wisdom saving throw or be affected by this spell for the duration. An affected target's Speed is halved, it takes a −2 penalty to AC and Dexterity saving throws, and it can't take Reactions.", { level: 3, range: "120 feet", duration: "1 minute", concentration: true }),
	wardingBond: spellRow("Warding Bond", "You touch another creature that is willing and create a mystic connection between you and the target until the spell ends. While the target is within 60 feet of you, it gains a +1 bonus to AC and saving throws, and it has Resistance to all damage. Also, each time it takes damage, you take the same amount of damage.", { level: 2 }),
} satisfies Record<string, ContentSpell>;
