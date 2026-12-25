/**
 * Unit tests for the starting equipment reader (engine/startingEquipment): the
 * SRD's and Fight Club's wording, the items a name can mean, the picks a plan
 * asks for, and the examples in the app's help and docs/CUSTOM_CONTENT.md.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { chosenKeys, classToolSlot, equipmentGroups, equipmentPlan, itemChoices, pickedItem, planPicks, toolLabel } from "../../engine/startingEquipment";
import { EQUIPMENT_HELP } from "../../screens/settings/CustomContentHelpScreen";
import { EQUIPMENT_ITEMS as ITEMS, item } from "../helpers/equipmentItems";

/**
 * A text's options, short: "A: 2 Spear + 9 GP".
 *
 * @param text - The equipment text.
 * @returns The options of each choice.
 */
function read(text: string): string[][] {
	return equipmentGroups(text, ITEMS).map((g) =>
		g.options.map((o) => `${o.key}: ${[...o.items.map((i) => (i.quantity > 1 ? `${i.quantity} ${i.name}` : i.name)), ...(o.gp ? [`${o.gp} GP`] : [])].join(" + ")}`),
	);
}

/**
 * The names of the items a phrase can mean.
 *
 * @param name - The phrase.
 * @returns The names.
 */
const names = (name: string) => itemChoices(name, ITEMS).map((i) => i.name);

describe("SRD style", () => {
	it("reads packages with quantities and gold as one choice", () => {
		expect(read("Choose A or B: (A) Longsword, 6 Javelins, Holy Symbol, Priest's Pack, and 9 GP; or (B) 150 GP")).toEqual([["A: Longsword + 6 Javelins + Holy Symbol + Priest's Pack + 9 GP", "B: 150 GP"]]);
	});

	it("reads three packages and backgrounds' markdown", () => {
		expect(read("Choose A, B, or C: (A) Chain Mail, and 4 GP; (B) Scimitar, 20 Arrows, Quiver, and 11 GP; or (C) 155 GP")).toEqual([["A: Chain Mail + 4 GP", "B: Scimitar + 20 Arrows + Quiver + 11 GP", "C: 155 GP"]]);
		expect(read("*Choose A or B:* (A) Spear, Gaming Set (same as above), 14 GP; or (B) 50 GP")).toEqual([["A: Spear + Gaming Set (same as above) + 14 GP", "B: 50 GP"]]);
	});

	it("keeps packages written on lines of their own as one choice", () => {
		expect(read("Choose A or B:\n(A) Spear, 2 Daggers,\nand 5 GP; or\n(B) 50 GP")).toEqual([["A: Spear + 2 Daggers + 5 GP", "B: 50 GP"]]);
		expect(read("• (A) Spear\n• (B) 50 GP")).toEqual([["A: Spear", "B: 50 GP"]]);
	});

	it('joins the words the SRD text splits after "Ar"', () => {
		expect(read("(A) Leather Ar mor, 20 Ar rows, Ar cane Focus (orb); or (B) 50 GP")[0][0]).toBe("A: Leather Armor + 20 Arrows + Arcane Focus (orb)");
	});

	it("finds nothing in text without options", () => {
		expect(read("Choose your own gear")).toEqual([]);
		expect(equipmentGroups(null)).toEqual([]);
		expect(equipmentGroups("")).toEqual([]);
	});
});

describe("Fight Club style", () => {
	it("reads a choice per line, and lines that are always given", () => {
		const text = [
			"• Skills: Choose 2 from Athletics, Nature",
			"",
			"You begin play with the following equipment, in addition to any equipment provided by your background.",
			"• (a) a greataxe or (b) any martial melee weapon",
			"• (a) two handaxe or (b) any simple weapon",
			"• An explorer's pack, and four javelin",
			"",
			"Alternatively, you may start with 2d4 x 10 gp and choose your own equipment.",
		].join("\n");
		expect(read(text)).toEqual([["A: greataxe", "B: any martial melee weapon"], ["A: 2 handaxe", "B: any simple weapon"], ["A: explorer's pack + 4 javelin"]]);
	});

	it("reads three options, \"and\", ammunition and conditions", () => {
		expect(read("• (a) a rapier, (b) a longsword, or (c) any simple weapon")).toEqual([["A: rapier", "B: longsword", "C: any simple weapon"]]);
		expect(read("• (a) a shortbow and quiver of arrows (20) or (b) leather armor, longbow, and arrows (20)")).toEqual([["A: shortbow + quiver + 20 arrows", "B: leather armor + longbow + 20 arrows"]]);
		expect(read("• (a) a warhammer (if proficient) or (b) crossbow bolts (20)")).toEqual([["A: warhammer", "B: 20 Bolts"]]);
		expect(equipmentGroups("• (a) a warhammer (if proficient) or (b) a mace")[0].options[0].items).toEqual([{ quantity: 1, name: "warhammer", note: "if proficient" }]);
	});

	it("reads choices from one table cell, and dashes as bullets", () => {
		const choices = [["A: greataxe", "B: spear"], ["A: shield"]];
		expect(read("(a) a greataxe or (b) a spear<br>• a shield")).toEqual(choices);
		expect(read("• (a) a greataxe or (b) a spear • a shield")).toEqual(choices);
		expect(read("- (a) a greataxe or (b) a spear\n- a shield")).toEqual(choices);
	});

	it("starts a new choice at a line break in a table cell", () => {
		expect(read("(a) a greataxe or (b) a spear<br>a shield")).toEqual([["A: greataxe", "B: spear"], ["A: shield"]]);
		expect(read("a shield<br/>(a) a greataxe or (b) a spear<br>a quiver")).toEqual([["A: shield"], ["A: greataxe", "B: spear"], ["A: quiver"]]);
		expect(read("• a shield<br>- a quiver")).toEqual([["A: shield"], ["A: quiver"]]);
		// A list broken over lines stays one choice.
		expect(read("• a shield,<br>a quiver<br>and a spear")).toEqual([["A: shield + quiver + spear"]]);
	});

	it("keeps one package together over line breaks, without its introduction", () => {
		const choice = [["A: Spear + Shield + 5 GP", "B: 50 GP"]];
		expect(read("*Choose A or B:*<br>(A) Spear, Shield,<br>and 5 GP; or<br>(B) 50 GP")).toEqual(choice);
		expect(read("You start with the following.<br>(A) Spear,<br>Shield<br>and 5 GP; or (B) 50 GP<br>")).toEqual(choice);
	});

	it("reads an item named like a built-in of the language", () => {
		expect(read("• Constructor")).toEqual([["A: Constructor"]]);
	});

	it("keeps bullets with several letters apart, whatever letter they start at", () => {
		expect(read("• (a) a dagger or (b) a spear\n• (c) a shield or (d) a quiver")).toEqual([["A: dagger", "B: spear"], ["C: shield", "D: quiver"]]);
	});

	it("reads a background's plain list with its gold", () => {
		expect(read("• Equipment: A set of artisan's tools (one of your choice), a shovel, and a belt pouch containing 10 gp")).toEqual([["A: artisan's tools (one of your choice) + shovel + Pouch + 10 GP"]]);
	});

	it("keeps an item with \"and\" in its name whole", () => {
		expect(read("• a block and tackle and a shield")).toEqual([["A: block and tackle + shield"]]);
		expect(read("• a shield and a block and tackle and a quiver")).toEqual([["A: shield + block and tackle + quiver"]]);
		expect(read("• two blocks and tackles and a shield")).toEqual([["A: 2 blocks and tackles + shield"]]);
		expect(read("• a block and tackle, a shield")).toEqual([["A: block and tackle + shield"]]);
	});
});

describe("items a name can mean", () => {
	it("finds one item by its name, plural, or name without price or family", () => {
		expect(names("Handaxes")).toEqual(["Handaxe"]);
		expect(names("Smith's Tools")).toEqual(["Smith's Tools (20 GP)"]);
		expect(names("Traveler's Clothes")).toEqual(["Clothes, Traveler's"]);
		expect(names("lute")).toEqual(["Musical Instrument, Lute"]);
		expect(names("Druidic Focus (yew wand)")).toEqual(["Druidic Focus, Yew Wand"]);
	});

	it("lists every kind when the name fits several", () => {
		expect(names("Holy Symbol")).toEqual(["Holy Symbol, Amulet", "Holy Symbol, Emblem", "Holy Symbol, Reliquary"]);
		expect(names("any other musical instrument")).toEqual(["Musical Instrument, Flute", "Musical Instrument, Lute"]);
		expect(names("artisan's tools (one of your choice)")).toEqual(["Cook's Utensils (1 GP)", "Smith's Tools (20 GP)"]);
		expect(names("Artisan's Tools or Musical Instrument chosen for the tool proficiency above").length).toBe(4);
	});

	it("lists weapons by training and reach, without magic ones", () => {
		expect(names("any martial weapon")).toEqual(["Greataxe", "Longbow", "Longsword"]);
		expect(names("any martial melee weapon")).toEqual(["Greataxe", "Longsword"]);
		expect(names("any simple ranged weapon")).toEqual(["Dart", "Shortbow"]);
	});

	it("finds nothing for an unknown name", () => {
		expect(names("Spellbook")).toEqual([]);
		expect(names("any strange thing")).toEqual([]);
	});

	it("shortens tool names", () => {
		expect(toolLabel("Smith's Tools (20 GP)")).toBe("Smith's Tools");
		expect(toolLabel("Gaming Set, Dice")).toBe("Dice");
		expect(toolLabel("Thieves' Tools")).toBe("Thieves' Tools");
	});
});

describe("the plan", () => {
	const SOLDIER = { id: "soldier", text: "*Choose A or B:* (A) Spear, Gaming Set (same as above), 14 GP; or (B) 50 GP", tools: ["Choose one kind of Gaming Set"] };

	it("takes the first option of each choice until others are picked", () => {
		const groups = equipmentGroups("• (a) a spear or (b) a dagger\n• (a) a shield or (b) a quiver", ITEMS);
		expect(chosenKeys(null, groups)).toEqual(["A", "A"]);
		expect(chosenKeys("A", groups)).toEqual(["A", "A"]);
		expect(chosenKeys("B,B", groups)).toEqual(["B", "B"]);
		expect(chosenKeys("C,B", groups)).toEqual(["A", "B"]);
	});

	it("asks once for a tool that comes with its proficiency", () => {
		const plan = equipmentPlan({ ...SOLDIER, chosen: "A" }, ITEMS);
		expect(plan.gp).toBe(14);
		expect(plan.tool).toBeNull();
		expect(planPicks(plan)).toMatchObject([{ key: "soldier:tool", label: "Gaming Set", proficiency: true }]);
	});

	it("still asks for the proficiency with the gold", () => {
		const plan = equipmentPlan({ ...SOLDIER, chosen: "B" }, ITEMS);
		expect(plan.gp).toBe(50);
		expect(plan.lines).toEqual([[]]);
		expect(plan.tool).toMatchObject({ key: "soldier:tool", proficiency: true });
	});

	it("doesn't ask for tools the text names or for several at once", () => {
		expect(equipmentPlan({ ...SOLDIER, tools: ["Thieves' Tools"], chosen: "B" }, ITEMS).tool).toBeNull();
		expect(equipmentPlan({ ...SOLDIER, tools: ["Choose 3 Musical Instruments"], chosen: "B" }, ITEMS).tool).toBeNull();
	});

	it("finds the choice next to a tool the background names", () => {
		expect(equipmentPlan({ ...SOLDIER, tools: ["Thieves' Tools", "Choose one kind of Gaming Set"], chosen: "B" }, ITEMS).tool?.label).toBe("Gaming Set");
	});

	it("asks for each of two weapons, with keys that name the choice", () => {
		const plan = equipmentPlan({ id: "fig", text: "• a shield\n• (a) a spear or (b) two martial weapons", chosen: "A,B" }, ITEMS);
		expect(planPicks(plan).map((p) => [p.key, p.label])).toEqual([["fig:1:B:0:0", "Martial weapon"], ["fig:1:B:0:1", "Martial weapon"]]);
		expect(plan.lines[1].map((l) => l.quantity)).toEqual([1, 1]);
	});

	it("counts an item whose source is switched off only for the pick it was saved for", () => {
		const items = ITEMS.filter((i) => !["Greataxe", "Longbow"].includes(i.name));
		const source = { id: "fig", text: "• two martial weapons\n• a longsword", chosen: null };
		const lines = equipmentPlan(source, items, { picked: { "fig:0:A:0:0": "longsword" }, hidden: ["longsword"] }).lines;
		expect(lines.map((g) => g.map((l) => [l.quantity, l.item?.name ?? null, l.pick]))).toEqual([[[1, "Longsword", null], [1, null, null]], [[1, null, null]]]);
		// Not picked anywhere: both are left as the text's own name.
		expect(equipmentPlan(source, items, { hidden: ["longsword"] }).lines[0]).toEqual([{ quantity: 2, name: "martial weapons", item: null, pick: null }]);
	});

	it("takes the kind of tool the text names, for the item and the proficiency", () => {
		const plan = equipmentPlan({ ...SOLDIER, text: "• Gaming Set (Dice) (same as above)", chosen: null }, ITEMS);
		expect(plan.tool).toBeNull();
		const [pick] = planPicks(plan);
		expect(pick).toMatchObject({ key: "soldier:tool", proficiency: true });
		// Whatever was picked before, only the dice fit.
		expect(pickedItem(pick, { "soldier:tool": "gaming-set-playing-cards" })?.name).toBe("Gaming Set, Dice");
	});

	it("asks for the proficiency apart when the item isn't one it allows", () => {
		const plan = equipmentPlan({ ...SOLDIER, text: "• Smith's Tools (same as above)", chosen: null }, ITEMS);
		expect(plan.lines[0][0]).toMatchObject({ item: { name: "Smith's Tools (20 GP)" }, pick: null });
		expect(plan.tool?.items.length).toBe(2);
	});

	it("finds the switched-on item when a switched-off one has the same name", () => {
		const items = [item("Longsword", { id: "off-longsword" }), ...ITEMS];
		expect(equipmentPlan({ id: "fig", text: "• a longsword", chosen: null }, items, { hidden: ["off-longsword"] }).lines[0][0].item?.id).toBe("longsword");
	});

	it("ignores a picked item the choice doesn't offer", () => {
		const [pick] = planPicks(equipmentPlan({ ...SOLDIER, chosen: "A" }, ITEMS));
		expect(pickedItem(pick, { "soldier:tool": "gaming-set-dice" })?.name).toBe("Gaming Set, Dice");
		expect(pickedItem(pick, { "soldier:tool": "spear" })).toBeNull();
		expect(pickedItem(pick, {})).toBeNull();
	});
});

describe("tools a class lets the player pick", () => {
	const BARD = { id: "bard", name: "Bard" };
	const INSTRUMENTS = ["musical-instrument-flute", "musical-instrument-lute"];

	it("reads several at once, never more than there are", () => {
		expect(classToolSlot(BARD, "Choose 2 Musical Instruments", ITEMS, true)).toMatchObject({ key: "bard:tools:1", kind: "tools", level: 1, count: 2, title: "Musical Instruments", toolOptions: INSTRUMENTS });
		expect(classToolSlot(BARD, "Choose 3 Musical Instruments", ITEMS, true)?.count).toBe(2);
		expect(classToolSlot(BARD, "Choose two different kinds of Artisan's Tools", ITEMS, true)?.toolOptions).toHaveLength(2);
	});

	it("lists the kinds even when an item has just the group's name", () => {
		expect(classToolSlot(BARD, "Choose 2 Musical Instruments", [item("Musical Instrument"), ...ITEMS], true)).toMatchObject({ count: 2, toolOptions: INSTRUMENTS });
		expect(classToolSlot(BARD, undefined, [item("Musical Instrument")], false)?.toolOptions).toEqual(["musical-instrument"]);
	});

	it("leaves named tools, a single choice and unknown kinds alone", () => {
		expect(classToolSlot(BARD, "Thieves' Tools", ITEMS, true)).toBeNull();
		// The Equipment step asks for this one.
		expect(classToolSlot(BARD, "Choose one type of Artisan's Tools", ITEMS, true)).toBeNull();
		expect(classToolSlot(BARD, "Choose 3 Strange Things", ITEMS, true)).toBeNull();
		expect(classToolSlot(BARD, undefined, ITEMS, true)).toBeNull();
	});

	it("gives an added Bard one instrument and other added classes none", () => {
		expect(classToolSlot(BARD, "Choose 3 Musical Instruments", ITEMS, false)).toMatchObject({ key: "bard:multiclassTools:1", count: 1, title: "Musical Instrument", toolOptions: INSTRUMENTS });
		expect(classToolSlot({ id: "monk", name: "Monk" }, "Choose 2 Musical Instruments", ITEMS, false)).toBeNull();
		expect(classToolSlot(BARD, undefined, [], false)).toBeNull();
	});
});

describe("the written instructions", () => {
	const docs = readFileSync(join(__dirname, "../../../docs/CUSTOM_CONTENT.md"), "utf8");
	/** The docs' text blocks, leaving out the tool proficiency ones (they aren't equipment). */
	const blocks = [...docs.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1].trim()).filter((b) => !/^Choose (?:one kind|\d)/.test(b));

	it.each([...blocks, ...EQUIPMENT_HELP.map((h) => h.example)])("reads %j without custom items", (text) => {
		const groups = equipmentGroups(text, ITEMS);
		expect(groups.length).toBe(text.split("\n").length);
		for (const { name } of groups.flatMap((g) => g.options.flatMap((o) => o.items))) expect([name, itemChoices(name, ITEMS).length > 0]).toEqual([name, true]);
	});

	it("reads the docs' line for several tool proficiencies", () => {
		const line = docs.match(/^Choose \d .*$/m)?.[0];
		expect(classToolSlot({ id: "x", name: "Custom" }, line, ITEMS, true)?.title).toBe("Musical Instruments");
	});

	it("asks which of a homebrew family, as the docs say", () => {
		expect(itemChoices("Banner", [item("Banner, Red"), item("Banner, Blue")]).length).toBe(2);
	});
});
