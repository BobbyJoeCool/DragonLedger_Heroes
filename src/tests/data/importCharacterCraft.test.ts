/** Unit tests for the Character Craft reader. The files are made up here, in the shape of the app's own exports. */

import { readCharacterCraft } from "../../data/import/characterCraft";
import { applyFixes, findUnmatched, matchNames } from "../../data/import/match";
import { characterCraftSampleText } from "../../data/import/sampleFile";
import { ImportError } from "../../data/import/types";
import { maxHp } from "../../engine/hp";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { UNCONSCIOUS_ID, ZERO_HP_SOURCE } from "../../engine/vitals";
import { CATALOG } from "../helpers/importFixtures";

/** A JSON object. */
type Json = Record<string, unknown>;

const SCORES = { Strength: 10, Dexterity: 10, Constitution: 14, Intelligence: 10, Wisdom: 10, Charisma: 16 };

/**
 * A class as the file has it.
 *
 * @param name - Its name.
 * @param level - Its level; 1 is left out, as the app does.
 * @param fields - Fields to add or change.
 * @returns The class.
 */
function cls(name: string, level = 1, fields: Json = {}): Json {
	return { id: name.toLowerCase(), name, hitPointDie: "1d8", ...(level > 1 ? { level } : {}), classFeatures: {}, subClasses: {}, ...fields };
}

/**
 * A character file.
 *
 * @param fields - Fields to add or change.
 * @returns The JSON text.
 */
function file(fields: Json = {}): string {
	return JSON.stringify({ name: "Tess", class: [cls("Fighter")], attributes: SCORES, maxHP: 10, currentHP: 10, ...fields });
}

/**
 * Reads a file with one character.
 *
 * @param fields - Fields to add or change.
 * @returns The character.
 */
function read(fields: Json = {}) {
	return readCharacterCraft(file(fields)).characters[0].bundle;
}

/**
 * A character after matching, with every answer given.
 *
 * @param b - The character as read.
 * @param spells - The names of the spells the compendium has; the others are left out.
 * @returns The character as it would be saved.
 */
function settled(b: ReturnType<typeof read>, spells: string[]) {
	const catalog = { ...CATALOG, spell: spells.map((name) => ({ id: `srd_${name}`, name })) };
	const named = matchNames(b, catalog);
	return applyFixes(named, Object.fromEntries(findUnmatched([named], catalog).map((u) => [u.key, null])), catalog);
}

/**
 * The maximum hit points the sheet will show.
 *
 * @param b - The character.
 * @returns The maximum.
 */
function shownMax(b: ReturnType<typeof read>): number {
	const effects = resolveMechanicalEffects(b.features.flatMap((f) => f.mechanicalEffectsOverride ?? []), b.hpRolls.length);
	return b.state.maxHpOverride ?? maxHp(b.hpRolls, Math.floor((b.character.baseAbilityScores.CON - 10) / 2), effects);
}

describe("the sample character", () => {
	const { bundle, original, portraitLink } = readCharacterCraft(characterCraftSampleText()).characters[0];

	it("has its names, scores, details and gold", () => {
		expect(bundle.character).toMatchObject({
			name: "Maestro Tinker",
			raceId: "name:Gnome, Rock",
			backgroundId: "name:Criminal",
			classes: [{ classId: "name:Bard", level: 2, subclassId: null }],
			baseAbilityScores: { STR: 8, DEX: 14, CON: 14, INT: 12, WIS: 10, CHA: 16 },
			details: { alignment: "Chaotic Good", backstory: "Raised by clocks." },
		});
		expect(bundle.state.money).toMatchObject({ gp: 33, sp: 7 });
		expect(original).toBe(characterCraftSampleText());
		expect(portraitLink).toBeUndefined();
	});

	it("keeps the file's hit points per level, spent slot and spent use", () => {
		expect(bundle.hpRolls.map((r) => r.rollValue)).toEqual([8, 5]);
		expect(shownMax(bundle)).toBe(17);
		expect(bundle.state).toMatchObject({ currentHp: 12, tempHp: 4, hitDiceUsed: { "name:Bard": 1 }, inspiration: true, exhaustionLevel: 2, conditions: [{ conditionContentId: "name:Poisoned" }] });
		expect(bundle.state.spellSlots).toEqual({ "1": { max: 3, current: 2 } });
		expect(Object.values(bundle.settings.featureOverrides!)).toEqual(expect.arrayContaining([{ uses: { name: "Bardic Inspiration", max: 3, resetOn: "longRest" } }]));
		expect(Object.values(bundle.state.classResources)).toContainEqual({ max: 3, current: 2 });
	});

	it("lists features without the class level, species prefix or plain facts", () => {
		expect(bundle.features.map((f) => [f.name, (f.chosenOptions as Json).customSource])).toEqual([
			["Fey Touched", "Feat"],
			// The feat's second counter has a row until the spell it pays for is matched.
			["Misty Step", "Fey Touched"],
			["Bardic Inspiration", "Bard"],
			["Song of Seeking", "Bard"],
			["Clockwork Tinkering", "Gnome, Rock"],
			["Darkvision", "Gnome, Rock"],
		]);
	});

	it("keeps the class's, species' and feat's spells apart, each with its free casts and ability", () => {
		expect(bundle.state.knownSpells.filter((k) => k.source === "racial" || k.freeCasts).map((k) => [k.contentId, k.sourceName, k.castingAbility, k.freeCasts])).toEqual([
			["name:Detect Magic", "Fey Touched", "CHA", [{ name: "Fey Touched", used: 0, max: 1 }]],
			["name:Misty Step", "Fey Touched", "CHA", [{ name: "Fey Touched", used: 0, max: 1 }]],
			["name:Detect Magic", undefined, undefined, [{ name: "Song of Seeking", used: 0, max: 2 }]],
			["name:Mending", undefined, "INT", undefined],
		]);
	});
});

describe("hit points", () => {
	it("adds a bonus for every level on top of the file's maximum, which leaves it out", () => {
		const b = read({ maxHP: 9, currentHP: 10, species: { name: "Dwarf", features: [{ name: "Dwarf Traits", bonusHitPoints: "level", resistances: ["Poison"] }] } });
		expect(shownMax(b)).toBe(10);
		expect(b.features[0].mechanicalEffectsOverride).toEqual([
			{ type: "FlatBonus", id: "hp", target: "maxHp", amount: 1, perLevel: true },
			{ type: "DamageResistance", id: "resistance", damageTypes: ["poison"], level: "resistance" },
		]);
	});

	it("shares the maximum out when the levels in the file don't add up to it", () => {
		const b = read({ class: [cls("Sorcerer", 2, { hitPointDie: "1d6", hpGainedPerLevel: { "1": 8, "2": 4 } })], maxHP: 13 });
		expect(b.hpRolls).toHaveLength(2);
		expect(shownMax(b)).toBe(13);
	});

	it("fixes the maximum when it's lower than the levels can give, feature bonuses included", () => {
		const b = read({ class: [cls("Fighter", 5)], maxHP: 4, feats: [{ name: "Tough", bonusHitPoints: "level" }] });
		expect(b.state.maxHpOverride).toBe(9);
	});

	it("takes the hit dice spent from the file, also for two classes with the same die", () => {
		const two = [cls("Bard", 3), cls("Cleric", 2)];
		expect(read({ class: two, maxHP: 40, hitDice: "5d8", hitDiceSpent: "4d8" }).state.hitDiceUsed).toEqual({ "name:Bard": 3, "name:Cleric": 1 });
		expect(read({ class: [cls("Bard", 3), cls("Fighter", 2, { hitPointDie: "1d10" })], maxHP: 40, hitDiceSpent: "1d10, 2d8" }).state.hitDiceUsed).toEqual({ "name:Bard": 2, "name:Fighter": 1 });
		expect(read({ class: two, maxHP: 40, hitDice: "5d8", hitDiceSpent: "9d8" }).state.hitDiceUsed).toEqual({ "name:Bard": 3, "name:Cleric": 2 });
		expect(read({ class: two, maxHP: 40, hitDice: "5d8" }).state.hitDiceUsed).toEqual({});
	});

	it("keeps temporary hit points", () => {
		expect(read({ temporaryHP: 10 }).state.tempHp).toBe(10);
		expect(read({ temporaryHP: -3 }).state.tempHp).toBe(0);
		expect(read().state.tempHp).toBe(0);
	});
});

describe("conditions", () => {
	it("keeps each once", () => {
		const { conditions, exhaustionLevel } = read({ conditions: [{ name: "Poisoned" }, { name: "Prone [2024]" }, { name: "poisoned" }, { name: "" }, 5] }).state;
		expect(conditions).toEqual([{ conditionContentId: "name:Poisoned" }, { conditionContentId: "name:Prone" }]);
		expect(exhaustionLevel).toBe(0);
	});

	it.each([
		[["Exhaustion 1", "Exhaustion 3"], 3],
		[["Exhaustion 3", "Exhaustion 1"], 3],
		[["Exhaustion"], 1],
		[["Exhaustion 9"], 6],
	])("reads %j as Exhaustion level %d, not as conditions", (names, level) => {
		expect(read({ conditions: names.map((name) => ({ name })) }).state).toMatchObject({ exhaustionLevel: level, conditions: [] });
	});

	it("has the sheet's own Unconscious once at 0 hit points, and the file's above 0", () => {
		const own = [{ conditionContentId: UNCONSCIOUS_ID, source: ZERO_HP_SOURCE }];
		expect(read({ currentHP: 0, conditions: [{ name: "Unconscious" }] }).state.conditions).toEqual(own);
		expect(read({ currentHP: 0 }).state.conditions).toEqual(own);
		expect(read({ currentHP: 5, conditions: [{ name: "Unconscious" }] }).state.conditions).toEqual([{ conditionContentId: "name:Unconscious" }]);
	});
});

it("keeps death saves at 0 hit points, 3 of each at most", () => {
	expect(read({ currentHP: 0, deathFailSaves: 2, deathSuccessSaves: 1 }).state).toMatchObject({ deathSaveFailures: 2, deathSaveSuccesses: 1 });
	expect(read({ currentHP: 0, deathFailSaves: 7 }).state.deathSaveFailures).toBe(3);
	expect(read({ currentHP: 4, deathFailSaves: 2, deathSuccessSaves: 1 }).state).toMatchObject({ deathSaveFailures: 0, deathSaveSuccesses: 0 });
});

it("keeps attunement and the charges left on an item", () => {
	const { inventory } = read({
		equipment: [
			{ title: "Wand of Fireballs", equipped: true, attuned: true, charges: 7, consumedCharges: 4 },
			{ title: "Wand of Web", charges: 7, consumedCharges: 9 },
			{ title: "Spear", charges: 0 },
		],
	}).state;
	expect(inventory.map((e) => [e.attuned, e.charges])).toEqual([
		[true, { max: 7, current: 3 }],
		[false, { max: 7, current: 0 }],
		[false, undefined],
	]);
});

it("names a counter without the rules version", () => {
	const b = read({ featuresAndTraits: [{ name: "Second Wind 2024", customFields: { "Second Wind 2024": { "1": 2, recovery: { longRest: "all" } } } }] });
	expect(Object.values(b.settings.featureOverrides!)).toEqual([{ uses: { name: "Second Wind", max: 2, resetOn: "longRest" } }]);
});

describe("notes", () => {
	it("keeps the text, tags, pin and dates, and makes Treasure a note", () => {
		const { notes } = read({
			notes: [
				{ title: "Clue", content: '[{"insert":"\\nThe "},{"insert":"mayor","attributes":{"bold":true}},{"insert":{"image":"x"}},{"insert":" lied\\n"}]', tags: ["Town", 4], isImportant: true, createdAt: "2026-12-24T06:06:58.578099", updatedAt: "2026-12-24T06:07:40.502705", image: "/var/x.jpg" },
				{ title: "", content: '[{"insert":"\\n"}]' },
			],
			treasure: '[{"insert":"\\nRuby\\n"}]',
		});
		expect(notes).toEqual([
			{ id: "cc-note-0", characterId: "", title: "Clue", body: "The mayor lied", tags: ["Town"], pinned: true, noteDate: new Date(2026, 11, 24, 6, 6, 58, 578).getTime(), updatedAt: new Date(2026, 11, 24, 6, 7, 40, 502).getTime(), sortOrder: 0, sessionNumber: null },
			{ id: "cc-note-1", characterId: "", title: "Treasure", body: "Ruby", tags: [], pinned: false, noteDate: null, updatedAt: 0, sortOrder: 1, sessionNumber: null },
		]);
	});

	it("takes plain text and bad dates, and adds nothing for an empty Treasure", () => {
		expect(read({ notes: [{ title: "A", content: "plain", createdAt: "soon" }], treasure: '[{"insert":"\\n\\n"}]' }).notes).toMatchObject([{ body: "plain", noteDate: null }]);
		expect(read({ notes: "x" }).notes).toEqual([]);
	});
});

it("keeps every kind of coin, and Inspiration", () => {
	const { money, inspiration } = read({ copperPieces: 1, silverPieces: 2, electrumPieces: 3, goldPieces: 4, platinumPieces: 5, inspirationCount: 2 }).state;
	expect(money).toEqual({ cp: 1, sp: 2, ep: 3, gp: 4, pp: 5 });
	expect(inspiration).toBe(true);
	expect(read({ inspirationCount: 0 }).state.inspiration).toBe(false);
});

describe("classes", () => {
	it("takes the marked subclass, or the one its features name", () => {
		const subClasses = { "3": [{ subClassId: "a", name: "Champion" }, { subClassId: "b", name: "Battle Master [2024]" }] };
		expect(read({ class: [cls("Fighter [2024]", 3, { subClasses, selectedSubclassId: "b" })] }).character.classes[0]).toMatchObject({ classId: "name:Fighter", subclassId: "name:Battle Master" });
		expect(read({ class: [cls("Fighter", 3, { subClasses })] }).character.classes[0].subclassId).toBeNull();
		expect(read({ class: [cls("Fighter", 3, { subClasses })], featuresAndTraits: [{ name: "Fighter Subclass: Champion" }] }).character.classes[0].subclassId).toBe("name:Champion");
	});

	it.each([
		[{ class: [] }, "Tess has no class in this file, so it can't be imported."],
		[{ class: [cls("Bard"), cls("Bard [2024]")] }, "Tess has the same class twice in this file."],
		[{ class: [cls("Bard", 15), cls("Monk", 6)] }, "Tess is above level 20 in this file."],
		[{ attributes: { Strength: 10 } }, "Tess is missing ability scores in this file."],
		[{ name: " " }, "A character in this file has no name."],
	])("refuses %j", (fields, message) => {
		expect(() => read(fields as Json)).toThrow(new ImportError(message));
	});
});

describe("spell slots", () => {
	/**
	 * The slots of a character with some classes.
	 *
	 * @param classes - The classes.
	 * @param fields - Other fields.
	 * @returns The slots.
	 */
	const slots = (classes: Json[], fields: Json = {}) => read({ class: classes, maxHP: 99, ...fields }).state.spellSlots;

	it("shares the slots of several classes and keeps a Warlock's apart, minus the spent ones", () => {
		expect(slots([cls("Paladin", 4), cls("Warlock", 2)], { spellSlotsUsed: [1], pactMagicSlotsUsed: 1 })).toEqual({ "1": { max: 3, current: 2 }, pact: { max: 2, current: 1 } });
		// Newer exports have a list by slot level.
		expect(slots([cls("Warlock", 5)], { pactMagicSlotsUsed: [0, 0, 1, 0, 0, 0, 0, 0, 0] })).toEqual({ pact: { max: 2, current: 1 } });
	});

	it("rounds half casters up in 2024 and down in 2014 when classes share", () => {
		const classes = [cls("Paladin", 5), cls("Sorcerer", 1)];
		expect(slots(classes)["2"]?.max).toBe(3);
		expect(slots(classes, { uses2014RuleSet: true })["2"]?.max).toBe(2);
	});

	it("uses the class's own table for a single caster, such as an Eldritch Knight", () => {
		const table = { id: "ek", name: "Level 3: Spellcasting", type: "Fighter Class Feature", spellSlotsPerLevel: { "7": [4, 2], "8": [4, 2] } };
		expect(slots([cls("Fighter", 7)], { featuresAndTraits: [table] })).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 2, current: 2 } });
	});

	it("gives a 2014 Paladin or Ranger none until level 2", () => {
		expect(slots([cls("Paladin")], { uses2014RuleSet: true })).toEqual({});
		expect(slots([cls("Ranger", 2)], { uses2014RuleSet: true })["1"].max).toBe(2);
		expect(slots([cls("Paladin")])["1"].max).toBe(2);
	});

	it("gives none to a class that doesn't cast, and never fewer than 0 left", () => {
		expect(slots([cls("Rogue", 5, { spellcastingMultiplier: 0.33 })])).toEqual({});
		expect(slots([cls("Bard")], { spellSlotsUsed: [9] })).toEqual({ "1": { max: 2, current: 0 } });
	});
});

describe("spells", () => {
	const mark = { school: "Evocation", prepared: true };

	it("lists each under its class, prepared only when marked", () => {
		const b = read({
			class: [cls("Paladin", 2, { spellAbility: "Charisma" }), cls("Warlock")],
			spells: [
				{ title: "Bless [2024]", level: 1, preparingClass: "Paladin", ...mark },
				{ title: "Heroism", level: 1, preparingClass: "Paladin" },
				{ title: "Eldritch Blast", preparingClass: "Warlock" },
				{ title: "Shield of Faith", level: 1, preparingClass: "Always Prepared (Other)" },
			],
		});
		expect(b.state.knownSpells).toEqual([
			{ contentId: "name:Bless", isPrepared: true, source: "class", sourceClassId: "name:Paladin", usesSlot: true },
			{ contentId: "name:Heroism", isPrepared: false, source: "class", sourceClassId: "name:Paladin", usesSlot: true },
			{ contentId: "name:Eldritch Blast", isPrepared: true, source: "class", sourceClassId: "name:Warlock", usesSlot: false },
			{ contentId: "name:Shield of Faith", isPrepared: true, source: "class", sourceClassId: "name:Paladin", usesSlot: true, alwaysPrepared: true },
		]);
	});

	it("turns a counter that pays for one species spell into its free cast", () => {
		const feature = {
			name: "High Elf Lineage",
			customFields: { "Misty Step Uses": { "1": "1", recovery: { longRest: "all" } } },
			spentCustomFields: { "Misty Step Uses": { "1": 1 } },
			attachedSpells: [
				{ title: "Misty Step", level: 2, spellcastingAttribute: "Charisma", chargeCost: { resourceName: "Misty Step Uses", cost: 1 }, ...mark },
				{ title: "Prestidigitation", level: 0, chargeCost: {}, ...mark },
			],
		};
		const b = read({ species: { name: "Elf, High", features: [feature] } });
		expect(b.state.knownSpells).toEqual([
			{ contentId: "name:Misty Step", isPrepared: true, source: "racial", usesSlot: true, freeCasts: [{ name: "High Elf Lineage", used: 1, max: 1 }], castingAbility: "CHA" },
			{ contentId: "name:Prestidigitation", isPrepared: true, source: "racial", usesSlot: false },
		]);
		// The feature's uses go once the spell has a match: it would be tracked twice otherwise.
		expect(settled(b, ["Misty Step"])).toMatchObject({ state: { classResources: {} }, settings: {} });
		expect(settled(b, ["Misty Step"]).features).toMatchObject([{ name: "High Elf Lineage", chosenOptions: { customSource: "Elf, High" } }]);
		// Without the spell they stay, spent use included.
		const kept = settled(b, []);
		expect(kept.state.knownSpells).toEqual([]);
		expect(Object.values(kept.state.classResources)).toEqual([{ max: 1, current: 0 }]);
		expect(kept.features[0].chosenOptions).toEqual({ customSource: "Elf, High" });
	});

	it("keeps a feature's other counter on it, and drops the free cast's own row once matched", () => {
		const recovery = { longRest: "all" };
		const feat = { name: "Gift", customFields: { "Bane Uses": { "1": 1, recovery }, Luck: { "1": 3, recovery } }, attachedSpells: [{ title: "Bane", level: 1, chargeCost: { resourceName: "Bane Uses", cost: 1 } }] };
		const b = read({ feats: [feat] });
		const uses = (from: typeof b) => Object.values(from.settings.featureOverrides ?? {}).map((o) => o.uses?.name);
		expect(settled(b, ["Bane"]).features.map((f) => f.name)).toEqual(["Gift"]);
		expect(uses(settled(b, ["Bane"]))).toEqual(["Luck"]);
		expect(settled(b, []).features.map((f) => f.name)).toEqual(["Gift", "Bane"]);
		expect(uses(settled(b, []))).toEqual(["Luck", "Bane"]);
	});

	it("files an always prepared spell under what gives it", () => {
		const from = (by: string) => ({ title: `Spell ${by}`, level: 1, preparingClass: `Always Prepared (${by})` });
		const b = read({
			class: [cls("Paladin", 3, { spellAbility: "Charisma", subClasses: { "3": [{ subClassId: "d", name: "Oath of Devotion" }] }, selectedSubclassId: "d" }), cls("Wizard", 1, { spellAbility: "Intelligence" })],
			maxHP: 30,
			species: { name: "Elf, High [2024]", spellAbility: "Wisdom" },
			feats: [{ name: "Fey Touched" }],
			spells: ["Elf, High", "Fey Touched", "Wizard", "Oath of Devotion", "Someone"].map(from),
		});
		expect(b.state.knownSpells.map((k) => k.sourceClassId ?? k.source)).toEqual(["racial", "racial", "name:Wizard", "name:Paladin", "name:Paladin"]);
		expect(b.state.knownSpells.map((k) => !!k.alwaysPrepared)).toEqual([false, false, true, true, true]);
		expect(b.state.knownSpells[0].castingAbility).toBe("WIS");
		// The species' ability isn't the feat's.
		expect(b.state.knownSpells[1]).toMatchObject({ sourceName: "Fey Touched" });
		expect(b.state.knownSpells[1].castingAbility).toBeUndefined();
	});

	it("keeps the free casts two features give of the same spell apart", () => {
		const gives = (name: string, spent: number) => ({
			name,
			customFields: { Uses: { "1": 1, recovery: { longRest: "all" } } },
			spentCustomFields: { Uses: { "1": spent } },
			attachedSpells: [{ title: "Detect Magic", level: 1, chargeCost: { resourceName: "Uses", cost: 1 } }],
		});
		const casts = (over: Json) => read(over).state.knownSpells.map((k) => [k.sourceName, k.freeCasts]);
		const free = (name: string, used: number) => ({ name, used, max: 1 });
		expect(casts({ feats: [gives("Magic Initiate", 1)], species: { name: "Elf", features: [gives("Lineage", 0)] } })).toEqual([["Magic Initiate", [free("Magic Initiate", 1)]], [undefined, [free("Lineage", 0)]]]);
		const ofClass = (name: string, spent: number) => ({ ...gives(name, spent), type: "Ranger Class Feature" });
		expect(casts({ class: [cls("Ranger")], featuresAndTraits: [ofClass("Favored Enemy", 1), ofClass("Hunter's Gift", 0)] })).toEqual([[undefined, [free("Favored Enemy", 1), free("Hunter's Gift", 0)]]]);
	});

	it("doesn't list a feat's spell a second time when the spell list doesn't say where it's from", () => {
		const spell = { title: "Detect Magic", level: 1, spellcastingAttribute: "Wisdom" };
		const b = read({ class: [cls("Fighter")], spells: [{ title: "Detect Magic", level: 1 }, { title: "Bane", level: 1 }], feats: [{ name: "Magic Initiate", attachedSpells: [spell] }] });
		expect(b.state.knownSpells.map((k) => [k.contentId, k.sourceName])).toEqual([["name:Detect Magic", "Magic Initiate"], ["name:Bane", undefined]]);
	});

	it("moves a spell from the list to the feat that gives it, with the ability only the list has", () => {
		const feat = (name: string) => ({ name, attachedSpells: [{ title: "Hunter's Mark", level: 1 }] });
		const spells = [{ title: "Hunter’s Mark", level: 1, spellcastingAttribute: "Wisdom" }];
		const from = (feats: Json[]) => read({ class: [cls("Fighter")], species: { name: "Elf", spellAbility: "Intelligence" }, spells, feats }).state.knownSpells.map((k) => [k.sourceName, k.castingAbility]);
		expect(from([feat("Fey Touched")])).toEqual([["Fey Touched", "WIS"]]);
		expect(from([feat("Fey Touched"), feat("Magic Initiate")])).toEqual([["Fey Touched", undefined], ["Magic Initiate", undefined]]);
		expect(from([])).toEqual([[undefined, "WIS"]]);
	});

	it("puts an unlabelled spell with its one feat on a character that casts too, and keeps labelled copies", () => {
		const feats = [{ name: "Fey Touched", attachedSpells: [{ title: "Bless", level: 1 }] }];
		const row = { title: "Bless", level: 1, spellcastingAttribute: "Wisdom" };
		const from = (spells: Json[]) =>
			read({ class: [cls("Paladin", 2, { spellAbility: "Charisma" })], species: { name: "Elf, High" }, feats, spells }).state.knownSpells.map((k) => [k.sourceClassId ?? k.sourceName ?? k.source, k.castingAbility]);
		expect(from([row])).toEqual([["Fey Touched", "WIS"]]);
		expect(from([row, { ...row, preparingClass: "Always Prepared (Elf, High)" }])).toEqual([["racial", "WIS"], ["Fey Touched", undefined], ["name:Paladin", undefined]]);
		// With the class's ability, or none, it can be the class's own.
		expect(from([{ ...row, spellcastingAttribute: "Charisma" }])).toEqual([["Fey Touched", undefined], ["name:Paladin", undefined]]);
		expect(from([{ title: "Bless", level: 1 }])).toEqual([["Fey Touched", undefined], ["name:Paladin", undefined]]);
		expect(from([{ ...row, preparingClass: "Paladin" }])).toEqual([["name:Paladin", undefined], ["Fey Touched", undefined]]);
	});

	it("takes a species feature's spells from the species when the character's copy only has the spent uses", () => {
		const lineage = { name: "Elf: Lineage", customFields: { Uses: { "1": 1, recovery: { longRest: "all" } } }, attachedSpells: [{ title: "Misty Step", level: 2, chargeCost: { resourceName: "Uses", cost: 1 } }] };
		const b = read({ species: { name: "Elf, High", features: [lineage] }, featuresAndTraits: [{ name: "Elf: Lineage", attachedSpells: [], spentCustomFields: { Uses: { "1": 1 } } }] });
		expect(b.state.knownSpells).toMatchObject([{ source: "racial", freeCasts: [{ name: "Lineage", used: 1, max: 1 }] }]);
	});

	it("knows a species feature that's also in the character's own list, and keeps that copy's spent uses", () => {
		const lineage = (name: string, spent: number) => ({
			name,
			customFields: { Uses: { "1": 1, recovery: { longRest: "all" } } },
			spentCustomFields: { Uses: { "1": spent } },
			attachedSpells: [{ title: "Misty Step", level: 2, chargeCost: { resourceName: "Uses", cost: 1 } }],
		});
		const b = read({ species: { name: "Elf, High", spellAbility: "Wisdom", features: [lineage("Elf: Lineage", 0)] }, featuresAndTraits: [lineage("Elf: Lineage", 1)] });
		expect(b.state.knownSpells).toEqual([{ contentId: "name:Misty Step", isPrepared: true, source: "racial", usesSlot: true, freeCasts: [{ name: "Lineage", used: 1, max: 1 }], castingAbility: "WIS" }]);
		expect(b.features.map((f) => f.name).filter((n) => /lineage/i.test(n))).toHaveLength(1);
	});

	it("keeps a counter on the feature when a cast costs more than 1 of it", () => {
		const feat = { name: "Star Map", customFields: { Stars: { "1": 5, recovery: { longRest: "all" } } }, spentCustomFields: { Stars: { "1": 1 } }, attachedSpells: [{ title: "Bane", level: 1, chargeCost: { resourceName: "Stars", cost: 2 } }] };
		const b = read({ feats: [feat] });
		expect(b.state.knownSpells[0].freeCasts).toBeUndefined();
		expect(Object.values(b.state.classResources)).toEqual([{ max: 5, current: 4 }]);
	});

	it("keeps a counter on the feature when two spells use it", () => {
		const cost = { resourceName: "Casts", cost: 1 };
		const b = read({ feats: [{ name: "Fey Touched", customFields: { Casts: { "1": 1, recovery: { longRest: "all" } } }, attachedSpells: [{ title: "Bane", level: 1, chargeCost: cost }, { title: "Bless", level: 1, chargeCost: cost }] }] });
		expect(b.state.knownSpells.every((s) => !s.freeCasts)).toBe(true);
		expect(Object.values(b.state.classResources)).toEqual([{ max: 1, current: 1 }]);
	});

	it("gives a class feature's spell its free casts", () => {
		const smite = {
			name: "Level 2: Paladin's Smite",
			type: "Paladin Class Feature",
			customFields: { "Divine Smite Uses": { "1": 1, recovery: { longRest: "all" } } },
			spentCustomFields: { "Divine Smite Uses": { "1": 1 } },
			attachedSpells: [{ title: "Divine Smite", level: 1, chargeCost: { resourceName: "Divine Smite Uses", cost: 1 }, ...mark }],
		};
		const b = read({ class: [cls("Paladin", 2)], featuresAndTraits: [smite] });
		expect(b.state.knownSpells).toMatchObject([{ source: "class", alwaysPrepared: true, freeCasts: [{ name: "Paladin's Smite", used: 1, max: 1 }] }]);
		expect(settled(b, ["Divine Smite"]).state.classResources).toEqual({});
	});

	it("marks a class feature's spell always prepared, and leaves Metamagic options out", () => {
		const smite = { id: "s", name: "Level 2: Paladin's Smite", type: "Paladin Class Feature", attachedSpells: [{ title: "Divine Smite [2024]", level: 1, ...mark }, { title: "Metamagic: Heightened Spell", school: "Metamagic" }] };
		expect(read({ class: [cls("Paladin", 2)], featuresAndTraits: [smite] }).state.knownSpells).toEqual([
			{ contentId: "name:Divine Smite", isPrepared: true, source: "class", sourceClassId: "name:Paladin", usesSlot: true, alwaysPrepared: true },
		]);
	});
});

it("lists each chosen Metamagic option as a feature", () => {
	const b = read({ class: [cls("Sorcerer", 2)], featuresAndTraits: [{ name: "Level 2: Metamagic", type: "Sorcerer Class Feature", attachedSpells: [{ title: "Metamagic: Heightened Spell [2024]", school: "Metamagic", description: "Harder to resist." }] }] });
	expect(b.features.map((f) => [f.name, f.description, (f.chosenOptions as Json).customSource])).toEqual([["Metamagic", null, "Sorcerer"], ["Metamagic: Heightened Spell", "Harder to resist.", "Metamagic"]]);
});

it("reads spent uses kept on the character, unless the feature has its own", () => {
	const field = { "1": 3, recovery: { longRest: "all" } };
	const b = read({ feats: [{ name: "A", customFields: { Alpha: field } }, { name: "B", customFields: { Beta: field }, spentCustomFields: { Beta: { "1": 0 } } }], spentCustomFields: { Alpha: { "1": 2 }, Beta: { "1": 2 } } });
	expect(Object.values(b.state.classResources).map((r) => r.current)).toEqual([1, 3]);
});

it("reads half proficiency from the character, with full proficiency going first", () => {
	const b = read({ halfSkillProficiency: { Stealth: true, Arcana: true }, skillProficiencies: { Arcana: true } });
	expect(b.state.skillEntries.map((e) => [e.id, e.proficiency]).sort()).toEqual([["arcana", "full"], ["stealth", "half"]]);
});

it("names starting equipment without the choice it came from", () => {
	expect(read({ equipment: [{ title: "Choose A or B: (A) Calligrapher's Supplies" }, { title: "Rope (A)" }] }).state.inventory.map((e) => e.customName)).toEqual(["Calligrapher's Supplies", "Rope (A)"]);
});

describe("features of other subclasses", () => {
	/** A Warlock's own feature with a name. */
	const own = (name: string, fields: Json = {}) => ({ id: name, name, type: "Warlock 2024 Class Feature", ...fields });
	const subClasses = {
		"3": [
			{ subClassId: "fiend", name: "Fiend Patron 2024", features: { "3": [{ id: "both", name: "Shared" }] } },
			{ subClassId: "hex", name: "The Hexblade 2014", features: { "3": [{ id: "listed", name: "Accursed" }, { id: "both", name: "Shared" }] } },
			{ subClassId: "undead", name: "The Undead 2014" },
		],
	};
	const names = ["Hexblade's Curse (Hexblade) 2014", "Form of Dread (The Undead) 2014", "Dark One's Blessing (The Fiend) 2014", "Fighting Style (Dueling)", "listed", "both"];
	/**
	 * Reads a level 3 Warlock with all of them.
	 *
	 * @param fields - Fields of the class to add.
	 * @returns The character.
	 */
	const warlock = (fields: Json) =>
		readCharacterCraft(
			file({ class: [cls("Warlock 2024", 3, { subClasses, ...fields })], maxHP: 30, featuresAndTraits: names.map((n) => own(n, n.startsWith("Hexblade's") ? { bonusHitPoints: 5, attachedSpells: [{ title: "Hex", level: 1 }] } : {})) }),
		).characters[0];

	it("leaves them out with what they do, and names them", () => {
		const { bundle, leftOut } = warlock({ selectedSubclassId: "fiend" });
		expect(leftOut).toEqual(["Hexblade's Curse (Hexblade)", "Form of Dread (The Undead)", "listed"]);
		expect(bundle.features.map((f) => f.name)).toEqual(["Dark One's Blessing (The Fiend)", "Fighting Style (Dueling)", "both"]);
		expect(bundle.state.knownSpells).toEqual([]);
		expect(bundle.features.every((f) => !f.mechanicalEffectsOverride)).toBe(true);
	});

	it("keeps everything when no subclass is chosen", () => {
		const { bundle, leftOut } = warlock({});
		expect(leftOut).toBeUndefined();
		expect(bundle.features).toHaveLength(names.length);
	});
});

describe("features", () => {
	/**
	 * The uses and what's left for a feature of a level 5 Paladin / level 1 Bard.
	 *
	 * @param customFields - Its counters.
	 * @param spentCustomFields - What was spent.
	 * @returns The tracked uses and their pools.
	 */
	const tracked = (customFields: Json, spentCustomFields: Json = {}) => {
		const b = read({ class: [cls("Paladin", 5), cls("Bard")], maxHP: 50, featuresAndTraits: [{ name: "Level 1: Test", type: "Paladin Class Feature", customFields, spentCustomFields }] });
		return { names: b.features.map((f) => f.name), uses: Object.values(b.settings.featureOverrides ?? {}).map((o) => o.uses), left: Object.values(b.state.classResources).map((r) => r.current) };
	};
	const recovery = { longRest: "all" };

	it("uses the maximum of the class's own level, not the character's or a later one", () => {
		expect(tracked({ Rage: { "1": "2", "5": "3", "6": "4", recovery } }, { Rage: { "1": 2, "5": 1 } })).toMatchObject({ uses: [{ name: "Rage", max: 3, resetOn: "longRest" }], left: [2] });
	});

	it.each([
		["5*classlevel:paladin", 25],
		["pb", 3],
		["level", 6],
		["1+cha", 4],
		["level-pb", 3],
		["str", 1],
	])("works out %s", (formula, max) => {
		expect(tracked({ A: { "1": formula, recovery } }).uses).toMatchObject([{ max }]);
	});

	it.each([[{ "1": "1d6", recovery }], [{ "7": 2, recovery }], [{ "1": "10", recovery: { shortRest: "0", longRest: "0" } }], [{ "1": "classlevel:monk", recovery }]])("doesn't track %j", (field) => {
		expect(tracked({ A: field }).uses).toEqual([]);
	});

	it("resets on a short rest only when that gives everything back", () => {
		expect(tracked({ A: { "1": 2, recovery: { shortRest: "all", longRest: "all" } } }).uses).toMatchObject([{ resetOn: "shortRest" }]);
		expect(tracked({ A: { "1": 2, recovery: { shortRest: "1", longRest: "all" } } }).uses).toMatchObject([{ resetOn: "longRest" }]);
	});

	it("gives a second counter a row of its own", () => {
		expect(tracked({ "First Uses": { "1": 1, recovery }, Second: { "1": 2, recovery } })).toMatchObject({ names: ["Test", "Second"], uses: [{ name: "First" }, { name: "Second" }] });
	});

	it("leaves out how to take the class, bare subclass and score entries, and repeats", () => {
		const names = ["Becoming A Monk As A Multiclass Character", "Level 3: Monk Subclass", "Level 4: Ability Score Improvement", "Level 5: Extra Attack"];
		const b = read({ class: [cls("Monk", 5)], maxHP: 30, featuresAndTraits: names.map((name) => ({ name, type: "Monk Class Feature" })), feats: [{ name: "Origin: Alert", bonusInitiative: "pb" }], background: { name: "Criminal", features: [{ name: "Alert", bonusInitiative: "pb" }] } });
		expect(b.features.map((f) => f.name)).toEqual(["Alert", "Extra Attack"]);
		expect(b.features[0].mechanicalEffectsOverride).toEqual([{ type: "FlatBonus", id: "initiative", target: "initiative", amount: 0, proficiency: true }]);
	});

	it("keeps a chosen option in brackets and drops a list of traits that does nothing", () => {
		const b = read({ species: { name: "Dragonborn", traits: [{ name: "Draconic Ancestry" }], features: [{ name: "Dragonborn Traits" }, { name: "Draconic Ancestry (Silver)" }] } });
		expect(b.features.map((f) => f.name)).toEqual(["Draconic Ancestry (Silver)", "Draconic Ancestry"]);
	});
});

it("keeps Unarmored Defense as an armor class for when no armor is worn", () => {
	const scores = { ...SCORES, Dexterity: 13, Constitution: 17 };
	const feature = (marks: Json) => read({ attributes: scores, featuresAndTraits: [{ name: "Level 1: Unarmored Defense", attributesToAc: marks }] }).features[0].mechanicalEffectsOverride;
	expect(feature({ Constitution: true, Dexterity: false })).toEqual([{ type: "AC", id: "ac", mode: "formula", formula: "Unarmored Defense", amount: 10, abilities: ["DEX", "CON"], requiresUnarmored: true }]);
	// The Monk's doesn't work with a shield.
	expect(feature({ Wisdom: true })).toMatchObject([{ amount: 10, abilities: ["DEX", "WIS"], requiresNoShield: true }]);
	// Dexterity alone is what everyone has.
	expect(feature({ Constitution: false, Dexterity: true })).toBeNull();
});

it("reads skills from the character, feats and features, best one first, without saving throws", () => {
	const b = read({
		skillProficiencies: { Stealth: true, Arcana: false, Dexterity: true, "Sleight of Hand": true },
		feats: [{ name: "Skilled", skillProficiencies: { Medicine: true, Nature: false } }],
		featuresAndTraits: [{ name: "Expertise", skillExpertise: { Stealth: true } }, { name: "Jack of All Trades", halfSkillProficiency: { Stealth: true, Arcana: true } }],
	});
	expect(b.state.skillEntries.map((s) => [s.id, s.proficiency])).toEqual([
		["arcana", "half"],
		["medicine", "full"],
		["sleightOfHand", "full"],
		["stealth", "expertise"],
	]);
});

it("keeps items inside what holds them, with prices in copper and their own details", () => {
	const b = read({
		equipment: [
			{ id: "Same_0", title: "Old Sack", type: "Gear", quantity: 1, weight: 1, equipped: true, containedItems: [{ id: "Same_0", title: "Anvil", quantity: 2, weight: 20, price: { GP: 1, SP: 5 }, equipped: true }] },
			{ id: "Same_0", title: "Star Mace [2024]", type: "Melee Weapon", properties: "Heavy", originalDamageFormula: "1d8", damagesList: [{ type: "Radiant", formula: "1d8+3" }], description: "It hums." },
			{ title: "" },
		],
	});
	const [sack, anvil, mace] = b.state.inventory;
	expect(b.state.inventory).toHaveLength(3);
	expect(sack).toMatchObject({ equipped: true, custom: { type: "Container", capacity: 40 } });
	expect(anvil).toMatchObject({ containerId: sack.id, quantity: 2, equipped: false, custom: { type: "Gear", weight: 20, costCp: 150 } });
	expect(mace).toMatchObject({ itemContentId: "name:Star Mace", quantity: 1, custom: { type: "Melee Weapon", description: "Heavy\n\nDamage: 1d8 radiant\n\nIt hums." } });
	expect(new Set(b.state.inventory.map((e) => e.id)).size).toBe(3);
});

describe("the file", () => {
	it("keeps a secure picture link and ignores anything else", () => {
		const link = (image: unknown) => readCharacterCraft(file({ image })).characters[0].portraitLink;
		expect(link("https://i.example.com/a.png")).toBe("https://i.example.com/a.png");
		for (const other of ["http://example.com/a.png", "/data/user/0/a.png", "https://good.com@evil.com/a.png", "", null, 5]) expect(link(other)).toBeUndefined();
	});

	it("reads a list, keeps each one's own part, and reports the ones it can't use", () => {
		const list = `[${file()},${file({ name: "Broken", class: [] })},${file({ name: "Uma" })}]`;
		const { characters, problems } = readCharacterCraft(list);
		expect(characters.map((c) => c.bundle.character.name)).toEqual(["Tess", "Uma"]);
		expect(problems).toEqual(["Broken has no class in this file, so it can't be imported."]);
		expect(readCharacterCraft(characters[1].original).characters[0].bundle.character.name).toBe("Uma");
	});

	it("survives fields of the wrong type", () => {
		const b = read({ species: "Elf", background: null, equipment: {}, spells: "x", feats: [null, 3], featuresAndTraits: [{ name: 5 }], spellSlotsUsed: "x", hitDice: 3, goldPieces: "12", bio: {} });
		expect(b).toMatchObject({ character: { raceId: null, backgroundId: null, details: {} }, features: [], state: { inventory: [], knownSpells: [], money: { gp: 12 } } });
	});

	it.each([
		["", "isn't a Character Craft"],
		["<pc></pc>", "isn't a Character Craft"],
		["5", "isn't a Character Craft"],
		["{}", "isn't a Character Craft"],
		['{"name":"Tess","class":[', "cut short"],
		[JSON.stringify({ items: [], spells: [], classes: [] }), "rules content"],
	])("explains what's wrong with %j", (text, message) => {
		expect(() => readCharacterCraft(text)).toThrow(message);
	});

	it("reads a file that starts with a byte order mark", () => {
		expect(readCharacterCraft(`\uFEFF${file()}`).characters).toHaveLength(1);
	});
});
