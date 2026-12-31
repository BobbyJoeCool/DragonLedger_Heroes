/**
 * Tests for the Character Builder's draft model (screens/wizard/WizardState)
 * and data layer (data/builder): reading content with the source switches,
 * scores and choices, starting inventory, the feature rows a choice saves, and
 * turning a finished draft into a character.
 */

import { NO_GEAR } from "../../data/gear";
import { masteryOf } from "../../data/choiceOptions";
import * as charDb from "../../db/characterDb";
import { getAll, getByIds, getFeats } from "../../db/contentDb";
import { useSettingsStore } from "../../store/settingsStore";
import {
	activeChoices,
	choiceFeatureRows,
	DraftAlreadyFinished,
	draftContentIds,
	DraftContentMissing,
	pickedSkills,
	createDraft,
	defaultPackages,
	draftChoices,
	draftFeatBlocks,
	DraftIncomplete,
	finishDraft,
	isRepeatableFeat,
	draftScores,
	levelUpScores,
	pickedElsewhere,
	proficientSkills,
	proficientTools,
	unavailableIds,
	loadBuilderContent,
	loadDraft,
	skillChoice,
	startingInventory,
	withChosenSkills,
	withChosenSpells,
	withSpellbookChoices,
	type BuilderContent,
} from "../../data/builder";
import { reviewRows } from "../../screens/wizard/steps/ReviewStep";
import { baseScores, choiceDone, finalScores, initialWizardState, parseDraft, scoresComplete, type WizardState } from "../../screens/wizard/WizardState";
import type { AppSettings, CharacterFeature } from "../../types/character";
import type { ContentBackground, ContentClass, ContentFeature, ContentItem, ContentRace, ContentSpell } from "../../types/content";
import { equipmentPlan } from "../../engine/startingEquipment";
import { EQUIPMENT_ITEMS } from "../helpers/equipmentItems";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => []),
	getByIds: jest.fn(async () => []),
	getFeats: jest.fn(async () => []),
	getById: jest.fn(async () => null),
}));

jest.mock("../../db/schema", () => ({
	getDb: () => ({ withTransactionAsync: async (fn: () => Promise<void>) => fn() }),
}));

jest.mock("../../db/characterDb", () => ({
	createCharacter: jest.fn(async () => ({ id: "c1" })),
	saveDraftState: jest.fn(async () => {}),
	getDraftState: jest.fn(async () => null),
	getCharacter: jest.fn(async () => ({ id: "c1", isDraft: true, details: { faith: "Tyr" } })),
	upsertCharacterClass: jest.fn(async () => "k1"),
	addHpRoll: jest.fn(async () => "h1"),
	addCharacterFeature: jest.fn(async () => "f1"),
	saveCharacterState: jest.fn(async () => {}),
	updateCharacterIdentity: jest.fn(async () => 1),
	getCharacterSettings: jest.fn(async () => ({})),
	saveCharacterSettings: jest.fn(async () => {}),
}));

/**
 * A content feature row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param extra - Other fields.
 * @returns The row.
 */
function feature(id: string, name: string, extra: Partial<ContentFeature> = {}): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null, ...extra };
}

/** The transaction's writer: every write must be handed it, or it would wait behind its own transaction. */
const TX = expect.objectContaining({ runAsync: expect.any(Function) });

const TRAITS = [
	"|Primary Ability|Strength and Charisma|",
	"|Skill Proficiencies|Choose 2: Athletics, Insight, or Religion|",
	"|Starting Equipment|Choose A or B: (A) Longsword, 6 Javelins, Holy Symbol, and 9 GP; or (B) 150 GP|",
].join("\n");

const PALADIN: ContentClass = {
	id: "pal",
	sourceId: "srd2024",
	name: "Paladin",
	hitDie: 10,
	primaryAbility: "[]",
	savingThrowProficiencies: "[]",
	casterType: "HALF",
	spellcastingAbility: "CHA",
	progression: JSON.stringify([
		{ level: 1, featureId: "pal_weapon-mastery" },
		{ level: 2, featureId: "pal_fighting-style" },
		{ level: 4, featureId: "pal_asi" },
	]),
	description: null,
	extraData: null,
};

const CONTENT: BuilderContent = {
	classes: [PALADIN],
	subclasses: [],
	races: [{ id: "dwarf", sourceId: "srd2024", name: "Dwarf" } as ContentRace],
	backgrounds: [
		{
			id: "soldier",
			sourceId: "srd2024",
			name: "Soldier",
			skillProficiencies: "[]",
			toolProficiencies: "[]",
			languages: 0,
			equipment: "Choose A or B: (A) Spear, Healer's Kit, 14 GP; or (B) 50 GP",
			featureIds: JSON.stringify(["soldier_ability-scores"]),
			description: null,
			extraData: null,
		} as ContentBackground,
	],
	feats: [
		feature("defense", "Defense", { featureType: "FEAT_FIGHTING_STYLE", description: "+1 AC in armor." }),
		feature("grappler", "Grappler", { featureType: "FEAT", description: "Grab things." }),
	],
	features: {
		"pal_core-traits": feature("pal_core-traits", "Core Paladin Traits", { description: TRAITS }),
		"pal_weapon-mastery": feature("pal_weapon-mastery", "Weapon Mastery"),
		"pal_fighting-style": feature("pal_fighting-style", "Fighting Style"),
		pal_asi: feature("pal_asi", "Ability Score Improvement"),
		"pal_prepared-spells": feature("pal_prepared-spells", "Prepared Spells", {
			extraData: JSON.stringify({ classTableData: [{ level: 1, column_value: "2" }, { level: 4, column_value: "3" }] }),
		}),
		"soldier_ability-scores": feature("soldier_ability-scores", "Ability Scores", { featureType: "BACKGROUND_ASI", description: "Strength, Dexterity, Constitution" }),
	},
	spells: [{ id: "bless", sourceId: "srd2024", name: "Bless", level: 1, classes: '["pal"]' } as ContentSpell],
	items: [
		{ id: "longsword", sourceId: "srd2024", name: "Longsword", type: "weapon", weaponProperties: JSON.stringify([{ property: { name: "Sap", type: "Mastery" } }]) } as ContentItem,
		{ id: "javelin", sourceId: "srd2024", name: "Javelin", type: "weapon", weaponProperties: JSON.stringify([{ property: { name: "Slow", type: "Mastery" } }]) } as ContentItem,
		{ id: "spear", sourceId: "srd2024", name: "Spear", type: "weapon", weaponProperties: null } as ContentItem,
	],
	totals: { classes: 1, races: 1, backgrounds: 1 },
};

/**
 * A level 4 Paladin draft with everything picked.
 *
 * @returns The draft.
 */
function fullDraft(): WizardState {
	return {
		...initialWizardState(),
		classes: [{ classId: "pal", level: 4, subclassId: null }],
		backgroundId: "soldier",
		raceId: "dwarf",
		assigned: { STR: 0, CHA: 1, CON: 2, WIS: 3, DEX: 4, INT: 5 },
		bonus: { STR: 2, CON: 1 },
		classEquipment: "A",
		backgroundEquipment: "B",
		skills: ["Athletics", "Insight"],
		choices: {
			"pal:weaponMastery:1": { ids: ["longsword", "javelin"] },
			"pal:spells:1": { ids: ["bless"] },
			"pal:fightingStyle:2": { featId: "defense" },
			"pal:asi:4": { scores: { STR: 1, CHA: 1 } },
		},
		name: "  Drake ",
		details: { alignment: "Lawful Good", appearance: " ", tagline: "Shield first" },
	};
}

beforeEach(() => jest.clearAllMocks());

describe("WizardState", () => {
	it("reads a saved draft, filling gaps, and survives bad text", () => {
		expect(parseDraft('{"name":"Drake","step":3}')).toMatchObject({ name: "Drake", step: 3, classes: [], abilityMethod: "standard" });
		expect(parseDraft("not json")).toEqual(initialWizardState());
		expect(parseDraft(null)).toEqual(initialWizardState());
		// Rolls saved as a plain list (one per character level from 2) move to their class levels.
		const old = JSON.stringify({ classes: [{ classId: "pal", level: 2 }, { classId: "wiz", level: 1 }], hpRolls: [7, 4] });
		expect(parseDraft(old).hpRolls).toEqual({ "pal:2": 7, "wiz:1": 4 });
		// Drafts from before items could be picked have no picks.
		expect(parseDraft('{"classEquipment":"A"}')).toMatchObject({ classEquipment: "A", equipmentPicks: {} });
	});

	it("works out scores from the array, with the bonus and ASIs", () => {
		const draft = fullDraft();
		expect(baseScores(draft)).toEqual({ STR: 15, CHA: 14, CON: 13, WIS: 12, DEX: 10, INT: 8 });
		expect(finalScores(draft)).toEqual({ STR: 18, CHA: 15, CON: 14, WIS: 12, DEX: 10, INT: 8 });
		expect(scoresComplete(draft)).toBe(true);
		expect(scoresComplete({ ...draft, assigned: { STR: 0, CHA: 0 } })).toBe(false);
		expect(scoresComplete({ ...draft, abilityMethod: "pointBuy", baseAbilityScores: { STR: 15, DEX: 15, CON: 15, INT: 15, WIS: 8, CHA: 8 } })).toBe(false);
		expect(scoresComplete({ ...draft, abilityMethod: "roll", rolled: [] })).toBe(false);
	});

	it("tells when a choice is made", () => {
		const scores = finalScores(fullDraft());
		const asi = { key: "a", kind: "asi" as const, classId: "pal", level: 4, count: 1, featureId: "pal_asi" };
		expect(choiceDone(asi, { scores: { STR: 2 } }, { ...scores, STR: 18 })).toBe(true);
		expect(choiceDone(asi, { scores: { STR: 2 } }, { ...scores, STR: 19 })).toBe(false);
		expect(choiceDone(asi, { featId: "" }, scores)).toBe(false);
		expect(choiceDone(asi, { featId: "grappler" }, scores)).toBe(true);
		expect(choiceDone({ ...asi, kind: "weaponMastery", count: 2 }, { ids: ["x"] }, scores)).toBe(false);
		expect(choiceDone({ ...asi, kind: "subclass" }, { subclassId: "devotion" }, scores)).toBe(true);
		expect(choiceDone(asi, undefined, scores)).toBe(false);
	});
});

describe("loadBuilderContent", () => {
	it("keeps content from sources switched on, plus what the character has", async () => {
		useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
		jest.mocked(getAll).mockImplementation(async (table) =>
			table === "contentClasses"
				? [
						{ ...PALADIN },
						{ ...PALADIN, id: "hb-owned", sourceId: "homebrew-bob", name: "Hexblade" },
						{ ...PALADIN, id: "hb-new", sourceId: "homebrew-bob", name: "Runecaller" },
					]
				: [],
		);
		jest.mocked(getFeats).mockResolvedValue([]);
		jest.mocked(getByIds).mockResolvedValue([CONTENT.features["pal_core-traits"]]);
		const content = await loadBuilderContent(["hb-owned"]);
		expect(content.classes.map((c) => c.name)).toEqual(["Paladin", "Hexblade"]);
		expect(content.totals.classes).toBe(3);
		expect(content.features["pal_core-traits"]).toBeTruthy();
		expect(jest.mocked(getByIds).mock.calls[0][1]).toEqual(expect.arrayContaining(["pal_weapon-mastery", "pal_core-traits", "pal_cantrips"]));
	});
});

describe("loadBuilderContent's spells", () => {
	it("marks the ones loaded only because the character has them", async () => {
		useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
		const spells = [
			{ id: "shield", sourceId: "srd2024", name: "Shield" },
			{ id: "hb-known", sourceId: "homebrew-bob", name: "Ink Bolt" },
			{ id: "hb-new", sourceId: "homebrew-bob", name: "Ink Storm" },
		];
		jest.mocked(getAll).mockImplementation(async (table) => (table === "contentSpells" ? spells : []));
		const content = await loadBuilderContent(["shield", "hb-known"]);
		expect(content.spells.map((s) => s.id)).toEqual(["shield", "hb-known"]);
		expect(content.ownedOnlySpells).toEqual(["hb-known"]);
		expect(content.ownedOnlyItems).toEqual([]);
	});
});

describe("choices and equipment", () => {
	it("doesn't offer class skills the background grants, and drops earlier picks of them", () => {
		const withSkill = { ...CONTENT, backgrounds: CONTENT.backgrounds.map((b) => (b.id === "soldier" ? { ...b, skillProficiencies: '["Athletics"]' } : b)) };
		expect(skillChoice(fullDraft(), withSkill)?.options).not.toContain("Athletics");
		expect(pickedSkills(fullDraft(), withSkill)).toEqual(["Insight"]);
	});

	it("lists a draft's choices without the subclass, and its class skills", () => {
		const draft = fullDraft();
		expect(draftChoices(draft, CONTENT).map((s) => s.key)).toEqual(["pal:weaponMastery:1", "pal:spells:1", "pal:fightingStyle:2", "pal:asi:4", "pal:spells:4"]);
		expect(skillChoice(draft, CONTENT)).toMatchObject({ slot: { count: 2, kind: "skills" }, options: ["Athletics", "Insight", "Religion"] });
		expect(skillChoice({ ...draft, classes: [] }, CONTENT)).toBeNull();
	});

	it("counts stacks for a line that names pieces (20 Arrows is one Arrows (20))", () => {
		const items = [{ id: "arrows", name: "Arrows (20)", type: "gear" }] as unknown as ContentItem[];
		const { inventory } = startingInventory([equipmentPlan({ id: "c", text: "Choose A or B: (A) Shortbow, 20 Arrows, and 5 GP; or (B) 50 GP", chosen: "A" }, items)], {}, items);
		expect(inventory.filter((e) => e.itemContentId !== "custom").map((e) => [e.itemContentId, e.quantity])).toEqual([["arrows", 1]]);
		const { inventory: more } = startingInventory([equipmentPlan({ id: "c", text: "• arrows (24)", chosen: null }, items)], {}, items);
		expect(more.map((e) => e.quantity)).toEqual([2]);
	});

	it("unpacks starting equipment, adds unknown items as custom ones and sums the gold", () => {
		const { inventory, gp } = startingInventory(
			[
				{ id: "pal", text: "Choose A or B: (A) Longsword, 6 Javelins, Holy Symbol, and 9 GP; or (B) 150 GP", chosen: "A" },
				{ id: "soldier", text: "Choose A or B: (A) Spear, 14 GP; or (B) 50 GP", chosen: "B" },
				{ id: "none", text: null, chosen: "A" },
			].map((source) => equipmentPlan(source, CONTENT.items)),
			{},
			CONTENT.items,
		);
		expect(gp).toBe(59);
		expect(inventory.map((e) => [e.itemContentId, e.quantity, e.customName ?? null])).toEqual([
			["longsword", 1, null],
			["javelin", 6, null],
			["custom", 1, "Holy Symbol"],
		]);
	});

	it("adds the items picked, and a custom one for a pick left open", () => {
		const plan = equipmentPlan({ id: "c", text: "• a holy symbol\n• two martial weapons", chosen: "A,A" }, EQUIPMENT_ITEMS);
		const { inventory } = startingInventory([plan], { "c:0:A:0:0": "holy-symbol-emblem", "c:1:A:0:0": "greataxe" }, EQUIPMENT_ITEMS);
		expect(inventory.map((e) => [e.itemContentId, e.quantity, e.customName ?? null])).toEqual([
			["holy-symbol-emblem", 1, null],
			["greataxe", 1, null],
			["custom", 1, "Martial weapon"],
		]);
	});

	it.each(["A", "B"])("saves a picked tool's proficiency with option %s, and the item only with A", async (chosen) => {
		const soldier = { ...CONTENT.backgrounds[0], toolProficiencies: '["Choose one kind of Gaming Set"]', equipment: "Choose A or B: (A) Spear, Gaming Set (same as above), 14 GP; or (B) 50 GP" };
		const content = { ...CONTENT, backgrounds: [soldier], items: [...CONTENT.items, ...EQUIPMENT_ITEMS.filter((i) => i.name.startsWith("Gaming Set"))] };
		await finishDraft("c1", { ...fullDraft(), backgroundEquipment: chosen, equipmentPicks: { "soldier:tool": "gaming-set-dice" } }, content);
		expect(charDb.addCharacterFeature).toHaveBeenCalledWith(
			expect.objectContaining({ grantSource: "background", name: "Tool Proficiency", description: "Gaming Set, Dice", mechanicalEffectsOverride: [{ type: "ProficiencyGrant", id: "soldier:tool", category: "tool", options: ["Gaming Set, Dice"] }] }),
			TX,
		);
		const saved = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(saved.inventory.some((e) => e.itemContentId === "gaming-set-dice")).toBe(chosen === "A");
	});

	it("unpacks a pack into items from switched-on sources only", async () => {
		const rope = EQUIPMENT_ITEMS.find((i) => i.name === "Shield")!;
		const pack = { ...rope, id: "test-pack", name: "Test Pack", type: "gear", description: "A Test Pack contains the following items: 1 Rope, and 2 Torches." };
		const items = [{ ...rope, id: "off-rope", name: "Rope" }, { ...rope, id: "on-rope", name: "Rope" }, pack];
		const soldier = { ...CONTENT.backgrounds[0], equipment: "• a Test Pack" };
		await finishDraft("c1", { ...fullDraft(), backgroundEquipment: "A" }, { ...CONTENT, backgrounds: [soldier], items: [...items, ...CONTENT.items], ownedOnlyItems: ["off-rope"] });
		const ids = jest.mocked(charDb.saveCharacterState).mock.calls[0][1].inventory.map((e) => e.itemContentId);
		expect(ids).toContain("on-rope");
		expect(ids).not.toContain("off-rope");
	});

	it("saves no tool proficiency while none is picked", async () => {
		const soldier = { ...CONTENT.backgrounds[0], toolProficiencies: '["Choose one kind of Gaming Set"]' };
		await finishDraft("c1", fullDraft(), { ...CONTENT, backgrounds: [soldier], items: [...CONTENT.items, ...EQUIPMENT_ITEMS] });
		expect(jest.mocked(charDb.addCharacterFeature).mock.calls.some(([row]) => row.name === "Tool Proficiency")).toBe(false);
	});

	it("saves a feat, an ASI and weapons mastered as feature rows", () => {
		/**
		 * A level 4 Paladin choice slot.
		 *
		 * @param kind - The kind of choice.
		 * @param featureId - The feature it belongs to.
		 * @returns The slot.
		 */
		const slot = (kind: "asi" | "fightingStyle" | "weaponMastery" | "spells", featureId: string | null) => ({ key: `pal:${kind}:4`, kind, classId: "pal", level: 4, count: 2, featureId });
		const [feat] = choiceFeatureRows("c1", slot("fightingStyle", "pal_fighting-style"), { featId: "defense" }, CONTENT, 2);
		expect(feat).toMatchObject({ grantSource: "feat", sourceContentId: "defense", grantedById: null, isAutomatic: true, chosenOptions: { via: "pal_fighting-style", summary: "Defense" } });
		const [asi] = choiceFeatureRows("c1", slot("asi", "pal_asi"), { scores: { STR: 1, CHA: 1 } }, CONTENT, 4);
		expect(asi.mechanicalEffectsOverride).toEqual([
			{ type: "AbilityScoreBonus", id: "pal:asi:4:STR", ability: "STR", amount: 1 },
			{ type: "AbilityScoreBonus", id: "pal:asi:4:CHA", ability: "CHA", amount: 1 },
		]);
		expect(asi).toMatchObject({ grantedById: "pal_asi", description: "+1 Strength, +1 Charisma" });
		const [mastery] = choiceFeatureRows("c1", slot("weaponMastery", "pal_weapon-mastery"), { ids: ["longsword", "javelin"] }, CONTENT, 1);
		expect(mastery.chosenOptions).toMatchObject({ summary: "Longsword (Sap), Javelin (Slow)", weaponIds: ["longsword", "javelin"] });
		expect(choiceFeatureRows("c1", slot("spells", null), { ids: ["bless"] }, CONTENT, 1)).toEqual([]);
		expect(choiceFeatureRows("c1", slot("asi", "pal_asi"), { featId: "missing" }, CONTENT, 4)).toEqual([]);
		expect(masteryOf({ weaponProperties: "bad" })).toBeNull();
	});
});

describe("what a choice can't pick", () => {
	/**
	 * A choice slot.
	 *
	 * @param kind - The kind of choice.
	 * @param classId - The class.
	 * @param featureId - The feature it belongs to.
	 * @returns The slot.
	 */
	const slot = (kind: "weaponMastery" | "spells" | "asi", classId: string, featureId: string | null = null) => ({ key: `${classId}:${kind}:1`, kind, classId, level: 1, count: 1, featureId });
	/**
	 * A weapon with a mastery property.
	 *
	 * @param id - Its id (and name).
	 * @param isSimple - Simple or martial.
	 * @param props - Its other properties.
	 * @returns The item.
	 */
	const weapon = (id: string, isSimple: boolean, ...props: string[]) =>
		({ id, name: id, type: "weapon", extraData: JSON.stringify({ isSimple }), weaponProperties: JSON.stringify([{ property: { name: "Vex", type: "Mastery" } }, ...props.map((name) => ({ property: { name, type: null } }))]) }) as unknown as ContentItem;
	const content: BuilderContent = {
		...CONTENT,
		classes: [
			PALADIN,
			{ ...PALADIN, id: "rogue", name: "Rogue", progression: "[]" },
			{ ...PALADIN, id: "barb", name: "Barbarian", progression: "[]" },
			{ ...PALADIN, id: "steedy", name: "Paladin", progression: JSON.stringify([{ level: 5, featureId: "steed" }]) },
		],
		feats: [
			feature("savage", "Savage Attacker", { featureType: "FEAT_ORIGIN" }),
			feature("skilled", "Skilled", { featureType: "FEAT_ORIGIN", mechanicalEffects: '["You can take this feat more than once."]' as never }),
		],
		features: {
			...CONTENT.features,
			"soldier_feat": feature("soldier_feat", "Feat", { description: "Savage Attacker" }),
			mastery: feature("mastery", "Weapon Mastery", { description: "two kinds of Simple or Martial Melee weapons of your choice" }),
			steed: feature("steed", "Faithful Steed", { description: "You always have the *Find Steed* spell prepared." }),
		},
		backgrounds: CONTENT.backgrounds.map((b) => ({ ...b, featureIds: JSON.stringify(["soldier_ability-scores", "soldier_feat"]) })),
		spells: [{ id: "steed-spell", name: "Find Steed", level: 2, classes: '["steedy"]' } as ContentSpell, { id: "aid", name: "Aid", level: 2, classes: '["steedy"]' } as ContentSpell],
		items: [weapon("Greatsword", false, "Heavy"), weapon("Rapier", false, "Finesse"), weapon("Dagger", true, "Finesse"), weapon("Longbow", false, "Ammunition"), weapon("Dart", true, "Thrown")],
	};

	it("leaves out weapons the character isn't proficient with", () => {
		const rogue = { classes: [{ classId: "rogue", level: 1, subclassId: null }], backgroundId: null };
		expect(unavailableIds(rogue, slot("weaponMastery", "rogue"), content)).toEqual(["Greatsword", "Longbow"]);
		// Training from a feature counts.
		expect(unavailableIds({ ...rogue, proficiencies: [{ category: "weapon", key: "martial" }] as never }, slot("weaponMastery", "rogue"), content)).toEqual([]);
	});

	it("leaves out Ranged weapons when the feature says Melee", () => {
		const barb = { classes: [{ classId: "barb", level: 1, subclassId: null }], backgroundId: null };
		expect(unavailableIds(barb, slot("weaponMastery", "barb", "mastery"), content)).toEqual(["Longbow", "Dart"]);
	});

	it("leaves out spells the class already grants, from the level it grants them", () => {
		/**
		 * The character at a class level.
		 *
		 * @param level - The level.
		 * @returns Who is choosing.
		 */
		const at = (level: number) => ({ classes: [{ classId: "steedy", level, subclassId: null }], backgroundId: null });
		expect(unavailableIds(at(5), slot("spells", "steedy"), content)).toEqual(["steed-spell"]);
		expect(unavailableIds(at(4), slot("spells", "steedy"), content)).toEqual([]);
	});

	it("leaves out a feat the background grants, unless it can be repeated", () => {
		const soldier = { classes: [{ classId: "pal", level: 4, subclassId: null }], backgroundId: "soldier" };
		expect(unavailableIds(soldier, slot("asi", "pal"), content)).toEqual(["savage"]);
		expect(isRepeatableFeat(content.feats[1])).toBe(true);
		expect(isRepeatableFeat(content.feats[0])).toBe(false);
	});

	it("leaves out a one-time feat another class's choice took", () => {
		const two = { ...PALADIN, id: "pal2" };
		const both = { ...content, classes: [PALADIN, two] };
		const draft = { ...fullDraft(), classes: ["pal", "pal2"].map((classId) => ({ classId, level: 4, subclassId: null })) };
		const asi = draftChoices(draft, both).find((s) => s.key === "pal2:asi:4")!;
		expect(pickedElsewhere({ ...draft, choices: { "pal:asi:4": { featId: "savage" } } }, asi, both)).toEqual(["savage"]);
		expect(pickedElsewhere({ ...draft, choices: { "pal:asi:4": { featId: "skilled" } } }, asi, both)).toEqual([]);
	});

	it("drops earlier picks a new class or background rules out", () => {
		const draft = { ...fullDraft(), choices: { "pal:asi:4": { featId: "savage" }, "pal:weaponMastery:1": { ids: ["Greatsword", "Dagger"] } } };
		expect(Object.keys(activeChoices(draft, content))).toEqual(["pal:weaponMastery:1"]);
		expect(Object.keys(activeChoices({ ...draft, backgroundId: null }, content))).toEqual(["pal:weaponMastery:1", "pal:asi:4"]);
		// The same slots on a class with Rogue training: no Greatsword.
		const rogueOnly = { ...content, classes: [{ ...PALADIN, name: "Rogue" }] };
		expect(activeChoices({ ...draft, backgroundId: null }, rogueOnly)["pal:weaponMastery:1"]).toEqual({ ids: ["Dagger"] });
	});
});

describe("drafts", () => {
	it("creates a draft character and saves the picks on it", async () => {
		const id = await createDraft({ ...initialWizardState(), raceId: "dwarf" });
		expect(id).toBe("c1");
		// The picks go in with the new row, so a failed save can't leave an empty draft behind.
		expect(charDb.createCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: "New character", raceId: "dwarf" }), expect.stringContaining('"raceId":"dwarf"'));
		expect(charDb.saveDraftState).not.toHaveBeenCalled();
		jest.mocked(charDb.getDraftState).mockResolvedValueOnce('{"name":"Drake"}');
		expect((await loadDraft("c1")).name).toBe("Drake");
	});

	it("turns a finished draft into a character", async () => {
		await finishDraft("c1", fullDraft(), CONTENT);
		expect(charDb.upsertCharacterClass).toHaveBeenCalledWith("c1", "pal", 4, 0, null, TX);
		expect(jest.mocked(charDb.addHpRoll).mock.calls.map(([r]) => [r.characterLevel, r.method, r.rollValue, r.conModifierSnapshot])).toEqual([
			[1, "max", 10, 2],
			[2, "average", 6, 2],
			[3, "average", 6, 2],
			[4, "average", 6, 2],
		]);
		const rows = jest.mocked(charDb.addCharacterFeature).mock.calls.map(([r]) => r.name);
		expect(rows).toEqual(["Ability Score Increases", "Weapon Mastery", "Defense", "Ability Score Improvement", "Paladin skills"]);
		const state = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(state.currentHp).toBe(36);
		expect(state.money.gp).toBe(59);
		expect(state.knownSpells).toEqual([{ contentId: "bless", isPrepared: true, source: "class", sourceClassId: "pal", usesSlot: true }]);
		expect(state.spellSlots).toEqual({ "1": { current: 3, max: 3 } });
		// Class skills come from the class; nothing is set by hand on a new character.
		expect(state.skillEntries).toEqual([]);
		expect(jest.mocked(charDb.addCharacterFeature).mock.calls.at(-1)![0]).toMatchObject({
			grantSource: "class",
			grantedAtLevel: 1,
			description: "Athletics, Insight",
			mechanicalEffectsOverride: [
				{ type: "ProficiencyGrant", category: "skill", options: ["athletics"] },
				{ type: "ProficiencyGrant", category: "skill", options: ["insight"] },
			],
		});
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith("c1", {
			name: "Drake",
			raceId: "dwarf",
			backgroundId: "soldier",
			baseAbilityScores: { STR: 15, CHA: 14, CON: 13, WIS: 12, DEX: 10, INT: 8 },
			isDraft: false,
			details: { faith: "Tyr", alignment: "Lawful Good", tagline: "Shield first" },
		}, TX);
		expect(charDb.saveDraftState).toHaveBeenCalledWith("c1", null, expect.objectContaining({ name: "Drake" }), TX);
	});

	it("leaves choices not made for later", async () => {
		await finishDraft("c1", { ...fullDraft(), choices: { "pal:asi:4": { scores: {} } } }, CONTENT);
		expect(jest.mocked(charDb.addCharacterFeature).mock.calls.map(([r]) => r.name)).toEqual(["Ability Score Increases", "Paladin skills"]);
		expect(jest.mocked(charDb.saveCharacterSettings).mock.calls[0][1].openChoices).toContainEqual({ slot: expect.objectContaining({ key: "pal:asi:4", count: 1 }), characterLevel: 4 });
	});

	it("won't create a character with a required step unfinished or an invalid score increase", async () => {
		const drafts: [Partial<WizardState>, number][] = [
			[{ classes: [] }, 0],
			[{ backgroundId: null }, 1],
			[{ raceId: null }, 2],
			// Back to the standard array with nothing placed.
			[{ assigned: {} }, 3],
			[{ bonus: {} }, 3],
			// Only one of an ASI's two points placed.
			[{ choices: { "pal:asi:4": { scores: { STR: 1 } } } }, 5],
			// Fine when picked, but a later score edit takes it past 20.
			[{ abilityMethod: "manual", baseAbilityScores: { STR: 18, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 }, choices: { "pal:asi:4": { scores: { STR: 2 } } } }, 5],
		];
		for (const [patch, step] of drafts) {
			const err = await finishDraft("c1", { ...fullDraft(), ...patch }, CONTENT).catch((e) => e);
			expect(err).toBeInstanceOf(DraftIncomplete);
			expect(err.step).toBe(step);
		}
		expect(charDb.upsertCharacterClass).not.toHaveBeenCalled();
	});

	it("creates a multiclass without its 13s (Review only warns)", async () => {
		const wizard: ContentClass = { ...PALADIN, id: "wiz", name: "Wizard", progression: "[]" };
		const draft = { ...fullDraft(), classes: [...fullDraft().classes, { classId: "wiz", level: 1, subclassId: null }] };
		await finishDraft("c1", draft, { ...CONTENT, classes: [PALADIN, wizard] });
		expect(charDb.upsertCharacterClass).toHaveBeenCalledWith("c1", "wiz", 1, 1, null, TX);
	});

	it("picks package A where nothing is picked, and keeps a pick", () => {
		expect(defaultPackages({ ...fullDraft(), classEquipment: null }, CONTENT)).toEqual({ classEquipment: "A", backgroundEquipment: "B" });
		expect(defaultPackages(initialWizardState(), CONTENT)).toEqual({ classEquipment: null, backgroundEquipment: null });
	});

	it("won't finish a character twice", async () => {
		jest.mocked(charDb.getCharacter).mockResolvedValueOnce({ id: "c1", isDraft: false, details: {} } as never);
		await expect(finishDraft("c1", fullDraft(), CONTENT)).rejects.toBeInstanceOf(DraftAlreadyFinished);
		expect(charDb.addHpRoll).not.toHaveBeenCalled();
	});

	it("won't finish a draft whose class didn't load, and names what's missing", async () => {
		const err = await finishDraft("c1", { ...fullDraft(), classes: [{ classId: "hidden", level: 1, subclassId: null }] }, CONTENT).catch((e) => e);
		expect(err).toBeInstanceOf(DraftContentMissing);
		expect(err.ids).toEqual(["hidden"]);
		expect(charDb.upsertCharacterClass).not.toHaveBeenCalled();
	});

	it("leaves out picks for levels the draft no longer reaches", async () => {
		const lowered = { ...fullDraft(), classes: [{ classId: "pal", level: 3, subclassId: null }] };
		expect(Object.keys(activeChoices(lowered, CONTENT))).not.toContain("pal:asi:4");
		await finishDraft("c1", lowered, CONTENT);
		// No +1 STR / +1 CHA from the level 4 ASI.
		expect(jest.mocked(charDb.updateCharacterIdentity).mock.calls[0][1]).toMatchObject({ baseAbilityScores: { STR: 15, CHA: 14 } });
		expect(jest.mocked(charDb.addCharacterFeature).mock.calls.map(([r]) => r.name)).not.toContain("Ability Score Improvement");
	});

	it("lists the content a draft uses, so it loads with its source switched off", () => {
		expect(draftContentIds(fullDraft())).toEqual(["pal", "dwarf", "soldier", "longsword", "javelin", "bless", "defense"]);
	});
});

describe("spellbook, subclass and multiclass choices in a draft", () => {
	const MIXED: BuilderContent = {
		...CHOICE_CONTENT,
		races: CONTENT.races,
		backgrounds: CONTENT.backgrounds.map((b) => ({ ...b, skillProficiencies: '["Stealth"]' })),
		features: { ...CHOICE_CONTENT.features, ...CONTENT.features },
	};
	const BOOK = ["Alarm", "Burning Hands", "Detect Magic", "Mage Armor", "Magic Missile", "Shield"];
	const WIZARD_1 = [{ classId: "wiz", level: 1, subclassId: null }];

	/**
	 * A draft ready to create with these classes and picks.
	 *
	 * @param classes - The classes.
	 * @param choices - The picks.
	 * @returns The draft.
	 */
	const draftOf = (classes: WizardState["classes"], choices: WizardState["choices"]): WizardState => ({ ...fullDraft(), classes, choices, skills: [], classEquipment: null, backgroundEquipment: null });

	it("saves the whole spellbook, with only the picked spells prepared", async () => {
		const prepared = ["Alarm", "Mage Armor", "Magic Missile", "Shield"];
		await finishDraft("c1", draftOf(WIZARD_1, { "wiz:spellbook:1": { ids: BOOK }, "wiz:prepared:1": { ids: prepared } }), MIXED);
		const { knownSpells } = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(knownSpells.map((k) => k.contentId)).toEqual(BOOK);
		expect(knownSpells.filter((k) => k.isPrepared).map((k) => k.contentId)).toEqual(prepared);
	});

	it("stops counting a prepared spell taken out of the spellbook, and ones past the number allowed", () => {
		const draft = draftOf(WIZARD_1, { "wiz:spellbook:1": { ids: ["Alarm", "Shield"] }, "wiz:prepared:1": { ids: ["Shield", "Sleep"] } });
		expect(activeChoices(draft, MIXED)["wiz:prepared:1"]).toEqual({ ids: ["Shield"] });
		const many = draftOf(WIZARD_1, { "wiz:spellbook:1": { ids: BOOK }, "wiz:prepared:1": { ids: BOOK } });
		expect(activeChoices(many, MIXED)["wiz:prepared:1"]?.ids).toHaveLength(4);
	});

	it("moves a draft's old Wizard spell picks into the spellbook, still prepared", async () => {
		const old = draftOf([{ classId: "wiz", level: 2, subclassId: null }], {
			"wiz:cantrips:1": { ids: ["Light"] },
			"wiz:spells:2": { ids: ["Sleep"] },
			"wiz:spells:1": { ids: ["Alarm", "Shield"] },
			"bard:spells:1": { ids: ["Sleep"] },
		});
		const moved = withSpellbookChoices(old, MIXED);
		expect(moved.choices).toEqual({
			"wiz:cantrips:1": { ids: ["Light"] },
			"wiz:spellbook:1": { ids: ["Alarm", "Shield"] },
			"wiz:spellbook:2": { ids: ["Sleep"] },
			"wiz:prepared:1": { ids: ["Alarm", "Shield", "Sleep"] },
			// A Bard has no spellbook, so its picks stay where they were.
			"bard:spells:1": { ids: ["Sleep"] },
		});
		// Nothing left to move the second time.
		expect(withSpellbookChoices(moved, MIXED)).toBe(moved);
		await finishDraft("c1", moved, MIXED);
		const { knownSpells } = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		expect(knownSpells.filter((k) => k.usesSlot).map((k) => [k.contentId, k.isPrepared])).toEqual([["Alarm", true], ["Shield", true], ["Sleep", true]]);
	});

	it("keeps spellbook picks made since when it moves old ones", () => {
		const draft = draftOf(WIZARD_1, { "wiz:spells:1": { ids: ["Alarm"] }, "wiz:spellbook:1": { ids: ["Shield"] }, "wiz:prepared:1": { ids: ["Shield"] } });
		expect(withSpellbookChoices(draft, MIXED).choices).toEqual({ "wiz:spellbook:1": { ids: ["Shield"] }, "wiz:prepared:1": { ids: ["Shield"] } });
	});

	it("counts a pick once when it was made again while an earlier one didn't count", () => {
		const fighter = draftOf([{ classId: "fig", level: 4, subclassId: null }], { "fig:asi:4": { featId: "grappler" } });
		// A second improvement, for a second place to take the feat.
		const twice = { ...MIXED, classes: MIXED.classes.map((c) => (c.id === "fig" ? { ...c, progression: JSON.stringify([{ level: 3, featureId: "fig_asi" }, { level: 4, featureId: "fig_asi" }]) } : c)) };
		const feats = { ...MIXED.feats[0], prerequisite: null };
		const both = { ...fighter, choices: { "fig:asi:3": { featId: "grappler" }, "fig:asi:4": { featId: "grappler" } } };
		expect(activeChoices(both, { ...twice, feats: [feats] })).toEqual({ "fig:asi:3": { featId: "grappler" } });
		const spells = draftOf([{ classId: "wiz", level: 2, subclassId: null }], { "wiz:spellbook:1": { ids: ["Alarm"] }, "wiz:spellbook:2": { ids: ["Alarm", "Shield"] }, "wiz:prepared:1": { ids: ["Alarm"] } });
		expect(activeChoices(spells, MIXED)).toEqual({ "wiz:spellbook:1": { ids: ["Alarm"] }, "wiz:spellbook:2": { ids: ["Shield"] }, "wiz:prepared:1": { ids: ["Alarm"] } });
	});

	it("doesn't let the spellbook and its prepared spells rule each other out", () => {
		const draft = draftOf([{ classId: "wiz", level: 2, subclassId: null }], { "wiz:spellbook:1": { ids: ["Alarm"] }, "wiz:prepared:1": { ids: ["Alarm"] } });
		/**
		 * One of the draft's choices.
		 *
		 * @param key - Its key.
		 * @returns The choice.
		 */
		const find = (key: string) => draftChoices(draft, MIXED).find((s) => s.key === key)!;
		expect(pickedElsewhere(draft, find("wiz:prepared:1"), MIXED)).toEqual([]);
		expect(pickedElsewhere(draft, find("wiz:spellbook:1"), MIXED)).toEqual([]);
		// Another level's spellbook picks still do.
		expect(pickedElsewhere(draft, find("wiz:spellbook:2"), MIXED)).toEqual(["Alarm"]);
	});

	it("drops a subclass's picks when the subclass changes", () => {
		const picks = { "bard:skills:3:lore_skills": { ids: ["Arcana", "History"] } };
		expect(Object.keys(activeChoices(draftOf([{ classId: "bard", level: 3, subclassId: "lore" }], picks), MIXED))).toEqual(["bard:skills:3:lore_skills"]);
		expect(activeChoices(draftOf([{ classId: "bard", level: 3, subclassId: null }], picks), MIXED)).toEqual({});
	});

	it("saves subclass skills with the feature they came from, and its spells as always prepared", async () => {
		const draft = draftOf([{ classId: "bard", level: 6, subclassId: "lore" }], {
			"bard:skills:3:lore_skills": { ids: ["Arcana", "Animal Handling"] },
			"bard:bonusSpells:6:lore_magic": { ids: ["Light", "Bless"] },
		});
		await finishDraft("c1", draft, MIXED);
		const row = jest.mocked(charDb.addCharacterFeature).mock.calls.map(([r]) => r).find((r) => r.name === "Bonus Proficiencies");
		expect(row).toMatchObject({ grantedById: "lore_skills", grantedAtLevel: 3, chosenOptions: { via: "lore_skills", summary: "Arcana, Animal Handling" } });
		expect(row?.mechanicalEffectsOverride).toEqual([
			expect.objectContaining({ type: "ProficiencyGrant", category: "skill", options: ["animalHandling"] }),
			expect.objectContaining({ type: "ProficiencyGrant", category: "skill", options: ["arcana"] }),
		]);
		const { knownSpells } = jest.mocked(charDb.saveCharacterState).mock.calls[0][1];
		const pickedFor = { featureId: "lore_magic", name: "Magical Discoveries" };
		expect(knownSpells).toEqual([
			{ contentId: "Light", isPrepared: true, source: "class", sourceClassId: "bard", usesSlot: false, pickedFor },
			{ contentId: "Bless", isPrepared: false, alwaysPrepared: true, source: "class", sourceClassId: "bard", usesSlot: true, pickedFor },
		]);
	});

	it("offers an added class's skill, without ones already picked or from the background", () => {
		const both = ["fig", "rogue"].map((classId) => ({ classId, level: 1, subclassId: null }));
		const draft = { ...draftOf(both, { "rogue:multiclassSkill:1": { ids: ["Stealth"] } }), skills: ["Insight"] };
		const slot = draftChoices(draft, MIXED).find((s) => s.classId === "rogue")!;
		expect(slot).toMatchObject({ kind: "skills", skillOptions: ["Acrobatics", "Insight", "Stealth"] });
		expect(unavailableIds(draft, slot, MIXED)).toEqual(["Insight", "Stealth"]);
		// The background here grants Stealth, so picking it would add nothing.
		expect(activeChoices(draft, MIXED)).toEqual({});
		// The first class's skills come from its own list, so it has no such choice.
		expect(draftChoices({ ...draft, classes: [both[1]] }, MIXED)).toEqual([]);
	});

	describe("a Bard's instruments", () => {
		/** The same content with instruments, and the Bard's and Monk's tool lines. */
		const TOOLS: BuilderContent = {
			...MIXED,
			classes: [...MIXED.classes, { ...MIXED.classes[0], id: "monk", name: "Monk", progression: "[]", casterType: "NONE" }],
			features: {
				...MIXED.features,
				"bard_core-traits": { ...MIXED.features["rogue_core-traits"], description: "|Tool Proficiencies|Choose 3 Musical Instruments|" },
				"monk_core-traits": { ...MIXED.features["rogue_core-traits"], description: "|Tool Proficiencies|Choose one type of Musical Instrument|" },
			},
			items: [...EQUIPMENT_ITEMS, { ...EQUIPMENT_ITEMS[0], id: "drum", name: "Musical Instrument, Drum", type: "gear" }, { ...EQUIPMENT_ITEMS[0], id: "horn", name: "Musical Instrument, Horn", type: "gear" }],
		};
		const BARD_1 = [{ classId: "bard", level: 1, subclassId: null }];
		const MONK_BARD = [{ classId: "monk", level: 1, subclassId: null }, ...BARD_1];

		it("come before the level choices: three for a first class, one after another class", () => {
			expect(draftChoices(draftOf(BARD_1, {}), TOOLS)[0]).toMatchObject({ kind: "tools", count: 3 });
			expect(draftChoices(draftOf(MONK_BARD, {}), TOOLS).slice(0, 2)).toMatchObject([{ kind: "skills" }, { kind: "tools", count: 1 }]);
		});

		it("are saved as proficiencies, without the items", async () => {
			await finishDraft("c1", draftOf(BARD_1, { "bard:tools:1": { ids: ["drum", "horn", "musical-instrument-lute"] } }), TOOLS);
			const row = jest.mocked(charDb.addCharacterFeature).mock.calls.map(([r]) => r).find((r) => r.name === "Musical Instruments");
			expect(row).toMatchObject({ grantSource: "class", grantedAtLevel: 1, description: "Lute, Drum, Horn" });
			expect(row?.mechanicalEffectsOverride).toEqual(["Lute", "Drum", "Horn"].map((n) => expect.objectContaining({ type: "ProficiencyGrant", category: "tool", options: [`Musical Instrument, ${n}`] })));
			expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].inventory.map((e) => e.itemContentId)).not.toContain("drum");
		});

		it("don't count twice: one picked as the Monk's tool, or no instrument at all, drops out", () => {
			const draft = draftOf(MONK_BARD, { "bard:multiclassTools:1": { ids: ["drum"] } });
			expect(activeChoices(draft, TOOLS)["bard:multiclassTools:1"]).toEqual({ ids: ["drum"] });
			expect(activeChoices({ ...draft, equipmentPicks: { "monk:tool": "drum" } }, TOOLS)["bard:multiclassTools:1"]).toBeUndefined();
			expect(activeChoices(draftOf(MONK_BARD, { "bard:multiclassTools:1": { ids: ["shield"] } }), TOOLS)["bard:multiclassTools:1"]).toBeUndefined();
		});

		it("leave out tools the character has, by hand first, then from features and the background", () => {
			/**
			 * A tool set by hand on the Stats pane.
			 *
			 * @param id - The item.
			 * @param proficiency - The proficiency set.
			 * @returns The entry.
			 */
			const byHand = (id: string, proficiency: "none" | "full") => ({ id, kind: "tool" as const, baseKey: id, name: null, ability: "CHA" as const, proficiency, description: null });
			const given = ["Drum", "Horn"].map((n) => ({ category: "tool" as const, key: `Musical Instrument, ${n}`, level: "full" as const }));
			const background = { ...TOOLS.backgrounds[0], toolProficiencies: '["Smith\'s Tools"]' };
			expect(proficientTools([byHand("horn", "none"), byHand("musical-instrument-lute", "full")], given, background, TOOLS.items)).toEqual(["musical-instrument-lute", "smith-s-tools-20-gp", "drum"]);
			const slot = draftChoices(draftOf(BARD_1, {}), TOOLS)[0];
			expect(withChosenSkills([byHand("horn", "none")], slot, { ids: ["horn"] }, TOOLS.items)).toEqual([{ ...byHand("horn", "none"), proficiency: null }]);
			// The horn carried is another source's; the proficiency is saved by name, so it counts for both.
			const other = { ...byHand("other-horn", "none") };
			expect(withChosenSkills([other], slot, { ids: ["horn"] }, [...TOOLS.items, { ...TOOLS.items[0], id: "other-horn", name: "Musical Instrument, Horn" }])).toEqual([{ ...other, proficiency: null }]);
			// A copy of the check that uses another ability keeps what the player set on it.
			const copy = { ...byHand("horn", "none"), id: "copy-1", ability: "STR" as const, proficiency: "half" as const };
			expect(withChosenSkills([byHand("horn", "none"), copy], slot, { ids: ["horn"] }, TOOLS.items)).toEqual([{ ...byHand("horn", "none"), proficiency: null }, copy]);
		});

		it("are the same tool from another source, with or without a price in the name", () => {
			const priced = { ...TOOLS.items[0], id: "drum-6-gp", name: "Musical Instrument, Drum (6 GP)", type: "gear" };
			const content: BuilderContent = {
				...TOOLS,
				items: [...TOOLS.items, priced],
				// A first class that picks several, so both classes have a tools choice.
				features: { ...TOOLS.features, "monk_core-traits": { ...TOOLS.features["monk_core-traits"], description: "|Tool Proficiencies|Choose 2 Musical Instruments|" } },
			};
			const byHand = { id: "drum-6-gp", kind: "tool" as const, baseKey: "drum-6-gp", name: null, ability: "CHA" as const, proficiency: "full" as const, description: null };
			expect(proficientTools([byHand], [], undefined, content.items)).toEqual(["drum", "drum-6-gp"]);
			const draft = draftOf(MONK_BARD, { "monk:tools:1": { ids: ["drum-6-gp", "horn"] }, "bard:multiclassTools:1": { ids: ["drum"] } });
			const slot = draftChoices(draft, content).find((s) => s.key === "bard:multiclassTools:1")!;
			expect(pickedElsewhere(draft, slot, content)).toEqual(expect.arrayContaining(["drum", "drum-6-gp", "horn"]));
			// The first class keeps its pick; the Bard's drum would add nothing.
			expect(activeChoices(draft, content)).toEqual({ "monk:tools:1": { ids: ["drum-6-gp", "horn"] } });
		});
	});

	it("counts what a level 20 feature adds to the scores, in the builder, on the finished character and in Level up", async () => {
		const top: BuilderContent = {
			...MIXED,
			classes: MIXED.classes.map((c) => (c.id === "fig" ? { ...c, progression: '[{"level":20,"featureId":"fig_primal-champion"}]' } : c)),
			features: { ...MIXED.features, "fig_primal-champion": { ...MIXED.features["rogue_core-traits"], id: "fig_primal-champion", name: "Primal Champion", description: "Your Strength and Constitution scores increase by 4, to a maximum of 25." } },
		};
		/**
		 * A Fighter's draft with no choices made.
		 *
		 * @param level - The level.
		 * @returns The draft.
		 */
		const at = (level: number) => draftOf([{ classId: "fig", level, subclassId: null }], {});
		// Strength 15 and Constitution 13, with the background's 2 and 1.
		expect(draftScores(at(19), top)).toMatchObject({ STR: 17, CON: 14 });
		expect(draftScores(at(20), top)).toMatchObject({ STR: 21, CON: 18 });
		expect(reviewRows(at(20), top).find((r) => r.label === "Abilities")?.value).toContain("Str 21");
		await finishDraft("c1", at(20), top);
		// The d8's 8, 19 levels of 5, and 4 a level for Constitution 18: full hit points on the sheet.
		expect(jest.mocked(charDb.saveCharacterState).mock.calls[0][1].currentHp).toBe(8 + 19 * 5 + 20 * 4);
		// The sheet adds the increase itself, so the saved scores don't have it.
		expect(jest.mocked(charDb.updateCharacterIdentity).mock.calls[0][1].baseAbilityScores).toMatchObject({ STR: 15, CON: 13 });
		const owner = { raceId: null, subraceId: null, backgroundId: null };
		/**
		 * The scores after the next Fighter level.
		 *
		 * @param level - The level before it.
		 * @param own - The character's own feature rows.
		 * @param choices - What was picked for the level.
		 * @returns The scores.
		 */
		const next = (level: number, own: CharacterFeature[] = [], choices: Parameters<typeof levelUpScores>[7] = []) =>
			levelUpScores(base, {}, NO_GEAR, owner, own, [{ classId: "fig", subclassId: null, level }], "fig", choices, top);
		const base = { STR: 20, DEX: 10, CON: 12, INT: 10, WIS: 10, CHA: 10 };
		expect(next(18)).toEqual(base);
		expect(next(19)).toEqual({ ...base, STR: 24, CON: 16 });
		// Constitution is 16 already and can't go past it that way, so 2 picked points are used up by the maximum.
		const hardy = { name: "Hardy", grantSource: "manual", description: "Your Constitution score increases by 4, to a maximum of 16." } as CharacterFeature;
		const slot = { key: "fig:asi:4", kind: "asi" as const, classId: "fig", level: 4, count: 1, featureId: null };
		expect(next(3, [hardy], [{ slot, value: { scores: { CON: 2 } } }]).CON).toBe(16);
	});

	it("checks a feat's requirement with the levels and scores of that point", () => {
		const draft = draftOf([{ classId: "fig", level: 4, subclassId: null }], { "fig:asi:4": { featId: "grappler" } });
		const slot = draftChoices(draft, MIXED).find((s) => s.kind === "asi")!;
		const weak = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
		expect(draftFeatBlocks(draft, slot, weak, MIXED)).toEqual({ grappler: "Needs Strength or Dexterity 13" });
		expect(draftFeatBlocks(draft, slot, { ...weak, STR: 13 }, MIXED)).toEqual({});
		// Strength is 17 (15 and the background's 2). Swapped with Intelligence's 8, it no longer qualifies.
		expect(activeChoices(draft, MIXED)["fig:asi:4"]).toEqual({ featId: "grappler" });
		expect(activeChoices({ ...draft, assigned: { INT: 0, CHA: 1, CON: 2, WIS: 3, DEX: 4, STR: 5 } }, MIXED)["fig:asi:4"]).toBeUndefined();
	});

	it("clears a hand-set lower proficiency from a skill just picked, and nothing else", () => {
		const slot = { key: "k", kind: "skills" as const, classId: "bard", level: 3, count: 3, featureId: null };
		const base = { kind: "skill" as const, name: null, description: null };
		const entries = [
			{ ...base, id: "arcana", baseKey: "arcana", ability: "WIS" as const, proficiency: "none" as const },
			{ ...base, id: "stealth", baseKey: "stealth", ability: "DEX" as const, proficiency: "half" as const },
			{ ...base, id: "history", baseKey: "history", ability: "INT" as const, proficiency: "none" as const },
		];
		expect(withChosenSkills(entries, slot, { ids: ["Arcana", "Stealth"] }, [])).toEqual([{ ...entries[0], proficiency: null }, { ...entries[1], proficiency: null }, entries[2]]);
		expect(withChosenSkills(entries, slot, { ids: ["Insight"] }, [])).toBe(entries);
		expect(withChosenSkills(entries, { ...slot, kind: "spells" }, { ids: ["Arcana"] }, [])).toBe(entries);
	});

	it("tells which skills a character has, by hand first", () => {
		/**
		 * A skill entry.
		 *
		 * @param id - The skill.
		 * @param proficiency - Set by hand, or null.
		 * @returns The entry.
		 */
		const entry = (id: string, proficiency: "none" | "full" | null) => ({ id, kind: "skill" as const, baseKey: id, name: null, ability: "DEX" as const, proficiency, description: null });
		const given = [
			{ category: "skill" as const, key: "stealth", level: "full" as const },
			{ category: "skill" as const, key: "arcana", level: "half" as const },
			{ category: "skill" as const, key: "history", level: "full" as const },
		];
		expect(proficientSkills([entry("history", "none"), entry("insight", "full"), entry("stealth", null)], given)).toEqual(["Insight", "Stealth"]);
	});

	it("leaves the spell list alone for a choice that isn't about spells", () => {
		const slot = { key: "k", kind: "skills" as const, classId: "bard", level: 3, count: 1, featureId: null };
		expect(withChosenSpells([], slot, { ids: ["Arcana"] }, MIXED)).toEqual([]);
	});
});
