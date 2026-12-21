/** Tests the Home screen rules in `src/engine/home.ts`. */

import {
	CARD_SWATCHES,
	DEFAULT_CARD_COLOR,
	cardColorOf,
	cardMarbleOf,
	cardText,
	fallbackName,
	gridColumns,
	moveInOrder,
	nameFontSize,
	normalizeHex,
	primaryClass,
	searchCharacters,
	sortCharacters,
	totalLevel,
	type CardNames,
} from "../../engine/home";
import type { Character, CharacterClass } from "../../types/character";

/**
 * Builds a class row.
 *
 * @param classId - The class id.
 * @param level - Its level.
 * @param order - The order it was added in.
 * @param subclassId - The subclass id, if any.
 * @returns The row.
 */
function cls(classId: string, level: number, order = 0, subclassId: string | null = null): CharacterClass {
	return { id: `${classId}-row`, characterId: "c", classId, subclassId, level, order };
}

/**
 * Builds a character with sensible defaults.
 *
 * @param fields - Fields to override.
 * @returns The character.
 */
function char(fields: Partial<Character> = {}): Character {
	return {
		id: "c",
		name: "Drake",
		raceId: null,
		subraceId: null,
		backgroundId: null,
		baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
		portraitUri: null,
		isDraft: false,
		details: {},
		sortOrder: 0,
		classes: [],
		createdAt: 0,
		updatedAt: 0,
		...fields,
	};
}

const NAMES: CardNames = {
	classes: { ranger: "Ranger", fighter: "Fighter", wizard: "Wizard" },
	subclasses: { hunter: "Hunter" },
	races: { dwarf: "Dwarf", "hill-dwarf": "Hill Dwarf" },
};

describe("card colors", () => {
	it("has the 8 swatches in picker order", () => {
		expect(CARD_SWATCHES.map((s) => s.label)).toEqual(["Crimson", "Gold", "Emerald", "Sapphire", "Amethyst", "Silver", "Oak", "Obsidian"]);
	});

	it("reads 3- and 6-digit hex with or without #, and rejects anything else", () => {
		expect(normalizeHex("#1F4E8C")).toBe("#1f4e8c");
		expect(normalizeHex(" abc ")).toBe("#aabbcc");
		expect(normalizeHex("#12345")).toBeNull();
		expect(normalizeHex("red")).toBeNull();
		expect(normalizeHex("")).toBeNull();
	});

	it("falls back to Crimson and marble on when unset or invalid", () => {
		expect(cardColorOf(char())).toBe(DEFAULT_CARD_COLOR);
		expect(cardColorOf(char({ details: { cardColor: "nope" } }))).toBe(DEFAULT_CARD_COLOR);
		expect(cardColorOf(char({ details: { cardColor: "#1F6B4A" } }))).toBe("#1f6b4a");
		expect(cardMarbleOf(char())).toBe(true);
		expect(cardMarbleOf(char({ details: { cardMarble: false } }))).toBe(false);
	});
});

describe("cardText", () => {
	it("shows species, primary class, subclass and No multiclass for one class", () => {
		const text = cardText(char({ raceId: "dwarf", subraceId: "hill-dwarf", classes: [cls("ranger", 5, 0, "hunter")], details: { tagline: " Never lost " } }), NAMES);
		expect(text).toEqual({
			level: 5,
			primaryClassId: "ranger",
			typeLine: "Hill Dwarf • Ranger",
			lines: ["Ranger 5", "Hunter", "No multiclass"],
			tagline: "Never lost",
		});
	});

	it("picks the highest-level class as primary and lists the others as multiclass", () => {
		const text = cardText(char({ classes: [cls("fighter", 2, 0), cls("wizard", 4, 1), cls("ranger", 1, 2)] }), NAMES);
		expect(text.primaryClassId).toBe("wizard");
		expect(text.level).toBe(7);
		expect(text.lines).toEqual(["Wizard 4", "No subclass yet", "+ Fighter 2, + Ranger 1"]);
		expect(text.typeLine).toBe("Wizard");
	});

	it("handles a character with no class or species, and unknown ids", () => {
		expect(cardText(char(), NAMES)).toMatchObject({ level: 1, primaryClassId: null, typeLine: "Adventurer", lines: ["No class yet"], tagline: null });
		expect(cardText(char({ classes: [cls("srd_blood-hunter", 3)] }), NAMES).lines[0]).toBe("Blood Hunter 3");
	});
});

describe("helpers", () => {
	it("breaks primary-class ties by the order added", () => {
		expect(primaryClass([cls("wizard", 3, 1), cls("fighter", 3, 0)])?.classId).toBe("fighter");
		expect(primaryClass([])).toBeNull();
		expect(totalLevel([])).toBe(1);
	});

	it("makes readable names from ids and shrinks long names", () => {
		expect(fallbackName("srd-2024_hill-dwarf")).toBe("Hill Dwarf");
		expect(nameFontSize("Drake")).toBe(20);
		expect(nameFontSize("Sebastian Grimlocke")).toBe(15);
		expect(nameFontSize("Exactly 15 char")).toBe(20);
	});

	it("chooses 2, 3 or 4 columns by device and orientation", () => {
		expect(gridColumns(390, 844)).toBe(2);
		expect(gridColumns(844, 390)).toBe(2);
		expect(gridColumns(820, 1180)).toBe(3);
		expect(gridColumns(1180, 820)).toBe(4);
	});
});

describe("searching, sorting and reordering", () => {
	const a = char({ id: "a", name: "Noah", sortOrder: 2, createdAt: 1, updatedAt: 30, classes: [cls("ranger", 5)], raceId: "dwarf" });
	const b = char({ id: "b", name: "Drake", sortOrder: 0, createdAt: 2, updatedAt: 10, classes: [cls("fighter", 6)] });
	const c = char({ id: "c", name: "Vigo", sortOrder: 1, createdAt: 3, updatedAt: 20, classes: [cls("wizard", 5)] });

	it("matches name, species and class, ignoring case, and keeps all for empty text", () => {
		expect(searchCharacters([a, b, c], "DRA", NAMES).map((x) => x.id)).toEqual(["b"]);
		expect(searchCharacters([a, b, c], "dwarf", NAMES).map((x) => x.id)).toEqual(["a"]);
		expect(searchCharacters([a, b, c], "wizard", NAMES).map((x) => x.id)).toEqual(["c"]);
		expect(searchCharacters([a, b, c], "  ", NAMES)).toHaveLength(3);
		expect(searchCharacters([a, b, c], "zzz", NAMES)).toEqual([]);
	});

	it("sorts by My order, name, level and last updated without changing the input", () => {
		const list = [a, b, c];
		expect(sortCharacters(list, "custom").map((x) => x.id)).toEqual(["b", "c", "a"]);
		expect(sortCharacters(list, "name").map((x) => x.id)).toEqual(["b", "a", "c"]);
		expect(sortCharacters(list, "level").map((x) => x.id)).toEqual(["b", "c", "a"]);
		expect(sortCharacters(list, "updated").map((x) => x.id)).toEqual(["a", "c", "b"]);
		expect(list.map((x) => x.id)).toEqual(["a", "b", "c"]);
	});

	it("moves a character one step and stops at either end", () => {
		expect(moveInOrder(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
		expect(moveInOrder(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
		expect(moveInOrder(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
		expect(moveInOrder(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
		expect(moveInOrder(["a", "b"], "x", 1)).toEqual(["a", "b"]);
	});
});
