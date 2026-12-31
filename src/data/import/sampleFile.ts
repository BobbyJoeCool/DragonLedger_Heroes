/**
 * Small export files for development builds, so the end-to-end flows can
 * import a character without driving the system file picker. The Dragon Ledger
 * one's ids are SRD 2024 ones, except the Lucky Coin, which no compendium has.
 */

import { buildExportFile, type CharacterBundle } from "../characterExport";
import { EMPTY_COMBAT } from "../../engine/vitals";
import { EMPTY_PURSE } from "../../engine/money";
import type { KnownSpellEntry } from "../../types/character";
import type { ImportSource } from "./types";

/** The sample file's name. */
export const SAMPLE_FILE_NAME = "Maestro Import.dragonledger.json";

/**
 * The sample character: Maestro Import, a level 2 Fighter carrying a longsword and a Lucky Coin.
 *
 * @returns The character with its state.
 */
function sampleBundle(): CharacterBundle {
	const fighter = "srd-2024_fighter";
	return {
		character: {
			id: "sample",
			name: "Maestro Import",
			raceId: "srd-2024_dwarf",
			subraceId: null,
			backgroundId: "srd-2024_soldier",
			baseAbilityScores: { STR: 16, DEX: 12, CON: 14, INT: 10, WIS: 13, CHA: 8 },
			portraitUri: null,
			isDraft: false,
			details: {},
			sortOrder: 0,
			classes: [{ id: "sample-class", characterId: "sample", classId: fighter, subclassId: null, level: 2, order: 0 }],
			createdAt: 0,
			updatedAt: 0,
		},
		state: {
			currentHp: 20,
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: [
				{ id: "sample-sword", itemContentId: "srd-2024_longsword", quantity: 1, equipped: true, attuned: false },
				{ id: "sample-coin", itemContentId: "homebrew_lucky-coin", quantity: 1, equipped: false, attuned: false },
			],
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
			money: { ...EMPTY_PURSE, gp: 15 },
			combat: EMPTY_COMBAT,
		},
		features: [],
		hpRolls: [
			{ id: "h1", characterId: "sample", classId: fighter, characterLevel: 1, method: "max", rollValue: 10, conModifierSnapshot: 2 },
			{ id: "h2", characterId: "sample", classId: fighter, characterLevel: 2, method: "average", rollValue: 6, conModifierSnapshot: 2 },
		],
		companions: [],
		transforms: [],
		notes: [],
		settings: {},
	};
}

/**
 * Builds the sample file's text.
 *
 * @returns The JSON text, with Maestro Import in it.
 */
export function sampleFileText(): string {
	return JSON.stringify(buildExportFile([sampleBundle()], 0));
}

/**
 * Builds a second sample: Maestro Lore, a level 6 College of Lore Bard who picked Bless and Shield for
 * Magical Discoveries. Making one in the Character Builder would take a flow several minutes.
 *
 * @returns The JSON text.
 */
export function loreBardSampleText(): string {
	const base = sampleBundle();
	const bard = "srd-2024_bard";
	/**
	 * A spell picked for Magical Discoveries.
	 *
	 * @param contentId - The spell.
	 * @returns Its entry.
	 */
	const picked = (contentId: string): KnownSpellEntry => ({
		contentId,
		isPrepared: false,
		alwaysPrepared: true,
		source: "class",
		sourceClassId: bard,
		usesSlot: true,
		pickedFor: { featureId: "srd-2024_college-of-lore_magical-discoveries", name: "Magical Discoveries" },
	});
	const bundle: CharacterBundle = {
		...base,
		character: { ...base.character, name: "Maestro Lore", classes: [{ ...base.character.classes[0], classId: bard, subclassId: "srd-2024_college-of-lore", level: 6 }] },
		state: {
			...base.state,
			inventory: [],
			spellSlots: { "1": { current: 4, max: 4 }, "2": { current: 3, max: 3 }, "3": { current: 3, max: 3 } },
			knownSpells: [picked("srd-2024_bless"), picked("srd-2024_shield")],
		},
		hpRolls: [1, 2, 3, 4, 5, 6].map((level) => ({ id: `h${level}`, characterId: "sample", classId: bard, characterLevel: level, method: level === 1 ? "max" : "average", rollValue: level === 1 ? 8 : 5, conModifierSnapshot: 2 })),
	};
	return JSON.stringify(buildExportFile([bundle], 0));
}

/** A 1 by 1 pixel red PNG, in base64. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

/**
 * Builds a Fight Club 5e export: Maestro Brawler, a level 3 2014 Monk with a
 * subclass, a feat and an item that aren't in the SRD.
 *
 * @returns The XML text.
 */
export function fightClubSampleText(): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<pc version="5">
<character><version>38</version><uid>1</uid><name>Maestro Brawler</name><imageData><uid>2</uid></imageData>
<race><name>Hill Dwarf</name><age>52</age><feat><name>Description</name><text>Bold and hardy.</text></feat><feat><name>Darkvision</name><text>See in the dark.</text></feat><feat><name>Dwarven Combat Training</name><text>You know the battleaxe.</text></feat><mod><category>1</category><type>2</type><value>2</value></mod><mod><category>1</category><type>4</type><value>1</value></mod></race>
<class><name>Monk (One D&amp;D)</name><level>3</level><hd>2</hd><hdCurrent>2</hdCurrent><proficiency>0</proficiency><proficiency>1</proficiency><proficiency>100</proficiency><slots>0,0,0,0,0,0,0,0,0,0,</slots><slotsCurrent>0,0,0,0,0,0,0,0,0,0,</slotsCurrent>
<feat><name>Martial Arts</name><text>You fight well unarmed.</text></feat><feat><name>Ki</name><text>You have 3 ki points.</text></feat><feat><name>Monastic Tradition: Way of the Drunken Master</name><text>You sway.</text></feat><feat><name>Drunken Technique (Way of the Drunken Master)</name><text>You twist and turn.</text></feat>
<tracker><label>Ki</label><value>2</value><formula>3</formula><resetType>1</resetType></tracker></class>
<background><name>Hermit</name><proficiency>109</proficiency><proficiency>114</proficiency><feat><name>Feature: Discovery</name><text>You know a secret.</text></feat></background>
<feat><name>Tough</name><text>Your hit point maximum increases.</text><mod><type>9</type><value>6</value></mod></feat>
<item><name>Quarterstaff</name><slot>3</slot><damage1H>1d6</damage1H><weight>4.0</weight></item><item><name>Gold (gp)</name><type>15</type><quantity>25</quantity></item><item><name>Engraved Bone Dice</name><text>Made from an ogre &#8226; lucky.</text><weight>0.5</weight></item>
<abilities>12,15,13,10,14,8,</abilities><hpMax>24</hpMax><hpCurrent>28</hpCurrent></character>
<imageData><uid>2</uid><encoded>${PIXEL}</encoded></imageData>
</pc>`;
}

/**
 * Builds a Character Craft export: Maestro Tinker, a level 2 Bard with a
 * species feature and an item that aren't in the SRD, and a spent slot,
 * hit die and use, and two conditions. A class feature and a feat both give free casts of
 * Detect Magic, and the species and the feat cast with different abilities.
 * It has no picture, so the flows don't need the internet.
 *
 * @returns The JSON text.
 */
export function characterCraftSampleText(): string {
	const inspiration = { id: "Level 1: Bardic Inspiration_Bard", name: "Level 1: Bardic Inspiration", type: "Bard Class Feature", description: "You can inspire others.", customFields: { "Bardic Inspiration": { "1": "cha", recovery: { longRest: "all" } } } };
	/**
	 * A spell on a feature, with the counter that pays for casting it.
	 *
	 * @param title - The spell.
	 * @param level - Its level.
	 * @param ability - The ability it's cast with.
	 * @returns The spell as the file has it.
	 */
	const attached = (title: string, level: number, ability: string) => ({ title, level, school: "Divination", prepared: true, spellcastingAttribute: ability, chargeCost: level ? { resourceName: `${title} Uses`, cost: 1 } : {} });
	/**
	 * A counter that comes back on a long rest.
	 *
	 * @param max - Its uses.
	 * @returns The counter as the file has it.
	 */
	const daily = (max: number) => ({ "1": max, recovery: { longRest: "all" } });
	const song = { id: "Level 2: Song of Seeking_Bard", name: "Level 2: Song of Seeking", type: "Bard Class Feature", description: "Your music finds magic.", customFields: { "Detect Magic Uses": daily(2) }, attachedSpells: [attached("Detect Magic", 1, "Charisma")] };
	const feyTouched = { id: "fey", name: "Fey Touched", description: "The Feywild left its mark on you.", customFields: { "Detect Magic Uses": daily(1), "Misty Step Uses": daily(1) }, attachedSpells: [attached("Detect Magic", 1, "Charisma"), attached("Misty Step", 2, "Charisma")] };
	return JSON.stringify({
		id: "maestro",
		name: "Maestro Tinker",
		species: {
			name: "Gnome, Rock [2024]",
			spellAbility: "Intelligence",
			traits: [{ name: "Creature Type", description: "Humanoid" }, { name: "Darkvision", description: "You see in the dark." }],
			features: [{ id: "tinkering", name: "Gnome: Clockwork Tinkering", description: "You build a tiny clockwork frog.", attachedSpells: [attached("Mending", 0, "Intelligence")] }],
		},
		class: [{ name: "Bard [2024]", hitPointDie: "1d8", level: 2, spellAbility: "Charisma", hpGainedPerLevel: { "1": 10, "2": 7 }, classFeatures: { "1": [inspiration], "2": [song] }, subClasses: {} }],
		attributes: { Strength: 8, Dexterity: 14, Constitution: 14, Intelligence: 12, Wisdom: 10, Charisma: 16 },
		background: { name: "Criminal", features: [] },
		maxHP: 17,
		currentHP: 12,
		temporaryHP: 4,
		hitDice: "2d8",
		hitDiceSpent: "1d8",
		conditions: [{ name: "Poisoned" }, { name: "Exhaustion 1" }, { name: "Exhaustion 2" }],
		inspirationCount: 1,
		equipment: [
			{ title: "Dagger", type: "Melee Weapon", quantity: 2, weight: 1, price: { GP: 2 }, equipped: true },
			{ title: "Clockwork Frog", type: "Others", quantity: 1, weight: 0.5, price: { SP: 5 }, description: "It ribbits." },
		],
		featuresAndTraits: [{ ...inspiration, spentCustomFields: { "Bardic Inspiration": { "1": 1 } } }, song],
		feats: [feyTouched],
		spells: [
			{ title: "Vicious Mockery [2024]", level: 0, school: "Enchantment", prepared: true, preparingClass: "Bard [2024]" },
			{ title: "Healing Word", level: 1, school: "Abjuration", prepared: true, preparingClass: "Bard [2024]" },
		],
		skillProficiencies: { Performance: true, Stealth: true, "Sleight of Hand": true, Dexterity: true, Charisma: true },
		spellSlotsUsed: [1, 0, 0, 0, 0, 0, 0, 0, 0],
		pactMagicSlotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
		silverPieces: 7,
		goldPieces: 33,
		alignment: "Chaotic Good",
		bio: "Raised by clocks.",
	});
}

/** The sample file of each app that has one. */
export const SAMPLES: Record<ImportSource, { fileName: string; text: () => string }> = {
	dragonLedger: { fileName: SAMPLE_FILE_NAME, text: sampleFileText },
	fightClub: { fileName: "Maestro Brawler.xml", text: fightClubSampleText },
	characterCraft: { fileName: "Maestro Tinker.json", text: characterCraftSampleText },
};
