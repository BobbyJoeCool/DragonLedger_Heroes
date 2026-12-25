/**
 * Tests for feat prerequisites (engine/prerequisites): levels, ability scores
 * and features are checked, and wording the app can't read never stops a pick.
 */

import { unmetPrerequisite, type PrerequisiteContext } from "../../engine/prerequisites";

const WEAK: PrerequisiteContext = {
	level: 3,
	scores: { STR: 10, DEX: 12, CON: 14, INT: 8, WIS: 10, CHA: 13 },
	spellcasting: false,
	pactMagic: false,
	fightingStyle: false,
};

describe("unmetPrerequisite", () => {
	it("says what's missing, and nothing once it's met", () => {
		const text = "Level 4+, Strength or Dexterity 13+";
		expect(unmetPrerequisite(text, WEAK)).toBe("Needs level 4, Strength or Dexterity 13");
		expect(unmetPrerequisite(text, { ...WEAK, level: 4 })).toBe("Needs Strength or Dexterity 13");
		expect(unmetPrerequisite(text, { ...WEAK, level: 4, scores: { ...WEAK.scores, DEX: 13 } })).toBeNull();
	});

	it("reads abilities joined by and, by commas, and the 2014 wording", () => {
		expect(unmetPrerequisite("Strength and Charisma 13+", WEAK)).toBe("Needs Strength and Charisma 13");
		expect(unmetPrerequisite("Intelligence, Wisdom, or Charisma 13+", WEAK)).toBeNull();
		expect(unmetPrerequisite("Intelligence, Wisdom, or Charisma 14+, Level 4+", WEAK)).toBe("Needs Intelligence or Wisdom or Charisma 14, level 4");
		expect(unmetPrerequisite("Dexterity 13 or higher", WEAK)).toBe("Needs Dexterity 13");
		expect(unmetPrerequisite("4th level", WEAK)).toBe("Needs level 4");
	});

	it("tells Spellcasting and Pact Magic apart", () => {
		const warlock = { ...WEAK, level: 19, pactMagic: true };
		expect(unmetPrerequisite("Level 19+, Spellcasting Feature", warlock)).toBe("Needs the Spellcasting feature");
		expect(unmetPrerequisite("Spellcasting or Pact Magic Feature", warlock)).toBeNull();
		expect(unmetPrerequisite("The ability to cast at least one spell", WEAK)).toBe("Needs the Spellcasting or Pact Magic feature");
		expect(unmetPrerequisite("Spellcasting Feature", { ...WEAK, spellcasting: true })).toBeNull();
	});

	it("checks for a Fighting Style feature", () => {
		expect(unmetPrerequisite("Fighting Style Feature", WEAK)).toBe("Needs a Fighting Style feature");
		expect(unmetPrerequisite("Fighting Style Feature", { ...WEAK, fightingStyle: true })).toBeNull();
	});

	it("never stops a pick over wording it can't read", () => {
		for (const text of [null, "", "Heavy Armor Training", "Strength 13+ or Dwarf", "Strength 13+ or Dexterity 13+"]) expect(unmetPrerequisite(text, WEAK)).toBeNull();
		// A part it can read still counts next to one it can't.
		expect(unmetPrerequisite("Level 4+, Member of the Harpers", WEAK)).toBe("Needs level 4");
	});
});
