/**
 * Tests for reading Advantage, Disadvantage, attacks against the character and
 * saves that fail by themselves from rules text.
 */

import { readAdvantage } from "../../engine/advantageText";
import { describeEffect } from "../../engine/effectText";
import { sentencesOf } from "../../engine/featureText";
import { situationText } from "../../engine/situationText";

/**
 * What one sentence of rules text gives, as the switches say it.
 *
 * @param text - The sentence.
 * @returns The descriptions; none when it stays text.
 */
const reads = (text: string) => sentencesOf(text).flatMap((s) => readAdvantage(s) ?? []).map((e) => describeEffect(e, 5));

describe("readAdvantage", () => {
	it.each([
		["You have Advantage on attack rolls.", ["Advantage on attack rolls"]],
		["You have Disadvantage on attack rolls and ability checks.", ["Disadvantage on attack rolls", "Disadvantage on ability checks"]],
		["Your attack rolls have Disadvantage.", ["Disadvantage on attack rolls"]],
		["You have Advantage on D20 Tests.", ["Advantage on D20 Tests"]],
		["You have Advantage on Death Saving Throws.", ["Advantage on Death Saving Throws"]],
		["You have Advantage on all saving throws.", ["Advantage on saving throws"]],
		["You have Advantage on Intelligence, Wisdom, and Charisma saving throws.", ["Advantage on Intelligence saving throws", "Advantage on Wisdom saving throws", "Advantage on Charisma saving throws"]],
		["You have Advantage on Strength checks and Strength saving throws.", ["Advantage on Strength checks", "Advantage on Strength saving throws"]],
		["Thanks to your athleticism, you have Advantage on Initiative rolls and Strength (Athletics) checks.", ["Advantage on Initiative", "Advantage on Athletics checks"]],
		["Your instincts are so honed that you have Advantage on Initiative rolls.", ["Advantage on Initiative"]],
		["You have Advantage on Wisdom (Perception) checks and on Initiative rolls.", ["Advantage on Perception checks", "Advantage on Initiative"]],
		["If you're Invisible when you roll Initiative, you have Advantage on the roll.", ["Advantage on Initiative"]],
		["The robe gives you Advantage on Wisdom (Perception) checks that rely on sight.", ["Advantage on Perception checks that rely on sight"]],
	])("reads %s", (text, lines) => {
		expect(reads(text)).toEqual(lines);
	});

	it.each([
		["You have Advantage on saving throws against spells.", ["Advantage on saving throws against spells"]],
		["You also have Advantage on saving throws you make to avoid or end the Poisoned condition.", ["Advantage on saving throws to avoid or end the Poisoned condition"]],
		["You have Advantage on any ability check you make to end the Grappled condition.", ["Advantage on ability checks to end the Grappled condition"]],
		[
			"You have Disadvantage on ability checks and attack rolls while the source of fear is within line of sight.",
			["Disadvantage on ability checks while the source of fear is within line of sight", "Disadvantage on attack rolls while the source of fear is within line of sight"],
		],
		[
			"You have Disadvantage on attack rolls against demons and on saving throws against their spells and special abilities.",
			["Disadvantage on attack rolls against demons", "Disadvantage on saving throws against their spells and special abilities"],
		],
		["You have Advantage on attack rolls against Elementals and they have Disadvantage on attack rolls against you.", ["Advantage on attack rolls against elementals"]],
		["You have Advantage on Dexterity saving throws unless you have the Incapacitated condition.", ["Advantage on Dexterity saving throws, unless you're Incapacitated"]],
	])("keeps when it's for: %s", (text, lines) => {
		expect(reads(text)).toEqual(lines);
	});

	it.each([
		["Attack rolls against you have Advantage.", ["Attacks against you: Advantage"]],
		["An attack roll against you has Advantage if the attacker is within 5 feet of you.", ["Attacks against you: Advantage if the attacker is within 5 feet of you"]],
		["Any creature has Disadvantage on attack rolls against you.", ["Attacks against you: Disadvantage"]],
		["Celestials and Undead have Disadvantage on attack rolls against you.", ["Attacks against you: Disadvantage for celestials and undead"]],
		["Spell attack rolls have Disadvantage against you.", ["Attacks against you: Disadvantage on spell attack rolls"]],
		["You automatically fail Strength and Dexterity saving throws.", ["Strength and Dexterity saving throws fail"]],
	])("reads what others get: %s", (text, lines) => {
		expect(reads(text)).toEqual(lines);
	});

	it.each([
		"You have Advantage on your next attack roll.",
		"You have Advantage on the save.",
		"You have Advantage on attack rolls against it.",
		"You have Advantage on attack rolls until the end of your turn.",
		"You have Advantage on D20 Tests for the next 72 hours.",
		"You have Advantage on Dexterity (Flying) checks.",
		"You have Advantage on attack rolls, but only while you're angry.",
		"They have Disadvantage on attack rolls against you.",
		"You can't see and automatically fail any ability check that requires sight.",
		"The target has Disadvantage on ability checks and saving throws made with that ability.",
	])("leaves as text: %s", (text) => {
		expect(reads(text)).toEqual([]);
	});

	it("writes a condition's name with its capital", () => {
		expect(situationText("to avoid or end the poisoned condition")).toBe("to avoid or end the Poisoned condition");
		expect(situationText("against spells")).toBe("against spells");
	});
});
