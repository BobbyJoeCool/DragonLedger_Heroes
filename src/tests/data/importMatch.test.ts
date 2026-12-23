/** Unit tests for matching an imported character to the compendium. */

import { applyFixes, candidates, checkRows, findUnmatched, fixProblem, plainName, suggestFixes } from "../../data/import/match";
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
	const b = bundle({ state: state({ inventory: [{ ...pack, itemContentId: "custom", customName: "Lucky Coin" }] }) });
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
	expect(suggestFixes(findUnmatched([b], CATALOG), CATALOG)).toEqual({ "item:other_explorers-pack": "srd_explorers-pack", "item:x_lucky-coin": null });
});

it("offers only the matched class's subclasses", () => {
	const b = bundle({}, { classes: [cls("x_wizard", "x_evocation")] });
	const [klass, sub] = findUnmatched([b], CATALOG);
	const fixes = suggestFixes([klass, sub], CATALOG);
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
		},
		{ classes: [cls("x_knight", "srd_evoker")] },
	);
	const out = applyFixes(b, { "class:x_knight": "srd_paladin" }, CATALOG);
	expect(out.character.classes[0]).toMatchObject({ classId: "srd_paladin", subclassId: null });
	expect(out.hpRolls[0].classId).toBe("srd_paladin");
	expect(out.state.knownSpells[0].sourceClassId).toBe("srd_paladin");
	// The bundle given is left alone, so going back a step starts from the file again.
	expect(b.character.classes[0].classId).toBe("x_knight");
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
	const rows = Object.fromEntries(checkRows([b], findUnmatched([b], CATALOG)).map((r) => [r.key, r.value]));
	expect(rows).toEqual({ core: "all", skills: "0", spells: "0 / 0", items: "1 / 2", features: "0", notes: "0" });
});
