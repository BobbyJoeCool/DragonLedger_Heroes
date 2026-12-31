/** Unit tests for matching an imported character to the compendium. */

import { spellSourceKey } from "../../engine/spellEffects";
import { answersAgain, applyFixes, candidates, changeFix, checkRows, completeHpRolls, findUnmatched, dropCovered, fixProblem, keepSkills, matchNames, plainName, suggestFixes } from "../../data/import/match";
import { nameId, type Catalog } from "../../data/import/types";
import { CATALOG, bundle, state } from "../helpers/importFixtures";

/**
 * A class row.
 *
 * @param classId - The class.
 * @param subclassId - Its subclass, or null.
 * @param order - Its place.
 * @returns The row.
 */
const cls = (classId: string, subclassId: string | null = null, order = 0) => ({ id: classId, characterId: "", classId, subclassId, level: 3, order });

/** An item that isn't in the compendium. */
const pack = { id: "i1", itemContentId: "other_explorers-pack", quantity: 1, equipped: false, attuned: false };

it("finds nothing to fix when everything exists here, custom items included", () => {
	const b = bundle({ state: state({ inventory: [{ ...pack, itemContentId: "custom", customName: "Lucky Coin", custom: { type: "Gear", weight: 0, costCp: 0, description: null } }] }) });
	expect(findUnmatched([b], CATALOG)).toEqual([]);
	expect(fixProblem([b], [], {})).toBeNull();
	expect(applyFixes(b, {}, CATALOG)).toEqual(b);
});

it("lists each missing id once, classes first, over every character", () => {
	const b = bundle({ state: state({ inventory: [pack, { ...pack, id: "i2" }] }) }, { classes: [cls("x_knight")] });
	expect(findUnmatched([b, b], CATALOG).map((u) => [u.key, u.name])).toEqual([
		["class:x_knight", "Knight"],
		["item:other_explorers-pack", "Explorers Pack"],
	]);
});

it("ignores case, accents and punctuation in names", () => {
	expect(plainName("Explorer’s Pack")).toBe(plainName("EXPLORERS PACK"));
	expect(plainName("Émile")).toBe("emile");
});

it("suggests the closest name, and nothing when no name is close", () => {
	const b = bundle({ state: state({ inventory: [pack, { ...pack, id: "i2", itemContentId: "x_lucky-coin" }] }) });
	expect(suggestFixes([b], CATALOG)).toEqual({ "item:other_explorers-pack": "srd_explorers-pack", "item:x_lucky-coin": null });
});

it("offers only the matched class's subclasses", () => {
	const b = bundle({}, { classes: [cls("x_wizard", "x_evocation")] });
	const [klass, sub] = findUnmatched([b], CATALOG);
	const fixes = suggestFixes([b], CATALOG);
	expect(fixes[klass.key]).toBe("srd_wizard");
	expect(candidates(sub, CATALOG, fixes).map((c) => c.id)).toEqual(["srd_evoker"]);
	expect(candidates(sub, CATALOG, { [klass.key]: null })).toEqual([]);
});

it("needs every class matched, and to different classes", () => {
	const b = bundle({}, { classes: [cls("x_knight"), cls("srd_wizard", null, 1)] });
	const items = findUnmatched([b], CATALOG);
	expect(fixProblem([b], items, { "class:x_knight": null })).toContain("Knight");
	expect(fixProblem([b], items, { "class:x_knight": "srd_wizard" })).toContain("same class");
	expect(fixProblem([b], items, { "class:x_knight": "srd_paladin" })).toBeNull();
});

it("moves everything tied to a class to its match, and drops a subclass of the old class", () => {
	const b = bundle(
		{
			hpRolls: [{ id: "h", characterId: "", classId: "x_knight", characterLevel: 1, method: "max", rollValue: 10, conModifierSnapshot: 2 }],
			state: state({ knownSpells: [{ contentId: "srd_bless", isPrepared: true, source: "class", sourceClassId: "x_knight", usesSlot: true }] }),
			// The Knight picks from every spell. The other lists are the Knight's, and one of a class
			// only another character in the file has (the answers cover every character).
			settings: { spellLists: { x_knight: "all", srd_wizard: "x_knight", srd_bard: "x_seer" }, openChoices: [{ slot: { key: "x_knight:asi:4", kind: "asi", classId: "x_knight", level: 4, count: 1, featureId: null }, characterLevel: 5 }] },
		},
		{ classes: [cls("x_knight", "srd_evoker")] },
	);
	const out = applyFixes(b, { "class:x_knight": "srd_paladin", "class:x_seer": "srd_wizard" }, CATALOG);
	expect(out.character.classes[0]).toMatchObject({ classId: "srd_paladin", subclassId: null });
	expect(out.hpRolls[0].classId).toBe("srd_paladin");
	expect(out.state.knownSpells[0].sourceClassId).toBe("srd_paladin");
	expect(out.settings.spellLists).toEqual({ srd_paladin: "all", srd_wizard: "srd_paladin", srd_bard: "srd_wizard" });
	expect(out.settings.openChoices).toEqual([{ slot: { key: "srd_paladin:asi:4", kind: "asi", classId: "srd_paladin", level: 4, count: 1, featureId: null }, characterLevel: 5 }]);
	// The bundle given is left alone, so going back a step starts from the file again.
	expect(b.character.classes[0].classId).toBe("x_knight");
});

it("moves what was picked for a class's level along with the class", () => {
	const pick = { id: "f", name: "Ability Score Improvement", grantSource: "class", chosenOptions: { slotKey: "x_knight:asi:4", via: null, summary: "+2 Strength" } } as never;
	const b = bundle({ features: [pick] }, { classes: [cls("x_knight")] });
	expect(applyFixes(b, { "class:x_knight": "srd_paladin" }, CATALOG).features[0].chosenOptions).toEqual({ slotKey: "srd_paladin:asi:4", via: null, summary: "+2 Strength" });
});

it("keeps effects of a pick switched off when its class is matched to another one", () => {
	const featureOverrides = { srd_asi: { effectsOff: ["score:STR@x_knight:asi:4", "score:DEX@srd_wizard:asi:4", "speed:walk#2"] }, srd_tough: { switchedOff: true } };
	const b = bundle({ settings: { featureOverrides } }, { classes: [cls("x_knight"), cls("srd_wizard", null, 1)] });
	expect(applyFixes(b, { "class:x_knight": "srd_paladin" }, CATALOG).settings.featureOverrides).toEqual({
		srd_asi: { effectsOff: ["score:STR@srd_paladin:asi:4", "score:DEX@srd_wizard:asi:4", "speed:walk#2"] },
		srd_tough: { switchedOff: true },
	});
});

it("drops a choice left for later that a subclass gave, when that subclass doesn't come along", () => {
	const left = [
		{ slot: { key: "x_wizard:asi:4", kind: "asi", classId: "x_wizard", level: 4, count: 1, featureId: "x_asi" }, characterLevel: 4 },
		{ slot: { key: "x_wizard:spellbook:3:x_savant", kind: "spellbook", classId: "x_wizard", level: 3, count: 2, featureId: "x_savant", title: "Savant" }, characterLevel: 3 },
	] as never;
	const b = bundle({ settings: { openChoices: left } }, { classes: [cls("x_wizard", "x_evoker")] });
	/**
	 * The keys of the choices left after matching.
	 *
	 * @param subclassId - The subclass's match, or null.
	 * @returns The keys.
	 */
	const keys = (subclassId: string | null) => (applyFixes(b, { "class:x_wizard": "srd_wizard", "subclass:x_evoker@x_wizard": subclassId }, CATALOG).settings.openChoices as { slot: { key: string } }[] | undefined ?? []).map((c) => c.slot.key);
	expect(findUnmatched([b], CATALOG).map((u) => u.key)).toContain("subclass:x_evoker@x_wizard");
	expect(keys(null)).toEqual(["srd_wizard:asi:4"]);
	expect(keys("srd_evoker")).toEqual(["srd_wizard:asi:4", "srd_wizard:spellbook:3:x_savant"]);
});

it("keeps the player's answers when the file is checked again, except for things that are here now", () => {
	const coin = { ...pack, id: "i2", itemContentId: "x_lucky-coin" };
	const b = bundle({ state: state({ inventory: [pack, coin] }) });
	const [first, second] = ["item:other_explorers-pack", "item:x_lucky-coin"];
	// Picked by hand: no match for the pack, although one is suggested, and a rope for the coin.
	const picked = { [first]: null, [second]: "srd_rope" };
	expect(answersAgain([b], CATALOG, picked)).toEqual(picked);
	expect(answersAgain([b], CATALOG, {})).toEqual(suggestFixes([b], CATALOG));
	const more = { ...CATALOG, item: [...CATALOG.item, { id: "x_lucky-coin", name: "Lucky Coin" }] } as typeof CATALOG;
	expect(answersAgain([b], more, picked)).toEqual({ [first]: null });
	// An answer that isn't in the compendium any more is suggested anew.
	expect(answersAgain([b], CATALOG, { [second]: "gone" })).toEqual(suggestFixes([b], CATALOG));
});

it("asks about a subclass again when its class arrived too, so the one picked for the class's match doesn't fit", () => {
	const b = bundle({}, { classes: [cls("x_knight", "x_order")] });
	const picked = { "class:x_knight": "srd_paladin", "subclass:x_order@x_knight": "srd_devotion" };
	expect(answersAgain([b], CATALOG, picked)).toEqual(picked);
	const knight = { ...CATALOG, class: [...CATALOG.class, { id: "x_knight", name: "Knight", hitDie: 10 }] };
	expect(answersAgain([b], knight, picked)).toEqual({ "subclass:x_order@x_knight": null });
	// With both here there is nothing left to answer.
	expect(answersAgain([b], { ...knight, subclass: [...CATALOG.subclass, { id: "x_order", name: "Order", classId: "x_knight" }] }, picked)).toEqual({});
});

it("moves a feature's switches and uses to the picks made for it when the matched class doesn't have the feature", () => {
	/**
	 * A pick made for a class feature.
	 *
	 * @param id - The row.
	 * @param featureId - The feature it was made for.
	 * @returns The row.
	 */
	const pick = (id: string, featureId: string) => ({ id, characterId: "", grantSource: "class" as const, sourceContentId: featureId, grantedById: featureId, grantedAtLevel: 4, isAutomatic: false, chosenOptions: { slotKey: `x_knight:feat:4:${id}` }, mechanicalEffectsOverride: null, snapshot: { name: "Ability Score Improvement", text: null, mechanicalEffects: null }, name: "Ability Score Improvement", description: null });
	const gives: Catalog = { ...CATALOG, class: [{ id: "srd_paladin", name: "Paladin", features: [{ id: "f_shared", name: "Shared", level: 1 }] }] };
	const b = bundle(
		{
			features: [pick("p1", "x_asi"), pick("p2", "f_shared")],
			settings: { featureOverrides: { x_asi: { switchedOff: true }, f_shared: { hidden: true }, other: { pinned: true } } },
			state: state({ classResources: { "feature:x_asi": { current: 1, max: 2 }, "feature:f_shared": { current: 0, max: 1 } } }),
		},
		{ classes: [cls("x_knight")] },
	);
	const fixes = { "class:x_knight": "srd_paladin" };
	const out = applyFixes(b, fixes, gives);
	expect(out.settings.featureOverrides).toEqual({ "saved:p1": { switchedOff: true }, f_shared: { hidden: true }, other: { pinned: true } });
	expect(out.state.classResources).toEqual({ "feature:saved:p1": { current: 1, max: 2 }, "feature:f_shared": { current: 0, max: 1 } });
	// Everything stays where it was when the class is here itself, or when its features weren't read.
	for (const kept of [applyFixes(b, {}, { ...gives, class: [{ id: "x_knight", name: "Knight", features: [] }] }), applyFixes(b, fixes, CATALOG)]) {
		expect(kept.settings.featureOverrides).toEqual(b.settings.featureOverrides);
		expect(kept.state.classResources).toEqual(b.state.classResources);
	}
});

it("moves numbers set by hand along with the class and the tool they belong to", () => {
	const kit = { id: "i2", itemContentId: "x_kit", quantity: 1, equipped: false, attuned: false };
	const numberOverrides = { armorClass: 18, "spellDc:x_knight": 15, "prepared:srd_wizard": 9, "skill:x_kit": 7, "skill:stealth": 4, "hit:i2": 3 };
	const b = bundle({ state: state({ numberOverrides, inventory: [kit] }) }, { classes: [cls("x_knight")] });
	const out = applyFixes(b, { "class:x_knight": "srd_paladin", "item:x_kit": "srd_rope" }, CATALOG);
	expect(out.state.numberOverrides).toEqual({ armorClass: 18, "spellDc:srd_paladin": 15, "prepared:srd_wizard": 9, "skill:srd_rope": 7, "skill:stealth": 4, "hit:i2": 3 });
});

it("follows active spells to their match, asks about unknown ones, and leaves out ones without a match", () => {
	/**
	 * Builds an active spell cast by someone else.
	 *
	 * @param id - The spell's id in the file, also used for the entry.
	 * @param name - Its name.
	 * @returns The entry.
	 */
	const spell = (id: string, name: string) => ({ id, spellId: id, name, castBy: "other" as const, timeLeft: null });
	const b = bundle({ state: state({ activeSpells: [spell("x_blessing", "Blessing"), spell("x_hex", "Hex"), spell("srd_shield", "Shield")] }) });
	expect(findUnmatched([b], CATALOG).map((u) => u.id)).toEqual(["x_blessing", "x_hex"]);
	const out = applyFixes(b, { "spell:x_blessing": "srd_bless", "spell:x_hex": null }, CATALOG);
	expect(out.state.activeSpells).toMatchObject([{ id: "x_blessing", spellId: "srd_bless", name: "Bless" }, { spellId: "srd_shield" }]);
	// The switches are kept by entry, and the entry keeps its id.
	const settings = { featureOverrides: { [spellSourceKey("x_blessing")]: { switchedOff: true } } };
	const kept = applyFixes({ ...b, settings }, { "spell:x_blessing": "srd_bless", "spell:x_hex": null }, CATALOG);
	expect(kept.settings.featureOverrides?.[spellSourceKey(kept.state.activeSpells[0].id)]).toEqual({ switchedOff: true });
});

it("without a match, keeps items and tools as custom, blanks species and background, and leaves out the rest", () => {
	const b = bundle(
		{
			state: state({
				inventory: [{ ...pack, quantity: 3 }],
				knownSpells: [{ contentId: "x_hex", isPrepared: true, source: "class", usesSlot: true }],
				conditions: [{ conditionContentId: "x_dazed" }, { conditionContentId: "srd_prone" }],
				skillEntries: [{ id: "x_lute", kind: "tool", baseKey: "x_lute", name: null, ability: "CHA", proficiency: "full", description: null }],
				quickAccessPins: [{ id: "p", pinType: "spell", referenceId: "x_hex", label: "Hex", subtitle: null }],
				combat: { ...state().combat, concentration: { spellId: "x_hex", name: "Hex" } },
				activeTransformId: "form",
				transformTempHp: 5,
			}),
			companions: [{ id: "k", characterId: "", contentMonsterId: "x_drake", customName: null, source: "", currentHp: 1, maxHpOverride: null, conditions: [], isActive: true }],
			transforms: [{ id: "form", characterId: "", contentMonsterId: "x_drake", source: "wildShape" }],
		},
		{ raceId: "x_half-orc", backgroundId: "x_pirate" },
	);
	const none = Object.fromEntries(findUnmatched([b], CATALOG).map((u) => [u.key, null]));
	const out = applyFixes(b, none, CATALOG);
	expect(out.character).toMatchObject({ raceId: null, backgroundId: null });
	expect(out.state.inventory[0]).toMatchObject({ itemContentId: "custom", customName: "Explorers Pack", quantity: 3, custom: { type: "Gear" } });
	expect(out.state.skillEntries[0]).toMatchObject({ kind: "custom", baseKey: null, name: "Lute", proficiency: "full" });
	expect(out.state).toMatchObject({ knownSpells: [], quickAccessPins: [], activeTransformId: null, transformTempHp: null, conditions: [{ conditionContentId: "srd_prone" }] });
	expect(out.state.combat.concentration).toBeNull();
	expect(out.companions).toEqual([]);
	expect(out.transforms).toEqual([]);
	expect(findUnmatched([out], CATALOG)).toEqual([]);
});

it("lists a spell once when two are matched to the same one", () => {
	const spell = { isPrepared: true, source: "class" as const, sourceClassId: "srd_paladin", usesSlot: true };
	const b = bundle({ state: state({ knownSpells: [{ ...spell, contentId: "srd_bless" }, { ...spell, contentId: "x_blessing" }] }) });
	expect(applyFixes(b, { "spell:x_blessing": "srd_bless" }, CATALOG).state.knownSpells).toHaveLength(1);
});

it("counts what matched for the checklist", () => {
	const b = bundle({ state: state({ inventory: [pack, { ...pack, id: "i2", itemContentId: "srd_rope" }] }) });
	const rows = Object.fromEntries(checkRows([b], findUnmatched([b], CATALOG), 4).map((r) => [r.key, r.value]));
	expect(rows).toEqual({ core: "all", skills: "0", spells: "0 / 0", items: "1 / 2", features: "4", notes: "0" });
});

it("asks about a known subclass when its class is matched to another one, and again when the class changes", () => {
	const b = bundle({}, { classes: [cls("x_knight", "srd_evoker")] });
	const [klass] = findUnmatched([b], CATALOG);
	const asPaladin = changeFix([b], CATALOG, suggestFixes([b], CATALOG), klass, "srd_paladin");
	expect(findUnmatched([b], CATALOG, asPaladin).map((u) => [u.key, u.name])).toEqual([["class:x_knight", "Knight"], ["subclass:srd_evoker@x_knight", "Evoker"]]);
	expect(asPaladin["subclass:srd_evoker@x_knight"]).toBeNull();
	const picked = { ...asPaladin, "subclass:srd_evoker@x_knight": "srd_devotion" };
	expect(applyFixes(b, picked, CATALOG).character.classes[0]).toMatchObject({ classId: "srd_paladin", subclassId: "srd_devotion" });
	const asWizard = changeFix([b], CATALOG, picked, klass, "srd_wizard");
	expect(findUnmatched([b], CATALOG, asWizard).map((u) => u.key)).toEqual(["class:x_knight"]);
	expect(applyFixes(b, asWizard, CATALOG).character.classes[0].subclassId).toBe("srd_evoker");
});

it("empties a container that isn't one after matching, and keeps the contents of one that is", () => {
	const b = bundle({ state: state({ inventory: [{ ...pack, id: "bag", itemContentId: "x_sack" }, { ...pack, id: "in", itemContentId: "srd_rope", containerId: "bag" }] }) });
	const inside = (id: string | null) => applyFixes(b, { "item:x_sack": id }, CATALOG).state.inventory[1].containerId;
	expect(inside(null)).toBeUndefined();
	expect(inside("srd_rope")).toBeUndefined();
	expect(inside("srd_backpack")).toBe("bag");
});

it("asks about a concentration spell that has left the spellbook", () => {
	const b = bundle({ state: state({ combat: { ...state().combat, concentration: { spellId: "x_hex", name: "Hex" } } }) });
	expect(findUnmatched([b], CATALOG).map((u) => [u.key, u.name])).toEqual([["spell:x_hex", "Hex"]]);
	expect(applyFixes(b, { "spell:x_hex": null }, CATALOG).state.combat.concentration).toBeNull();
	expect(applyFixes(b, { "spell:x_hex": "srd_bless" }, CATALOG).state.combat.concentration?.spellId).toBe("srd_bless");
});

describe("completeHpRolls", () => {
	const classes = [{ classId: "srd_paladin", level: 2 }, { classId: "srd_wizard", level: 1 }];
	const dice = new Map([["srd_paladin", 10], ["srd_wizard", 6]]);
	const roll = (classId: string, characterLevel: number, rollValue: number) => ({ id: "", characterId: "", classId, characterLevel, method: "rolled" as const, rollValue, conModifierSnapshot: 2 });

	it("leaves a complete record alone, whatever order its levels were taken in", () => {
		const full = [roll("srd_paladin", 1, 10), roll("srd_wizard", 2, 5), roll("srd_paladin", 3, 9)];
		expect(completeHpRolls(full, classes, dice)).toEqual(full);
	});

	it("fills in missing levels with the fixed value, and level 1 with the die's maximum", () => {
		expect(completeHpRolls([], classes, dice).map((r) => [r.classId, r.characterLevel, r.rollValue])).toEqual([["srd_paladin", 1, 10], ["srd_paladin", 2, 6], ["srd_wizard", 3, 4]]);
		expect(completeHpRolls([roll("srd_wizard", 2, 5)], classes, dice).map((r) => [r.classId, r.rollValue])).toEqual([["srd_paladin", 10], ["srd_wizard", 5], ["srd_paladin", 6]]);
	});

	it("drops repeats and records past the character's level", () => {
		const extra = [roll("srd_paladin", 1, 10), roll("srd_paladin", 1, 9), roll("srd_paladin", 2, 8), roll("srd_paladin", 3, 7), roll("srd_wizard", 9, 6)];
		expect(completeHpRolls(extra, classes, dice).map((r) => r.rollValue)).toEqual([10, 8, 4]);
	});
});

it("offers only tools for a tool, even when it's in the inventory too", () => {
	const lute = { id: "x_lute", kind: "tool" as const, baseKey: "x_lute", name: null, ability: "CHA" as const, proficiency: "full" as const, description: null };
	const b = bundle({ state: state({ inventory: [{ ...pack, itemContentId: "x_lute" }], skillEntries: [lute] }) });
	const [item] = findUnmatched([b], CATALOG);
	expect(candidates(item, CATALOG, {}).map((c) => c.id)).toEqual(["srd_lyre"]);
	expect(applyFixes(b, { [item.key]: "srd_lyre" }, CATALOG).state.skillEntries[0]).toMatchObject({ id: "srd_lyre", baseKey: "srd_lyre", kind: "tool" });
});

it("renames concentration and pins with the spell they're matched to", () => {
	const b = bundle({ state: state({ quickAccessPins: [{ id: "p", pinType: "spell", referenceId: "x_hex", label: "Hex", subtitle: null }], combat: { ...state().combat, concentration: { spellId: "x_hex", name: "Hex" } } }) });
	const out = applyFixes(b, { "spell:x_hex": "srd_bless" }, CATALOG).state;
	expect(out.combat.concentration).toEqual({ spellId: "srd_bless", name: "Bless" });
	expect(out.quickAccessPins[0]).toMatchObject({ referenceId: "srd_bless", label: "Bless" });
});

it("keeps a subclass answer to the class it was given for", () => {
	// Same subclass id: it fits the Wizard, but not the Knight, who becomes a Paladin.
	const knight = bundle({}, { classes: [cls("x_knight", "srd_evoker")] });
	const wizard = bundle({}, { classes: [cls("srd_wizard", "srd_evoker")] });
	const both = [knight, wizard];
	const [klass] = findUnmatched(both, CATALOG);
	const fixes = { ...changeFix(both, CATALOG, suggestFixes(both, CATALOG), klass, "srd_paladin"), "subclass:srd_evoker@x_knight": "srd_devotion" };
	expect(findUnmatched(both, CATALOG, fixes).map((u) => u.key)).toEqual(["class:x_knight", "subclass:srd_evoker@x_knight"]);
	expect(both.map((b) => applyFixes(b, fixes, CATALOG).character.classes[0])).toMatchObject([
		{ classId: "srd_paladin", subclassId: "srd_devotion" },
		{ classId: "srd_wizard", subclassId: "srd_evoker" },
	]);
});

it("keeps a spell's own prepared mark when another spell is matched to it", () => {
	const spell = { source: "class" as const, sourceClassId: "srd_paladin", usesSlot: true };
	const b = bundle({ state: state({ knownSpells: [{ ...spell, contentId: "x_blessing", isPrepared: false }, { ...spell, contentId: "srd_bless", isPrepared: true }] }) });
	expect(applyFixes(b, { "spell:x_blessing": "srd_bless" }, CATALOG).state.knownSpells).toEqual([{ ...spell, contentId: "srd_bless", isPrepared: true }]);
});

it("compares subclasses without the words most of them share", () => {
	const lore: Catalog = { ...CATALOG, class: [{ id: "srd_bard", name: "Bard" }], subclass: [{ id: "srd_lore", name: "College of Lore", classId: "srd_bard" }, { id: "srd_hand", name: "Warrior of the Open Hand", classId: "srd_bard" }] };
	/**
	 * What's suggested for a Bard subclass.
	 *
	 * @param name - The subclass's name in the file.
	 * @returns The suggested id, or null.
	 */
	const suggested = (name: string) => {
		const b = bundle({}, { classes: [cls("srd_bard", nameId(name))] });
		return suggestFixes([b], lore)[`subclass:${nameId(name)}@srd_bard`];
	};
	expect(suggested("College of Swords")).toBeNull();
	expect(suggested("Way of the Open Hand")).toBe("srd_hand");
});

it("moves Weapon Mastery picks along with a weapon matched to another one", () => {
	const feature = { id: "f", characterId: "", grantSource: "class" as const, sourceContentId: null, grantedById: null, grantedAtLevel: 1, isAutomatic: false, chosenOptions: { slotKey: "s", weaponIds: ["x_cord", "srd_lyre", "x_gone"] }, mechanicalEffectsOverride: null, snapshot: null, name: "Weapon Mastery", description: null };
	const out = applyFixes(bundle({ features: [feature] }), { "item:x_cord": "srd_rope", "item:x_gone": null }, CATALOG);
	expect(out.features[0].chosenOptions).toEqual({ slotKey: "s", weaponIds: ["srd_rope", "srd_lyre", "x_gone"] });
});

it("gives entries known only by name the ids of the ones with exactly that name", () => {
	const spell = { isPrepared: true, source: "class" as const, sourceClassId: nameId("Paladin"), usesSlot: true };
	const custom = { type: "Gear", weight: 1, costCp: 0, description: "From the file" };
	const b = bundle(
		{
			state: state({
				knownSpells: [{ ...spell, contentId: nameId("BLESS*") }, { ...spell, contentId: nameId("Hex") }],
				inventory: [
					{ ...pack, itemContentId: nameId("Explorer's Pack"), customName: "Explorer's Pack", custom },
					{ ...pack, id: "i2", itemContentId: nameId("Bone/Dice"), customName: "Bone/Dice", custom },
				],
			}),
			hpRolls: [{ ...bundle().hpRolls[0], classId: nameId("Paladin") }],
		},
		{ raceId: nameId("Dwarf"), backgroundId: null, classes: [cls(nameId("Paladin"), nameId("Oath of Devotion"))] },
	);
	const out = matchNames(b, CATALOG);
	expect(out.character).toMatchObject({ raceId: "srd_dwarf", backgroundId: null, classes: [{ classId: "srd_paladin", subclassId: "srd_devotion" }] });
	expect(out.hpRolls[0].classId).toBe("srd_paladin");
	expect(out.state.knownSpells.map((k) => [k.contentId, k.sourceClassId])).toEqual([["srd_bless", "srd_paladin"], [nameId("Hex"), "srd_paladin"]]);
	expect(out.state.inventory[0]).toEqual({ ...pack, itemContentId: "srd_explorers-pack" });
	// A whole name is shown, even one with the marks that split an id.
	expect(findUnmatched([out], CATALOG).map((u) => u.name)).toEqual(["Hex", "Bone/Dice"]);
	const none = applyFixes(out, suggestFixes([out], CATALOG), CATALOG);
	expect(none.state.inventory[1]).toMatchObject({ itemContentId: "custom", customName: "Bone/Dice", custom });
	// Matched by hand, it uses the compendium's details.
	expect(applyFixes(out, { [`item:${nameId("Bone/Dice")}`]: "srd_rope" }, CATALOG).state.inventory[1].custom).toBeUndefined();
});

it("leaves out features the matched content gives, up to the character's level, and moves their uses and bonuses", () => {
	const gives: Catalog = {
		...CATALOG,
		class: [{ id: "srd_paladin", name: "Paladin", features: [{ id: "f_lay", name: "Lay On Hands", level: 1 }, { id: "f_extra", name: "Extra Attack", level: 5 }] }],
		subclass: [{ id: "srd_devotion", name: "Oath of Devotion", classId: "srd_paladin", features: [{ id: "f_weapon", name: "Sacred Weapon", level: 1 }] }],
		species: [{ id: "srd_dwarf", name: "Dwarf", features: [{ id: "f_dark", name: "Darkvision", level: 1 }] }],
		background: [],
	};
	const effect = { type: "FlatBonus" as const, id: "e", target: "maxHp" as const, amount: 2 };
	/**
	 * A custom feature.
	 *
	 * @param name - Its name, also its id.
	 * @param bonus - It has a bonus of its own.
	 * @returns The row.
	 */
	const feature = (name: string, bonus = false) => ({ id: name, characterId: "", grantSource: "manual" as const, sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: bonus ? [effect] : null, snapshot: null, name, description: null });
	const names = ["Lay on Hands", "Extra Attack", "Sacred Weapon (Oath of Devotion)", "Sacred Oath: Oath of Devotion", "Feature: Devotion", "Darkvision", "Superior Darkvision", "Dwarven Armor"];
	const uses = (name: string) => ({ uses: { name, max: 5, resetOn: "longRest" as const } });
	const b = bundle(
		{
			features: [...names.map((n) => feature(n)), feature("Sacred Weapon!", true)],
			settings: { levelUpHp: "roll", featureOverrides: { "custom:Lay on Hands": uses("Lay on Hands"), "custom:Dwarven Armor": uses("Dwarven Armor") } },
			state: state({ classResources: { "feature:custom:Lay on Hands": { current: 5, max: 5 }, "feature:custom:Dwarven Armor": { current: 1, max: 5 } } }),
		},
		{ classes: [cls("srd_paladin", "srd_devotion")] },
	);
	const out = dropCovered(b, gives);
	expect(out.features.map((f) => f.name)).toEqual(["Extra Attack", "Feature: Devotion", "Superior Darkvision", "Dwarven Armor", "Sacred Weapon!"]);
	// Points at the matched feature, so the list doesn't show it twice, but keeps its bonus.
	expect(out.features[4]).toMatchObject({ grantSource: "class", sourceContentId: "f_weapon", mechanicalEffectsOverride: [effect] });
	expect(out.settings).toEqual({ levelUpHp: "roll", featureOverrides: { f_lay: uses("Lay on Hands"), "custom:Dwarven Armor": uses("Dwarven Armor") } });
	expect(out.state.classResources).toEqual({ "feature:f_lay": { current: 5, max: 5 }, "feature:custom:Dwarven Armor": { current: 1, max: 5 } });
	// With nothing matched, everything stays.
	expect(dropCovered(b, CATALOG).features).toHaveLength(names.length);
});

it("keeps a feature whose brackets hold the player's choice, and leaves out one where they're only a note", () => {
	const names = ["Fighting Style", "Extra Attack", "Bardic Inspiration", "Deft Explorer", "Multiattack", "Prey", "Draconic Ancestry"];
	const gives: Catalog = { ...CATALOG, class: [{ id: "srd_paladin", name: "Paladin", features: names.map((name) => ({ id: name, name, level: 1 })) }] };
	/**
	 * A custom feature of the class.
	 *
	 * @param name - Its name, also its id.
	 * @returns The row.
	 */
	const feature = (name: string) => ({ id: name, characterId: "", grantSource: "manual" as const, sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: { customSource: "Paladin" }, mechanicalEffectsOverride: null, snapshot: null, name, description: null });
	const b = bundle({
		features: ["Fighting Style (Dueling)", "Extra Attack (Paladin)", "Bardic Inspiration (d8)", "Deft Explorer (replaces the Natural Explorer feature)", "Ranger Conclave: Hunter", "Prey (Hunter Conclave)", "Multiattack (Brute (UA))", "Draconic Ancestry (Red)", "Draconic Ancestry: Red", "Draconic Ancestory"].map(feature),
	});
	expect(dropCovered(b, gives).features.map((f) => f.name)).toEqual(["Fighting Style (Dueling)", "Ranger Conclave: Hunter", "Multiattack (Brute (UA))", "Draconic Ancestry (Red)", "Draconic Ancestry: Red"]);
});

it("sets the skills a matched background would add to not proficient", () => {
	const gives: Catalog = { ...CATALOG, background: [{ id: "srd_soldier", name: "Soldier", skills: ["stealth", "sleightOfHand"] }] };
	const stealth = { id: "stealth", kind: "skill" as const, baseKey: "stealth", name: null, ability: "DEX" as const, proficiency: "full" as const, description: null };
	const b = bundle({ state: state({ skillEntries: [stealth] }) });
	expect(keepSkills(b, gives).state.skillEntries).toEqual([stealth, { ...stealth, id: "sleightOfHand", baseKey: "sleightOfHand", proficiency: "none" }]);
	expect(keepSkills({ ...b, character: { ...b.character, backgroundId: null } }, gives).state.skillEntries).toEqual([stealth]);
});

it("matches an item with things in it only to a container", () => {
	const custom = { type: "Container", weight: 1, costCp: 0, description: null, capacity: 30 };
	const rope = { ...pack, itemContentId: nameId("Rope"), customName: "Rope", custom };
	const b = bundle({ state: state({ inventory: [rope, { ...pack, id: "i2", itemContentId: "srd_lyre", containerId: "i1" }, { ...rope, id: "i3" }] }) });
	const out = matchNames(b, CATALOG);
	// The empty one takes the exact match.
	expect(out.state.inventory.map((e) => e.itemContentId)).toEqual([nameId("Rope"), "srd_lyre", "srd_rope"]);
	const [item] = findUnmatched([out], CATALOG);
	expect(candidates(item, CATALOG, {}).map((c) => c.id)).toEqual(["srd_backpack"]);
	const fixed = applyFixes(out, suggestFixes([out], CATALOG), CATALOG).state.inventory;
	expect(fixed[0]).toMatchObject({ itemContentId: "custom", customName: "Rope", custom });
	expect(fixed[1].containerId).toBe("i1");
});

it("keeps a container whose contents weigh nothing, unless the match is like that too", () => {
	const items: Catalog = { ...CATALOG, item: [...CATALOG.item, { id: "srd_holding", name: "Bag of Holding", container: true, weightless: true }] };
	const custom = { type: "Container", weight: 5, costCp: 0, description: null, capacity: 30, contentsWeightless: true };
	const b = bundle({ state: state({ inventory: ["Backpack", "Bag of Holding"].map((name, i) => ({ ...pack, id: `i${i}`, itemContentId: nameId(name), customName: name, custom })) }) });
	const out = matchNames(b, items);
	expect(out.state.inventory.map((e) => e.itemContentId)).toEqual([nameId("Backpack"), "srd_holding"]);
	expect(candidates(findUnmatched([out], items)[0], items, {}).map((c) => c.id)).toEqual(["srd_holding"]);
	expect(applyFixes(out, suggestFixes([out], items), items).state.inventory[0]).toMatchObject({ itemContentId: "custom", customName: "Backpack", custom });
});

it("turns hit dice spent by class into the matched class's die", () => {
	const b = bundle({ state: state({ hitDiceUsed: { [nameId("Knight")]: 1, [nameId("Wizard")]: 2, d10: 1 } }) }, { classes: [cls(nameId("Knight")), cls(nameId("Wizard"), null, 1)] });
	const out = matchNames(b, CATALOG);
	expect(applyFixes(out, { [`class:${nameId("Knight")}`]: "srd_paladin" }, CATALOG).state.hitDiceUsed).toEqual({ d10: 2, d6: 2 });
});

it("only suggests a spell or item with a close name", () => {
	const barrier: Catalog = { ...CATALOG, spell: [{ id: "srd_barrier", name: "Blade Barrier" }, { id: "srd_laughter", name: "Hideous Laughter" }] };
	const spell = { isPrepared: true, source: "class" as const, sourceClassId: "srd_paladin", usesSlot: true };
	const b = bundle({ state: state({ knownSpells: ["Blade Ward", "Tasha's Hideous Laughter"].map((n) => ({ ...spell, contentId: nameId(n) })) }) });
	expect(suggestFixes([b], barrier)).toEqual({ "spell:name:Blade Ward": null, "spell:name:Tasha's Hideous Laughter": "srd_laughter" });
});

it("counts single pieces from another app in stacks, rounded up", () => {
	const catalog = { ...CATALOG, item: [{ id: "srd_arrows-20", name: "Arrows (20)" }] };
	/**
	 * The entry after matching to the stack.
	 *
	 * @param itemContentId - The id in the file.
	 * @param quantity - The quantity in the file.
	 * @returns The new entry.
	 */
	const entry = (itemContentId: string, quantity: number) =>
		applyFixes(bundle({ state: state({ inventory: [{ id: "i", itemContentId, quantity, equipped: false, attuned: false, customName: "Arrow" }] }) }), { [`item:${itemContentId}`]: "srd_arrows-20" }, catalog).state.inventory[0];
	const after = (itemContentId: string, quantity: number) => entry(itemContentId, quantity).quantity;
	expect(after("name:Arrow", 20)).toBe(1);
	// Named after the stack, not the single arrow.
	expect(entry("name:Arrow", 20)).not.toHaveProperty("customName");
	expect(after("name:Arrow", 21)).toBe(2);
	expect(after("name:Arrow", 0)).toBe(0);
	// Already a stack, or an id from Dragon Ledger, which counts stacks itself.
	expect(after("name:Arrows (20)", 2)).toBe(2);
	expect(after("x_arrows", 20)).toBe(20);
});

it("recognizes a feature Open5e misspells", () => {
	const catalog = { ...CATALOG, class: [{ id: "srd_paladin", name: "Paladin", features: [{ id: "f_magic", name: "Magic Cunning", level: 1 }] }] };
	const row = { id: "m", characterId: "", grantSource: "manual" as const, sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, name: "Magical Cunning", description: null };
	expect(dropCovered(bundle({ features: [row] }), catalog).features).toEqual([]);
});

it("adds up the free casts of one spell that's spelled two ways", () => {
	const spell = (name: string, used: number) => ({ contentId: nameId(name), isPrepared: true, source: "racial" as const, usesSlot: true, freeCasts: [{ used, max: 1 }] });
	const catalog = { ...CATALOG, spell: [{ id: "srd_mark", name: "Hunter's Mark" }] };
	const named = matchNames(bundle({ state: state({ knownSpells: [spell("Hunter's Mark", 1), spell("Hunter’s Mark", 0)] }) }), catalog);
	expect(applyFixes(named, {}, catalog).state.knownSpells).toEqual([{ ...spell("x", 1), contentId: "srd_mark", freeCasts: [{ used: 1, max: 2 }] }]);
	// From a feat it's another entry, with its own free cast.
	const twice = matchNames(bundle({ state: state({ knownSpells: [spell("Hunter's Mark", 1), { ...spell("Hunter’s Mark", 0), sourceName: "Fey Touched" }] }) }), catalog);
	expect(applyFixes(twice, {}, catalog).state.knownSpells.map((k) => [k.sourceName, k.freeCasts])).toEqual([[undefined, [{ used: 1, max: 1 }]], ["Fey Touched", [{ used: 0, max: 1 }]]]);
	// The character that was given isn't changed.
	expect(named.state.knownSpells[0].freeCasts).toEqual([{ used: 1, max: 1 }]);
});
