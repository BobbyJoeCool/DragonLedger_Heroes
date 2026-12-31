/**
 * Tests for the Stats pane engine: proficiency bonus, checks and saves, skill,
 * tool and custom rows, ordering, and the skill settings popup's changes.
 */

import { resolveMechanicalEffects, type ResolvedEffects } from "../../engine/mechanicalEffects";
import {
	abilityCheckBreakdown,
	addCustomSkill,
	applySkillSettings,
	contentProficiencies,
	contentSkillId,
	customRows,
	isTool,
	orderSkillRows,
	proficiencyBreakdown,
	removeSkillEntry,
	saveBreakdown,
	skillRows,
	toolAbility,
	toolRows,
	withContentProficiencies,
	type SkillContext,
	type SkillRow,
} from "../../engine/skills";
import type { AbilityScores, SkillEntry } from "../../types/character";
import type { ContentBackground, ContentClass, ContentItem } from "../../types/content";

const SCORES: AbilityScores = { STR: 18, DEX: 14, CON: 14, INT: 11, WIS: 9, CHA: 16 };

/**
 * Resolved effects with no features, changed by a callback.
 *
 * @param change - Changes to make.
 * @returns The effects.
 */
function resolved(change: (r: ResolvedEffects) => void = () => {}): ResolvedEffects {
	const r = resolveMechanicalEffects([], 1);
	change(r);
	return r;
}

/**
 * A level 5 context (proficiency +3) with the given entries and effects.
 *
 * @param entries - Skill entries.
 * @param r - Resolved effects.
 * @returns The context.
 */
function ctx(entries: SkillEntry[] = [], r: ResolvedEffects = resolved()): SkillContext {
	return { scores: SCORES, level: 5, resolved: r, entries };
}

/**
 * Finds a row by id.
 *
 * @param rows - Rows.
 * @param id - Row id.
 * @returns The row.
 * @throws When there is none.
 */
function row(rows: SkillRow[], id: string): SkillRow {
	const found = rows.find((x) => x.id === id);
	if (!found) throw new Error(`no row ${id}`);
	return found;
}

/**
 * A tool item.
 *
 * @param id - Item id.
 * @param name - Name.
 * @param description - Rules text.
 * @returns The item.
 */
function tool(id: string, name: string, description: string | null): ContentItem {
	return { id, name, type: "tools", description } as ContentItem;
}

const SMITH = tool("srd-2024_smiths-tools", "Smith's Tools", "Ability: Strength. Utilize: Pry open a door.");
const DICE = tool("srd-2024_dice-set", "Dice Set", "Ability: Wisdom. Utilize: Discern whether someone is cheating.");

describe("proficiency, checks and saves", () => {
	it("figures the proficiency bonus from the level", () => {
		expect(proficiencyBreakdown(1, {})).toEqual({ total: 2, parts: [{ label: "Character level 1", amount: 2 }] });
		expect(proficiencyBreakdown(17, {}).total).toBe(6);
	});

	it("gives ability checks just the modifier", () => {
		expect(abilityCheckBreakdown("WIS", SCORES, resolved())).toEqual({ total: -1, parts: [{ label: "Wisdom modifier", amount: -1 }] });
	});

	it("adds proficiency and bonuses to all saves", () => {
		const r = resolved((x) => {
			x.proficiencies.push({ key: "WIS", category: "savingThrow", level: "full" });
			x.flatBonuses.savingThrowAll = 3;
		});
		expect(saveBreakdown("WIS", SCORES, 5, r)).toMatchObject({ total: 5, proficient: true });
		expect(saveBreakdown("STR", SCORES, 5, r)).toMatchObject({ total: 7, proficient: false });
	});
});

describe("skill rows", () => {
	it("builds all 18 skills with proficiency from features", () => {
		const r = resolved((x) => {
			x.proficiencies.push({ key: "athletics", category: "skill", level: "full" });
			x.proficiencies.push({ key: "persuasion", category: "skill", level: "expertise" });
			x.proficiencies.push({ key: "religion", category: "skill", level: "half" });
		});
		const rows = skillRows(ctx([], r));
		expect(rows).toHaveLength(18);
		expect(row(rows, "athletics")).toMatchObject({ name: "Athletics", ability: "STR", proficiency: "full", abilityChanged: false });
		expect(row(rows, "athletics").breakdown.total).toBe(7);
		expect(row(rows, "persuasion").breakdown.total).toBe(9);
		expect(row(rows, "religion").breakdown.parts).toContainEqual({ label: "Half proficiency", amount: 1 });
		expect(row(rows, "sleightOfHand").name).toBe("Sleight of Hand");
	});

	it("applies a hand-set proficiency and ability, and adds copies", () => {
		const entries: SkillEntry[] = [
			{ id: "arcana", kind: "skill", baseKey: "arcana", name: null, ability: "INT", proficiency: "expertise", description: null },
			{ id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: "full", description: null },
		];
		const rows = skillRows(ctx(entries));
		expect(rows).toHaveLength(19);
		expect(row(rows, "arcana")).toMatchObject({ proficiency: "expertise", featureProficiency: "none" });
		expect(row(rows, "intimidation@STR")).toMatchObject({ name: "Intimidation", isCopy: true, abilityChanged: true });
		expect(row(rows, "intimidation@STR").breakdown.total).toBe(7);
		expect(row(rows, "intimidation").isCopy).toBe(false);
	});

	it("can set a feature-granted skill to none", () => {
		const r = resolved((x) => x.proficiencies.push({ key: "stealth", category: "skill", level: "full" }));
		const entries: SkillEntry[] = [{ id: "stealth", kind: "skill", baseKey: "stealth", name: null, ability: "DEX", proficiency: "none", description: null }];
		expect(row(skillRows(ctx(entries, r)), "stealth").breakdown.total).toBe(2);
	});

	it("maps skill keys to content ids", () => {
		expect(contentSkillId("animalHandling")).toBe("animal-handling");
		expect(contentSkillId("arcana")).toBe("arcana");
	});
});

describe("tools", () => {
	it("reads a tool's ability from its rules text", () => {
		expect(toolAbility(SMITH.description)).toBe("STR");
		expect(toolAbility("ability: dexterity")).toBe("DEX");
		expect(toolAbility(null)).toBe("INT");
		expect(toolAbility("No ability here.")).toBe("INT");
	});

	it("recognizes tool items", () => {
		expect(isTool(SMITH)).toBe(true);
		expect(isTool({ ...SMITH, type: "weapon" })).toBe(false);
	});

	it("makes one row per distinct tool, with feature proficiency by name and copies", () => {
		const r = resolved((x) => x.proficiencies.push({ key: "dice set", category: "tool", level: "full" }));
		const copy: SkillEntry = { id: `${SMITH.id}@DEX`, kind: "tool", baseKey: SMITH.id, name: null, ability: "DEX", proficiency: null, description: null };
		const rows = toolRows(ctx([copy], r), [SMITH, DICE, SMITH]);
		expect(rows.map((x) => x.id)).toEqual([SMITH.id, `${SMITH.id}@DEX`, DICE.id]);
		expect(row(rows, DICE.id)).toMatchObject({ ability: "WIS", proficiency: "full" });
		expect(row(rows, DICE.id).breakdown.total).toBe(2);
		expect(row(rows, `${SMITH.id}@DEX`)).toMatchObject({ isCopy: true, abilityChanged: true, name: "Smith's Tools" });
	});
});

describe("custom skills", () => {
	it("adds, lists and removes a custom skill", () => {
		const entries = addCustomSkill([], { name: "  Carousing ", ability: "CON", proficiency: "full", description: " Drinking. " }, "custom-1");
		expect(entries).toEqual([
			{ id: "custom-1", kind: "custom", baseKey: null, name: "Carousing", ability: "CON", proficiency: "full", description: "Drinking." },
		]);
		const rows = customRows(ctx(entries));
		expect(rows[0]).toMatchObject({ name: "Carousing", description: "Drinking." });
		expect(rows[0].breakdown.total).toBe(5);
		expect(removeSkillEntry(entries, "custom-1")).toEqual([]);
	});

	it("ignores a blank name, and a blank description becomes null", () => {
		expect(addCustomSkill([], { name: "  ", ability: "CON", proficiency: "none", description: "" }, "x")).toEqual([]);
		expect(addCustomSkill([], { name: "Dance", ability: "DEX", proficiency: "none", description: "  " }, "x")[0].description).toBeNull();
	});
});

describe("ordering", () => {
	it("sorts A–Z with copies after the original", () => {
		const entries: SkillEntry[] = [
			{ id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null },
		];
		const [group] = orderSkillRows(skillRows(ctx(entries)), "alphabetical");
		expect(group.ability).toBeNull();
		const names = group.rows.map((x) => x.id);
		expect(names.slice(0, 2)).toEqual(["acrobatics", "animalHandling"]);
		expect(names.indexOf("intimidation@STR")).toBe(names.indexOf("intimidation") + 1);
	});

	it("groups by ability in STR…CHA order, leaving out empty groups", () => {
		const groups = orderSkillRows(skillRows(ctx()), "byAbility");
		expect(groups.map((g) => g.ability)).toEqual(["STR", "DEX", "INT", "WIS", "CHA"]);
		expect(groups[0].rows.map((x) => x.id)).toEqual(["athletics"]);
	});
});

describe("applySkillSettings", () => {
	const base = (entries: SkillEntry[] = [], r = resolved()) => skillRows(ctx(entries, r));

	it("adds a copy with the new ability and leaves the original", () => {
		const intim = row(base(), "intimidation");
		const next = applySkillSettings([], intim, { ability: "STR", proficiency: "full", mode: "copy" });
		expect(next).toEqual([
			{ id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: "full", description: null },
		]);
	});

	it("moves a skill to another ability, and back to defaults removes the entry", () => {
		const moved = applySkillSettings([], row(base(), "intimidation"), { ability: "STR", proficiency: "none", mode: "move" });
		expect(moved).toEqual([
			{ id: "intimidation", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null },
		]);
		const back = applySkillSettings(moved, row(base(moved), "intimidation"), { ability: "CHA", proficiency: "none", mode: "move" });
		expect(back).toEqual([]);
	});

	it("stores a proficiency equal to the features' as null", () => {
		const r = resolved((x) => x.proficiencies.push({ key: "athletics", category: "skill", level: "full" }));
		const ath = row(base([], r), "athletics");
		expect(applySkillSettings([], ath, { ability: "STR", proficiency: "full", mode: "move" })).toEqual([]);
		expect(applySkillSettings([], ath, { ability: "STR", proficiency: "expertise", mode: "move" })[0].proficiency).toBe("expertise");
	});

	it("does nothing when copying onto the original's own ability", () => {
		const copy: SkillEntry = { id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null };
		const r = row(base([copy]), "intimidation@STR");
		expect(applySkillSettings([copy], r, { ability: "CHA", proficiency: "none", mode: "copy" })).toEqual([copy]);
	});

	it("merges a copy moved onto the original's ability, and replaces a copy it lands on", () => {
		const str: SkillEntry = { id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null };
		const wis: SkillEntry = { ...str, id: "intimidation@WIS", ability: "WIS" };
		expect(applySkillSettings([str], row(base([str]), "intimidation@STR"), { ability: "CHA", proficiency: "none", mode: "move" })).toEqual([]);
		expect(applySkillSettings([str], row(base([str]), "intimidation@STR"), { ability: "CHA", proficiency: "expertise", mode: "move" })).toEqual([
			{ id: "intimidation", kind: "skill", baseKey: "intimidation", name: null, ability: "CHA", proficiency: "expertise", description: null },
		]);
		const moved: SkillEntry = { ...str, id: "intimidation", ability: "WIS" };
		const copyOfMoved: SkillEntry = { ...str, id: "intimidation@STR" };
		expect(
			applySkillSettings([moved, copyOfMoved], row(base([moved, copyOfMoved]), "intimidation@STR"), { ability: "WIS", proficiency: "half", mode: "move" }),
		).toEqual([{ ...moved, proficiency: "half" }]);
		const next = applySkillSettings([str, wis], row(base([str, wis]), "intimidation@STR"), { ability: "WIS", proficiency: "half", mode: "move" });
		expect(next).toEqual([{ ...wis, proficiency: "half" }]);
	});

	it("changes a custom skill in place", () => {
		const custom = addCustomSkill([], { name: "Carousing", ability: "CON", proficiency: "none", description: "" }, "c1");
		const r = customRows(ctx(custom))[0];
		expect(applySkillSettings(custom, r, { ability: "CHA", proficiency: "half", mode: "copy" })[0]).toMatchObject({
			id: "c1",
			ability: "CHA",
			proficiency: "half",
		});
	});
});

describe("proficiencies from content", () => {
	const wizard = { savingThrowProficiencies: JSON.stringify(["intelligence", "wisdom"]) } as ContentClass;
	const sage = {
		skillProficiencies: JSON.stringify(["Arcana and History"]),
		toolProficiencies: JSON.stringify(["Calligrapher's Supplies"]),
	} as ContentBackground;

	it("gives the first class's saves and the background's skills and tool", () => {
		expect(contentProficiencies(wizard, sage)).toEqual([
			{ key: "INT", category: "savingThrow", level: "full" },
			{ key: "WIS", category: "savingThrow", level: "full" },
			{ key: "arcana", category: "skill", level: "full" },
			{ key: "history", category: "skill", level: "full" },
			{ key: "Calligrapher's Supplies", category: "tool", level: "full" },
		]);
	});

	it("skips a tool the player has to choose, and bad or missing rows", () => {
		const soldier = {
			skillProficiencies: JSON.stringify(["Athletics and Intimidation"]),
			toolProficiencies: JSON.stringify(["Choose one kind of Gaming Set"]),
		} as ContentBackground;
		expect(contentProficiencies(null, soldier).map((p) => p.key)).toEqual(["athletics", "intimidation"]);
		expect(contentProficiencies({ savingThrowProficiencies: "not json" } as ContentClass, null)).toEqual([]);
	});

	it("feeds saves, skills and the tool into the rows", () => {
		const r = withContentProficiencies(resolved(), wizard, sage);
		expect(saveBreakdown("INT", SCORES, 5, r).proficient).toBe(true);
		expect(row(skillRows(ctx([], r)), "arcana").proficiency).toBe("full");
		const callig = tool("cal", "Calligrapher's Supplies", "Ability: Dexterity.");
		expect(row(toolRows(ctx([], r), [callig]), "cal").proficiency).toBe("full");
		// The content puts the price in the tool's name; a picked tool's proficiency names its family.
		expect(row(toolRows(ctx([], r), [tool("cal", "Calligrapher's Supplies (10 GP)", "Ability: Dexterity.")]), "cal").proficiency).toBe("full");
		const picked = { ...resolved(), proficiencies: [{ key: "Musical Instrument, Lute", category: "tool" as const, level: "full" as const }] };
		const lute = row(toolRows(ctx([], picked), [tool("lute", "Musical Instrument, Lute", "Ability: Charisma.")]), "lute");
		const flute = row(toolRows(ctx([], picked), [tool("flute", "Musical Instrument, Flute", "Ability: Charisma.")]), "flute");
		expect([lute.proficiency, flute.proficiency]).toEqual(["full", "none"]);
		expect(lute.breakdown.total - flute.breakdown.total).toBe(3);
		expect(withContentProficiencies(resolved(), null, null).proficiencies).toEqual([]);
	});
});
