/**
 * Tests for tracing numbers to their sources (docs/CHARACTER_EFFECTS.md): a
 * line per feature in each breakdown, switching effects off one by one or
 * with the whole feature, and the words that describe an effect.
 */

import { effectiveAbilityScores } from "../../engine/abilities";
import { describeEffect } from "../../engine/effectText";
import { characterEffectList, characterEffects, isSwitchedOff, withSwitch, type RuleFeature } from "../../engine/featureText";
import { resolveMechanicalEffects, resolveSourcedEffects, type EffectSource } from "../../engine/mechanicalEffects";
import { armorClass, featureParts, initiativeBreakdown, scoreBreakdown, speed } from "../../engine/sheetStats";
import { saveBreakdown, skillBreakdown, withContentProficiencies } from "../../engine/skills";
import type { CharacterFeature, FeatureOverride } from "../../types/character";
import type { ContentBackground, ContentClass, ContentItem } from "../../types/content";
import type { MechanicalEffect } from "../../types/mechanicalEffects";

const BASE = { STR: 10, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 10 };
const CLASSES = [{ classId: "srd_fighter", level: 8 }];
const TOUGH = "Your Hit Point maximum increases by an amount equal to twice your character level.";
const ALERT = "When you roll Initiative, you can add your Proficiency Bonus to the roll.";
const CHAIN = { id: "chain", name: "Chain Mail", baseAc: 16, armorType: "heavy" } as unknown as ContentItem;

/**
 * A feature row on the character.
 *
 * @param id - Its id.
 * @param fields - Fields to change.
 * @returns The row.
 */
function own(id: string, fields: Partial<CharacterFeature> = {}): CharacterFeature {
	return { id, characterId: "c", grantSource: "manual", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: null, name: id, description: null, ...fields };
}

/**
 * A feature from the content.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param text - Its text.
 * @param fields - Other fields.
 * @returns The feature.
 */
function rule(id: string, name: string, text: string, fields: Partial<RuleFeature> = {}): RuleFeature {
	return { id, name, text, classLevel: null, gainedAt: 1, tableValue: null, ...fields };
}

/**
 * An Ability Score Improvement picked at a level.
 *
 * @param level - The level.
 * @returns The row.
 */
function asi(level: number): CharacterFeature {
	return own(`asi${level}`, {
		grantSource: "class",
		grantedById: "srd_asi",
		sourceContentId: "srd_asi",
		grantedAtLevel: level,
		chosenOptions: { via: "srd_asi", slotKey: `fighter:asi:${level}` },
		name: "Ability Score Improvement",
		mechanicalEffectsOverride: [{ type: "AbilityScoreBonus", id: `a${level}`, ability: "STR", amount: 2 }],
	});
}

/**
 * The totals of a character's features, as the sheet adds them up.
 *
 * @param rows - Their own rows.
 * @param rules - Their content features.
 * @param overrides - What the player switched off.
 * @returns The resolved effects.
 */
function resolve(rows: CharacterFeature[], rules: RuleFeature[] = [], overrides?: Record<string, FeatureOverride>) {
	return resolveSourcedEffects(characterEffectList(rows, rules, CLASSES, overrides).filter((e) => !e.off), 8);
}

describe("where an effect comes from", () => {
	it("uses the key the feature has in Notes", () => {
		const list = characterEffectList(
			[own("mine", { description: TOUGH, name: "Mine" }), own("feat", { grantSource: "feat", sourceContentId: "srd_tough", name: "Tough", description: TOUGH }), asi(4)],
			[rule("srd_alert", "Alert", ALERT, { rowKey: "srd_soldier_feat" }), rule("srd_asi", "Ability Score Improvement", "")],
			CLASSES,
		);
		expect(new Set(list.map((e) => e.source.key))).toEqual(new Set(["custom:mine", "saved:feat", "srd_asi", "srd_soldier_feat"]));
	});

	it("puts an imported copy's saved number on the matched class feature", () => {
		const row = own("copy", { grantSource: "class", sourceContentId: "srd_x", name: "Something", mechanicalEffectsOverride: [{ type: "AC", id: "a", mode: "bonus", amount: 1 }] });
		expect(characterEffectList([row], [rule("srd_x", "Something", "No numbers.")], CLASSES)[0].source.key).toBe("srd_x");
	});

	it("uses the row itself when the feature that gave it isn't on the character", () => {
		// Imported and matched to another class: Notes lists the pick on a row of its own.
		expect(characterEffectList([asi(4)], [rule("srd_other", "Other", "")], CLASSES)[0].source.key).toBe("saved:asi4");
		// Without any rules (they couldn't be read) the saved feature stands.
		expect(characterEffectList([asi(4)], [], CLASSES)[0].source.key).toBe("srd_asi");
	});
});

describe("breakdowns", () => {
	it("lists each feature by name", () => {
		const r = resolve([own("a", { name: "Quick", mechanicalEffectsOverride: [{ type: "FlatBonus", id: "i", target: "initiative", amount: 1 }] })], [rule("srd_alert", "Alert", ALERT)]);
		const b = initiativeBreakdown(BASE, r);
		expect(b.total).toBe(6);
		expect(b.parts.map((p) => [p.label, p.amount, p.source?.key])).toEqual([
			["Dexterity modifier", 2, undefined],
			["Quick", 1, "custom:a"],
			["Alert", 3, "srd_alert"],
		]);
	});

	it("keeps a Features line for what no source explains, so the lines add up", () => {
		const r = resolveMechanicalEffects([{ type: "FlatBonus", id: "i", target: "initiative", amount: 4 }], 8);
		expect(featureParts(r, ["flat:initiative"], 4)).toEqual([{ label: "Features", amount: 4 }]);
		expect(featureParts(r, ["flat:maxHp"], 0)).toEqual([]);
	});

	it("names an armor bonus only while armor is worn", () => {
		const r = resolve([own("d", { name: "Defense", mechanicalEffectsOverride: [{ type: "AC", id: "a", mode: "bonus", amount: 1, requiresArmor: true }] })]);
		expect(armorClass(BASE, r, [CHAIN]).parts.map((p) => p.label)).toEqual(["Chain Mail", "Defense"]);
		expect(armorClass(BASE, r, [CHAIN]).parts[0].source).toEqual({ kind: "item", key: "chain", name: "Chain Mail" });
		expect(armorClass(BASE, r, []).parts.map((p) => p.label)).toEqual(["Base", "Dexterity modifier"]);
	});

	it("names speed bonuses, and one that armor stops only without it", () => {
		const r = resolve([
			own("m", { name: "Unarmored Movement", mechanicalEffectsOverride: [{ type: "SpeedModifier", id: "s", mode: "walk", amount: 10, operation: "add", condition: "noArmor" }] }),
			own("b", { name: "Boots", mechanicalEffectsOverride: [{ type: "SpeedModifier", id: "s", mode: "walk", amount: 40, operation: "set" }] }),
		]);
		expect(speed(30, r, 0).parts.map((p) => [p.label, p.amount])).toEqual([["Boots", 40], ["Unarmored Movement", 10]]);
		expect(speed(30, r, 0, null, [CHAIN]).parts.map((p) => p.label)).toEqual(["Boots"]);
	});

	it("shows a score's starting value, each pick on its own line, and what fits under a maximum", () => {
		const r = resolve([asi(4), asi(8), own("p", { name: "Primal", mechanicalEffectsOverride: [{ type: "AbilityScoreBonus", id: "p", ability: "STR", amount: 4, max: 16 }] })]);
		const b = scoreBreakdown("STR", BASE, r);
		expect(b.parts.map((p) => [p.label, p.amount])).toEqual([
			["Starting score", 10],
			["Ability Score Improvement (level 4)", 2],
			["Ability Score Improvement (level 8)", 2],
			["Primal, up to 16", 2],
		]);
		expect(b.total).toBe(effectiveAbilityScores(BASE, r).STR);
	});

	it("says what gives a proficiency: the class, the background, a feature or the player", () => {
		const skills = own("s", { name: "Skilled", mechanicalEffectsOverride: [{ type: "ProficiencyGrant", id: "p", category: "skill", options: ["stealth"] }] });
		const r = withContentProficiencies(
			resolve([skills]),
			{ name: "Fighter", savingThrowProficiencies: '["Strength"]' } as unknown as ContentClass,
			{ name: "Sage", skillProficiencies: '["Arcana"]', toolProficiencies: "[]" } as unknown as ContentBackground,
		);
		expect(saveBreakdown("STR", BASE, 8, r).parts[1].label).toBe("Proficiency: Fighter");
		expect(skillBreakdown("arcana", BASE, 8, r, []).parts[1].label).toBe("Proficiency: Sage");
		expect(skillBreakdown("stealth", BASE, 8, r, []).parts[1]).toMatchObject({ label: "Proficiency: Skilled", source: { key: "custom:s" } });
		const byHand = { id: "stealth", kind: "skill" as const, baseKey: "stealth", name: null, ability: "DEX" as const, proficiency: "expertise" as const, description: null };
		expect(skillBreakdown("stealth", BASE, 8, r, [byHand]).parts[1]).toEqual({ label: "Expertise: set by hand", amount: 6 });
	});
});

describe("switching effects off", () => {
	const TWO: MechanicalEffect[] = [
		{ type: "FlatBonus", id: "h", target: "maxHp", amount: 5 },
		{ type: "AC", id: "a", mode: "bonus", amount: 1 },
	];

	it("switches off one effect, or the whole feature", () => {
		const row = own("x", { mechanicalEffectsOverride: TWO });
		expect(resolve([row], [], { "custom:x": { effectsOff: ["ac:bonus"] } })).toMatchObject({ ac: { bonuses: 0 }, flatBonuses: { maxHp: 5 } });
		expect(resolve([row], [], { "custom:x": { switchedOff: true } })).toMatchObject({ ac: { bonuses: 0 }, flatBonuses: { maxHp: 0 } });
		expect(characterEffectList([row], [], CLASSES, { "custom:x": { switchedOff: true } }).map((e) => e.off)).toEqual([true, true]);
	});

	it("switches off one level's pick and keeps the other", () => {
		const [first] = characterEffectList([asi(4), asi(8)], [], CLASSES);
		expect(resolve([asi(4), asi(8)], [], { srd_asi: { effectsOff: [first.effectKey] } }).abilityBonuses.STR).toBe(2);
	});

	it("doesn't bring back a second copy of the same feature", () => {
		const rows = [own("t", { name: "Tough", description: TOUGH })];
		const rules = [rule("srd_tough", "Tough", TOUGH)];
		const list = characterEffectList(rows, rules, CLASSES);
		expect(list).toHaveLength(1);
		expect(characterEffects(rows, rules, CLASSES, { [list[0].source.key]: { switchedOff: true } })).toEqual([]);
	});

	it("stays off when a level changes the number", () => {
		const rules = [rule("srd_tough", "Dwarven Toughness", "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.")];
		const at = (level: number) => characterEffectList([], rules, [{ classId: "srd_fighter", level }])[0];
		expect(at(3).effect).not.toEqual(at(4).effect);
		expect(at(3).effectKey).toBe(at(4).effectKey);
		/**
		 * What the features add to maximum HP at level 8.
		 *
		 * @param overrides - The player's switches.
		 * @returns The hit points.
		 */
		const hp = (overrides?: Record<string, FeatureOverride>) => resolveMechanicalEffects(characterEffects([], rules, CLASSES, overrides), 8).flatBonuses.maxHp;
		expect(hp()).toBe(8);
		expect(hp({ srd_tough: { effectsOff: [at(3).effectKey] } })).toBe(0);
	});

	it("tells a growing bonus from a fixed one of the same kind, and still reads switches saved before that", () => {
		const both = [rule("srd_x", "Mixed", `${TOUGH} Your Hit Point maximum increases by 3.`)];
		const grows = [rule("srd_x", "Mixed", TOUGH)];
		const [scaling] = characterEffectList([], grows, CLASSES);
		expect(scaling.effectKey).toBe("flat:maxHp:~scales");
		// Saved as "flat:maxHp:" by an earlier version: it still switches the only one off.
		const older = { srd_x: { effectsOff: ["flat:maxHp:"] } };
		expect(characterEffectList([], grows, CLASSES, older)[0].off).toBe(true);
		const keys = characterEffectList([], both, CLASSES).map((e) => e.effectKey);
		expect(new Set(keys).size).toBe(keys.length);
		// With a fixed one beside it, that key is the fixed one's.
		expect(isSwitchedOff(["flat:maxHp:"], "flat:maxHp:~scales", ["flat:maxHp:~scales", "flat:maxHp:"])).toBe(false);
		expect(withSwitch(["flat:maxHp:", "speed:walk"], "flat:maxHp:~scales", true, ["flat:maxHp:~scales"])).toEqual(["speed:walk"]);
		expect(withSwitch(["flat:maxHp:"], "flat:maxHp:~scales", false, ["flat:maxHp:~scales"])).toEqual(["flat:maxHp:~scales"]);
		expect(withSwitch(undefined, "speed:walk", true, ["speed:walk"])).toBeUndefined();
	});

	it("gives two changes to the same number different keys", () => {
		const row = own("x", { mechanicalEffectsOverride: [TWO[1], { ...TWO[1], amount: 2 } as MechanicalEffect] });
		expect(characterEffectList([row], [], CLASSES).map((e) => e.effectKey)).toEqual(["ac:bonus", "ac:bonus#2"]);
	});
});

it("merges two effects of one source on the same number", () => {
	const source: EffectSource = { kind: "feature", key: "k", name: "Alert" };
	const effect = { type: "FlatBonus" as const, id: "i", target: "initiative" as const, amount: 1 };
	const r = resolveSourcedEffects([{ effect, source }, { effect: { ...effect, proficiency: true }, source }], 1);
	expect(featureParts(r, ["flat:initiative"], r.flatBonuses.initiative)).toEqual([{ label: "Alert", amount: 4, source }]);
});

it.each<[MechanicalEffect, string]>([
	[{ type: "AbilityScoreBonus", id: "", ability: "STR", amount: 4, max: 25 }, "+4 Strength, up to 25"],
	[{ type: "ProficiencyGrant", id: "", category: "skill", options: ["sleightOfHand"], proficiencyLevel: "expertise" }, "Expertise: Sleight of Hand"],
	[{ type: "ProficiencyGrant", id: "", category: "savingThrow", options: ["WIS"] }, "Proficiency: Wisdom saves"],
	[{ type: "SpeedModifier", id: "", mode: "walk", amount: 10, operation: "add", condition: "noArmorOrShield" }, "+10 ft Speed without armor or a shield"],
	[{ type: "SpeedModifier", id: "", mode: "fly", amount: 30, operation: "set" }, "Fly speed 30 ft"],
	[{ type: "SpeedModifier", id: "", mode: "climb", amount: 0, operation: "set", equalsWalk: true }, "Climb speed equal to your Speed"],
	[{ type: "FlatBonus", id: "", target: "maxHp", amount: 2, perLevel: true }, "+10 maximum HP"],
	[{ type: "FlatBonus", id: "", target: "initiative", amount: 0, proficiency: true }, "+3 Initiative"],
	[{ type: "FlatBonus", id: "", target: "skillCheck", amount: -1, skillKey: "stealth" }, "−1 Stealth"],
	[{ type: "DamageResistance", id: "", damageTypes: ["poison"], level: "resistance" }, "Resistance: poison"],
	[{ type: "AC", id: "", mode: "bonus", amount: 1, requiresArmor: true }, "+1 Armor Class in armor"],
	[{ type: "AC", id: "", mode: "formula", formula: "x", amount: 10, abilities: ["DEX", "CON"], requiresUnarmored: true }, "Armor Class 10 + Dexterity + Constitution without armor"],
	[{ type: "SenseGrant", id: "", sense: "darkvision", range: 60, operation: "max" }, "Darkvision 60 ft"],
	[{ type: "ResourceGrant", id: "", resourceKey: "r", displayName: "Rage", maxFormula: "2", resetOn: "longRest" }, "Uses: Rage"],
	[{ type: "Custom", id: "", description: "Something else" }, "Something else"],
])("describes %j as %s", (effect, words) => {
	expect(describeEffect(effect, 5)).toBe(words);
});
