/**
 * Tests for what conditions do to the sheet: reading the 2024 rules text, the
 * short version used without it, conditions that bring others, and switches.
 */

import { conditionEffectList, conditionOfSource, conditionSourceKey, conditionsWithin, countingConditionEffects, nameOfCondition, type ConditionRows } from "../../engine/conditionEffects";
import { describeEffect } from "../../engine/effectText";
import { resolveSourcedEffects } from "../../engine/mechanicalEffects";
import type { ContentCondition } from "../../types/content";

/** The 2024 rules text, as the import saves it. */
const TEXTS: Record<string, string> = {
	blinded: "While you have the Blinded condition, you experience the following effects.\n * Can’t See. You can’t see and automatically fail any ability check that requires sight.\n * Attacks Affected. Attack rolls against you have Advantage, and your attack rolls have Disadvantage.",
	charmed: "While you have the Charmed condition, you experience the following effects. \n* Can’t Harm the Charmer. You can’t attack the charmer or target the charmer with damaging abilities or magical effects. \n* Social Advantage. The charmer has Advantage on any ability check to interact with you socially.",
	exhaustion: "* D20 Tests Affected. When you make a D20 Test, the roll is reduced by 2 times your Exhaustion level.",
	frightened: "* Ability Checks and Attacks Affected. You have Disadvantage on ability checks and attack rolls while the source of fear is within line of sight. \n * Can’t Approach. You can’t willingly move closer to the source of fear.",
	grappled: "* Speed 0. Your Speed is 0 and can’t increase. \n* Attacks Affected. You have Disadvantage on attack rolls against any target other than the grappler.",
	incapacitated: "* Inactive. You can’t take any action, Bonus Action, or Reaction. \n* Surprised. If you’re Incapacitated when you roll Initiative, you have Disadvantage on the roll.",
	invisible: "* Surprise. If you’re Invisible when you roll Initiative, you have Advantage on the roll. \n*Attacks Affected. Attack rolls against you have Disadvantage, and your attack rolls have Advantage. If a creature can somehow see you, you don’t gain this benefit against that creature.",
	paralyzed: "* Incapacitated. You have the Incapacitated condition. \n* Speed 0. Your Speed is 0 and can’t increase. \n* Saving Throws Affected. You automatically fail Strength and Dexterity saving throws. \n* Attacks Affected. Attack rolls against you have Advantage.\n* Automatic Critical Hits. Any attack roll that hits you is a Critical Hit if the attacker is within 5 feet of you.",
	petrified: "* Incapacitated. You have the Incapacitated condition. \n* Speed 0. Your Speed is 0 and can’t increase.\n* Attacks Affected. Attack rolls against you have Advantage. \n* Saving Throws Affected. You automatically fail Strength and Dexterity saving throws. \n* Resist Damage. You have Resistance to all damage. \n* Poison Immunity. You have Immunity to the Poisoned condition.",
	poisoned: "While you have the Poisoned condition, you experience the following effect. \n* Ability Checks and Attacks Affected. You have Disadvantage on attack rolls and ability checks.",
	prone: "* Attacks Affected. You have Disadvantage on attack rolls. An attack roll against you has Advantage if the attacker is within 5 feet of you. Otherwise, that attack roll has Disadvantage.",
	restrained: "* Speed 0. Your Speed is 0 and can’t increase.\n* Attacks Affected. Attack rolls against you have Advantage, and your attack rolls have Disadvantage. \n* Saving Throws Affected. You have Disadvantage on Dexterity saving throws.",
	stunned: "* Incapacitated. You have the Incapacitated condition. \n* Saving Throws Affected. You automatically fail Strength and Dexterity saving throws. \n* Attacks Affected. Attack rolls against you have Advantage.",
	unconscious: "* Inert. You have the Incapacitated and Prone conditions, and you drop whatever you’re holding. When this condition ends, you remain Prone. \n* Speed 0. Your Speed is 0 and can’t increase.\n* Attacks Affected. Attack rolls against you have Advantage. \n* Saving Throws Affected. You automatically fail Strength and Dexterity saving throws.",
};

/**
 * Condition rows by id.
 *
 * @param texts - Their texts by id.
 * @returns The rows.
 */
const rowsOf = (texts: Record<string, string>): ConditionRows =>
	Object.fromEntries(Object.entries(texts).map(([id, description]) => [id, { id, name: id[0].toUpperCase() + id.slice(1), description } as ContentCondition]));

/**
 * What a condition does, as its switches say it.
 *
 * @param id - The condition.
 * @param rows - The condition rows.
 * @returns The descriptions.
 */
const does = (id: string, rows = rowsOf(TEXTS)) => conditionEffectList([{ conditionContentId: id }], rows, [{ level: 5 }]).map((e) => describeEffect(e.effect, 5));

describe("conditionEffectList", () => {
	it.each([
		["blinded", ["Attacks against you: Advantage", "Disadvantage on attack rolls"]],
		["charmed", []],
		["exhaustion", []],
		["grappled", ["Speed 0", "Disadvantage on attack rolls against any target other than the grappler"]],
		["invisible", ["Advantage on Initiative", "Attacks against you: Disadvantage unless the attacker can see you", "Advantage on attack rolls"]],
		["paralyzed", ["Speed 0", "Strength and Dexterity saving throws fail", "Attacks against you: Advantage", "Disadvantage on Initiative"]],
		["petrified", ["Speed 0", "Attacks against you: Advantage", "Strength and Dexterity saving throws fail", "Resistance: all damage", "Disadvantage on Initiative"]],
		["prone", ["Disadvantage on attack rolls", "Attacks against you: Advantage if the attacker is within 5 feet of you", "Attacks against you: Disadvantage if the attacker is farther away"]],
		["restrained", ["Speed 0", "Attacks against you: Advantage", "Disadvantage on attack rolls", "Disadvantage on Dexterity saving throws"]],
	])("reads %s", (id, lines) => {
		expect(does(id)).toEqual(lines);
	});

	it("brings the effects of the conditions it includes", () => {
		expect(does("unconscious")).toEqual(expect.arrayContaining(["Disadvantage on Initiative", "Disadvantage on attack rolls", "Attacks against you: Disadvantage if the attacker is farther away"]));
	});

	it("does the same for every condition when the Compendium has no text for it", () => {
		for (const id of Object.keys(TEXTS)) expect([id, ...does(`srd-2024_${id}`, {}).sort()]).toEqual([id, ...does(id).sort()]);
	});

	it("finds the row of an id with a source in front of it", () => {
		expect(does("srd-2024_poisoned", rowsOf({ poisoned: "You have Advantage on attack rolls." }))).toEqual(["Advantage on attack rolls"]);
	});

	it("reads a custom condition, and ends when two name each other", () => {
		const rows = rowsOf({ cursed: "You have the Marked condition. Your Speed is halved.", marked: "You have the Cursed condition. You take a −2 penalty to AC." });
		expect(does("cursed", rows)).toEqual(["Speed halved", "−2 Armor Class"]);
		expect(does("marked", rowsOf({ ...TEXTS, marked: "You have the Poisoned condition. You gain a +1 bonus to AC." }))).toEqual(["+1 Armor Class", "Disadvantage on attack rolls", "Disadvantage on ability checks"]);
	});

	it("finds a custom condition another one names: the rules' own first, and a deleted one last", () => {
		/**
		 * A condition row with only what the effects are read from: no source or other columns, so it can't be saved.
		 *
		 * @param id - Its id.
		 * @param name - Its name.
		 * @param description - Its text.
		 * @param deletedAt - When it was deleted, or null.
		 * @returns The partial row, by its id.
		 */
		const custom = (id: string, name: string, description: string, deletedAt: number | null = null) => ({ [id]: { id, name, description, deletedAt } as ContentCondition });
		const rows = { ...custom("homebrew_1", "Jinxed", "You have the Hexed and Poisoned conditions."), ...custom("homebrew_2", "Hexed", "Your Speed is 0."), ...custom("homebrew_3", "Poisoned", "You gain a +1 bonus to AC.") };
		expect(does("homebrew_1", rows)).toEqual(["Speed 0", "Disadvantage on attack rolls", "Disadvantage on ability checks"]);
		// Deleted, it keeps working for who has it, unless there's another with its name.
		const deleted = { ...rows, ...custom("homebrew_2", "Hexed", "Your Speed is 0.", 5) };
		expect(does("homebrew_1", deleted)).toContain("Speed 0");
		expect(does("homebrew_1", { ...deleted, ...custom("homebrew_4", "Hexed", "Your Speed is halved.") })).toContain("Speed halved");
	});

	it.each([
		["Deep Hex", "You have the Deep Hex condition.", ["Speed 0"]],
		["Blinded (copy)", "You have the Blinded (copy) condition.", ["Speed 0"]],
		["Lost and Found", "You have the Lost and Found condition.", ["Speed 0"]],
		["Hag\u2019s Eye", "You have the Hag's Eye and Poisoned conditions.", ["Speed 0", "Disadvantage on attack rolls", "Disadvantage on ability checks"]],
		["Something else", "You have the Constructor condition.", []],
		["Constructor", "You have the Constructor condition.", ["Speed 0"]],
	])("finds %s by its whole name", (name, description, lines) => {
		const rows = { homebrew_1: { id: "homebrew_1", name: "Jinxed", description }, homebrew_2: { id: "homebrew_2", name, description: "Your Speed is 0." } } as unknown as ConditionRows;
		expect(does("homebrew_1", rows)).toEqual(lines);
	});

	it("lists the conditions one brings, through others, and ends when two name each other", () => {
		expect([...conditionsWithin("srd-2024_unconscious", {}).keys()]).toEqual(["unconscious", "incapacitated", "prone"]);
		const rows = rowsOf({ cursed: "You have the Marked condition.", marked: "You have the Cursed and Stunned conditions." });
		expect([...conditionsWithin("cursed", rows).keys()]).toEqual(["cursed", "marked", "stunned", "incapacitated"]);
	});

	it("counts what several conditions bring once, under the condition's own badge when the character has it", () => {
		const rows = rowsOf({ marked: "You gain a +1 bonus to AC.", cursed: "You have the Marked condition.", hunted: "You have the Marked condition." });
		/**
		 * The names of the conditions whose effect counts.
		 *
		 * @param ids - The conditions the character has.
		 * @param off - The one that's switched off, if any.
		 * @returns The names.
		 */
		const from = (ids: string[], off?: string) =>
			countingConditionEffects(ids.map((conditionContentId) => ({ conditionContentId })), rows, [], off ? { [conditionSourceKey(off)]: { switchedOff: true } } : {}).map((e) => e.source.key);
		expect(from(["cursed", "marked", "hunted"])).toEqual([conditionSourceKey("marked")]);
		expect(from(["cursed", "hunted"])).toEqual([conditionSourceKey("cursed")]);
		// One that's switched off leaves it to the other.
		expect(from(["cursed", "marked"], "marked")).toEqual([conditionSourceKey("cursed")]);
		// Without the Compendium's texts, the rules' own conditions do the same.
		const own = countingConditionEffects([{ conditionContentId: "srd-2024_stunned" }, { conditionContentId: "srd-2024_paralyzed" }], {}, []);
		expect(own.filter((e) => e.effect.type === "Advantage")).toHaveLength(1);
	});

	it("switches off one effect or the whole condition", () => {
		const key = conditionSourceKey("poisoned");
		const conditions = [{ conditionContentId: "poisoned" }];
		const [attacks] = conditionEffectList(conditions, rowsOf(TEXTS), []);
		const left = countingConditionEffects(conditions, rowsOf(TEXTS), [], { [key]: { effectsOff: [attacks.effectKey] } });
		expect(left.map((e) => describeEffect(e.effect, 5))).toEqual(["Disadvantage on ability checks"]);
		expect(countingConditionEffects(conditions, rowsOf(TEXTS), [], { [key]: { switchedOff: true } })).toEqual([]);
	});

	it("keeps what each effect comes from", () => {
		const resolved = resolveSourcedEffects(conditionEffectList([{ conditionContentId: "paralyzed" }], rowsOf(TEXTS), []), 5);
		const source = { kind: "condition", key: "condition:paralyzed", name: "Paralyzed" };
		expect(resolved.saveFailures).toEqual([{ abilities: ["STR", "DEX"], source }]);
		expect(resolved.attacksAgainst).toEqual([{ state: "advantage", source }]);
		expect(resolved.advantages).toEqual([{ state: "disadvantage", roll: "initiative", source }]);
		expect(resolved.speedFactors).toEqual([{ factor: 0, source }]);
	});
});

describe("source keys and names", () => {
	it("go from a condition to its key and back", () => {
		expect(conditionOfSource(conditionSourceKey("srd-2024_prone"))).toBe("srd-2024_prone");
		expect(conditionOfSource("spell:x")).toBeNull();
	});

	it("use the row's name, or a tidied id", () => {
		expect(nameOfCondition("poisoned", [{ id: "poisoned", name: "Envenomed" } as ContentCondition])).toBe("Envenomed");
		expect(nameOfCondition("srd-2024_prone", [])).toBe("Prone");
	});
});
