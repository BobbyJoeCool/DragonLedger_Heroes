/**
 * Tests for what active spells do to the sheet's numbers (#98): reading the
 * SRD's own sentences, what has to be picked, higher slots, the same spell
 * twice, and what Armor Class, Speed, saves, attacks and damage come to.
 */

import { describeEffect } from "../../engine/effectText";
import { resolveSourcedEffects, type ResolvedEffects } from "../../engine/mechanicalEffects";
import { describeBonusDice, diceForTest, rollBonusDice } from "../../engine/rolls";
import { armorClass, speed, traitLines, weaponAttack } from "../../engine/sheetStats";
import { saveBreakdown, skillBreakdown } from "../../engine/skills";
import { castLevelsThatMatter, countingSpellEffects, isSelfSpell, readSpellText, spellChoice, spellEffectList, spellOfSource, spellSourceKey } from "../../engine/spellEffects";
import type { ActiveSpell, FeatureOverride } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import type { MechanicalEffect } from "../../types/mechanicalEffects";
import { item } from "../helpers/equipmentItems";
import { SPELLS, spellRow } from "../helpers/spells";

const SCORES = { STR: 16, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 10 };
const CTX = { level: 5, classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map() };
const ROWS = Object.fromEntries(Object.values(SPELLS).map((s) => [s.id, s]));

afterEach(() => jest.restoreAllMocks());

/**
 * The words for everything a spell does.
 *
 * @param spell - The spell.
 * @param cast - Its level and choice.
 * @returns A line for each effect.
 */
function reads(spell: ContentSpell, cast: Pick<ActiveSpell, "castLevel" | "choice"> = {}): string[] {
	return readSpellText(spell, cast, CTX).map((e) => describeEffect(e, 5));
}

/**
 * Makes a spell active.
 *
 * @param spell - The spell.
 * @param fields - Fields that differ.
 * @returns The entry; its id is the spell's name unless given.
 */
function on(spell: ContentSpell, fields: Partial<ActiveSpell> = {}): ActiveSpell {
	return { id: spell.name, spellId: spell.id, name: spell.name, castBy: "other", timeLeft: null, ...fields };
}

/**
 * What active spells come to.
 *
 * @param active - The spells.
 * @param overrides - The player's switches.
 * @param others - Effects from a feature.
 * @returns The resolved effects.
 */
function resolve(active: ActiveSpell[], overrides: Record<string, FeatureOverride> = {}, others: MechanicalEffect[] = []): ResolvedEffects {
	const features = others.map((effect) => ({ effect, source: { kind: "feature" as const, key: "f", name: "A feature" } }));
	return resolveSourcedEffects([...features, ...countingSpellEffects(active, ROWS, [{ level: 5 }], overrides)], 5);
}

describe("readSpellText", () => {
	const fire = { value: "fire", label: "Fire" };
	it.each<[ContentSpell, string[], Pick<ActiveSpell, "choice">]>([
		[SPELLS.aid, ["+5 maximum HP"], {}],
		[SPELLS.bane, ["−1d4 to attack rolls", "−1d4 to saving throws"], {}],
		[SPELLS.barkskin, ["Armor Class 17, when it's lower"], {}],
		[SPELLS.bless, ["+1d4 to attack rolls", "+1d4 to saving throws"], {}],
		[SPELLS.divineFavor, ["+1d4 radiant damage with weapons"], {}],
		[SPELLS.fly, ["Fly speed 60 ft"], {}],
		[SPELLS.guidance, ["+1d4 to Stealth checks"], { choice: { value: "stealth", label: "Stealth" } }],
		[SPELLS.haste, ["Speed doubled", "+2 Armor Class", "Advantage on Dexterity saving throws"], {}],
		[SPELLS.mageArmor, ["Armor Class 13 + Dexterity without armor"], {}],
		[SPELLS.magicWeapon, ["+1 to attack rolls with this weapon", "+1 to damage rolls with this weapon"], { choice: { value: "sword", label: "Longsword" } }],
		[SPELLS.passWithoutTrace, ["+10 Stealth"], {}],
		[SPELLS.protectionFromEnergy, ["Resistance: fire"], { choice: fire }],
		[SPELLS.shield, ["+5 Armor Class"], {}],
		[SPELLS.shieldOfFaith, ["+2 Armor Class"], {}],
		[SPELLS.slow, ["Speed halved", "−2 Armor Class", "−2 to Dexterity saving throws"], {}],
	])("reads %#", (spell, lines, cast) => {
		expect(reads(spell, cast)).toEqual(lines);
	});

	it("counts all of Warding Bond, which only names the target in its condition", () => {
		expect(reads(SPELLS.wardingBond).slice(0, 2)).toEqual(["+1 Armor Class", "+1 to all saving throws"]);
		expect(reads(SPELLS.wardingBond)[2]).toBe("Resistance: all damage");
	});

	it("reads advantage on the character's rolls and on attacks against them", () => {
		expect(reads(spellRow("Blur", "Your body becomes blurred. For the duration, any creature has Disadvantage on attack rolls against you.", { range: "Self" }))).toEqual(["Attacks against you: Disadvantage"]);
		expect(reads(spellRow("Foresight", "You touch a willing creature. For the duration, the target has Advantage on D20 Tests, and other creatures have Disadvantage on attack rolls against it."))).toEqual(["Advantage on D20 Tests", "Attacks against you: Disadvantage"]);
		expect(reads(spellRow("Holy Aura", "While in the aura, creatures of your choice have Advantage on all saving throws, and other creatures have Disadvantage on attack rolls against them.", { range: "Self" }))).toEqual(["Advantage on saving throws", "Attacks against you: Disadvantage"]);
		expect(reads(spellRow("Protection from Poison", "For the duration, the target has Advantage on saving throws to avoid or end the Poisoned condition, and it has Resistance to Poison damage."))).toEqual(["Advantage on saving throws to avoid or end the Poisoned condition", "Resistance: poison"]);
		const smite = "The target hit by the strike takes an extra 2d6 Radiant damage from the attack. Until the spell ends, the target sheds Bright Light in a 5-foot radius, attack rolls against it have Advantage, and it can't benefit from the Invisible condition.";
		expect(reads(spellRow("Faerie Light", smite))).toEqual(["Attacks against you: Advantage"]);
		// Cast on oneself, the target is the one who's hit.
		expect(reads(spellRow("Shining Smite", smite, { range: "Self" }))).toEqual([]);
	});

	it("keeps Advantage and Disadvantage of one spell that are for different situations", () => {
		expect(reads(spellRow("Odd Ward", "The target has Advantage on saving throws against spells. The target has Disadvantage on saving throws against poison."))).toEqual(["Advantage on saving throws against spells", "Disadvantage on saving throws against poison"]);
	});

	it("tells the caster from the character in a spell on someone else", () => {
		expect(reads(spellRow("Curse", "You touch a creature. The target has Disadvantage on attack rolls against you."))).toEqual(["Disadvantage on attack rolls against the caster"]);
		expect(reads(spellRow("Ward", "You touch a creature. Other creatures have Disadvantage on attack rolls against you."))).toEqual([]);
	});

	it("leaves out a spell that gives both, depending on how it's cast", () => {
		expect(reads(spellRow("Enlarge/Reduce", "Enlarge. The target also has Advantage on Strength checks and Strength saving throws. Reduce. The target also has Disadvantage on Strength checks and Strength saving throws."))).toEqual([]);
	});

	it("gives advantage with the ability that was picked", () => {
		const choice = { value: "WIS", label: "Wisdom" };
		const enhance = spellRow("Enhance Ability", "You touch a creature and choose Strength, Dexterity, Intelligence, Wisdom, or Charisma. For the duration, the target has Advantage on ability checks using the chosen ability.");
		expect(reads(enhance, { choice })).toEqual(["Advantage on Wisdom checks"]);
		expect(reads(enhance)).toEqual([]);
		const hex = spellRow("Hex", "You place a curse on a creature. Also, choose one ability when you cast the spell. The target has Disadvantage on ability checks made with the chosen ability.");
		expect(spellChoice(hex, [])).toMatchObject({ title: "Ability" });
		expect(spellChoice(hex, [])!.options).toHaveLength(6);
		expect(reads(hex, { choice })).toEqual(["Disadvantage on Wisdom checks"]);
	});

	it("changes nothing until a choice is made", () => {
		expect(reads(SPELLS.protectionFromEnergy)).toEqual([]);
		expect(reads(SPELLS.magicWeapon)).toEqual([]);
		expect(reads(SPELLS.guidance)).toEqual([]);
	});

	it("leaves out what is about the caster, something the spell makes, a form or an option", () => {
		expect(reads(spellRow("Wall", "A wall of stone springs into existence. It has Immunity to Poison damage."))).toEqual([]);
		expect(reads(spellRow("Bond", "You touch a creature. You gain a +1 bonus to AC."))).toEqual([]);
		expect(reads(spellRow("Cloud", "While in this cloud form, a target has a Fly Speed of 300 feet and can hover."))).toEqual([]);
		expect(reads(spellRow("Alter", "Choose one of the following options.\n\nYou gain a +1 bonus to AC.", { range: "Self" }))).toEqual([]);
		expect(reads(spellRow("Nothing", ""))).toEqual([]);
	});

	it("grows with the slot", () => {
		expect(reads(SPELLS.aid, { castLevel: 4 })).toEqual(["+15 maximum HP"]);
		const choice = { value: "sword", label: "Longsword" };
		expect(reads(SPELLS.magicWeapon, { castLevel: 5, choice })[0]).toBe("+2 to attack rolls with this weapon");
		expect(reads(SPELLS.magicWeapon, { castLevel: 9, choice })[0]).toBe("+3 to attack rolls with this weapon");
		expect(castLevelsThatMatter(SPELLS.magicWeapon)).toEqual([2, 3, 6]);
		expect(castLevelsThatMatter(SPELLS.aid)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
		expect(castLevelsThatMatter(SPELLS.bless)).toEqual([1]);
	});
});

describe("spellChoice", () => {
	const sword = [{ id: "sword", name: "Longsword" }];
	it("offers what the text lists, every skill, or the character's weapons", () => {
		expect(spellChoice(SPELLS.protectionFromEnergy, [])).toMatchObject({ title: "Damage type", options: [{ value: "acid", label: "Acid" }, { value: "cold" }, { value: "fire" }, { value: "lightning" }, { value: "thunder" }] });
		expect(spellChoice(SPELLS.guidance, [])!.options).toHaveLength(18);
		expect(spellChoice(SPELLS.magicWeapon, sword)).toMatchObject({ title: "Weapon", options: [{ value: "sword", label: "Longsword" }] });
		const enhance = spellRow("Enhance Ability", "You touch a creature and choose Strength, Dexterity, Intelligence, Wisdom, or Charisma. For the duration, the target has Advantage on ability checks using the chosen ability.");
		expect(spellChoice(enhance, [])).toMatchObject({ title: "Ability", options: [{ value: "STR", label: "Strength" }, { value: "DEX" }, { value: "INT" }, { value: "WIS" }, { value: "CHA" }] });
	});

	it("asks nothing when there's nothing to pick", () => {
		expect(spellChoice(SPELLS.bless, sword)).toBeNull();
	});

	it("says what's missing when the character has no weapon for the spell", () => {
		expect(spellChoice(SPELLS.magicWeapon, [])).toEqual({ title: "Weapon", options: [], none: "This character has no nonmagical weapon for this spell." });
	});

	it("knows which spells are always on the caster", () => {
		expect([SPELLS.shield, spellRow("Aura", "", { range: "Self (30-foot radius)" }), SPELLS.bless].map(isSelfSpell)).toEqual([true, true, false]);
	});
});

describe("spellEffectList", () => {
	it("counts the strongest of two castings of the same spell", () => {
		const active = [on(SPELLS.aid, { id: "a" }), on(SPELLS.aid, { id: "b", castLevel: 3, castBy: "self" })];
		expect(spellEffectList(active, ROWS, [])!.map((e) => e.counts)).toEqual([false, true]);
		expect(resolve(active).flatBonuses.maxHp).toBe(10);
	});

	it("counts one casting of a spell with a choice, the latest of two that are as strong", () => {
		const enhance = spellRow("Enhance Ability", "You touch a creature and choose Strength, Dexterity, Intelligence, Wisdom, or Charisma. For the duration, the target has Advantage on ability checks using the chosen ability.", { level: 2 });
		const rows = { ...ROWS, [enhance.id]: enhance };
		const [dex, cha] = [on(enhance, { id: "a", choice: { value: "DEX", label: "Dexterity" } }), on(enhance, { id: "b", choice: { value: "CHA", label: "Charisma" } })];
		/**
		 * The abilities that get advantage.
		 *
		 * @param active - The castings.
		 * @param overrides - The player's switches.
		 * @returns The abilities.
		 */
		const abilities = (active: ActiveSpell[], overrides: Record<string, FeatureOverride> = {}) => countingSpellEffects(active, rows, [], overrides).map((e) => e.effect.type === "Advantage" && e.effect.ability);
		expect(abilities([dex, cha])).toEqual(["CHA"]);
		expect(abilities([{ ...dex, castLevel: 3 }, cha])).toEqual(["DEX"]);
		expect(abilities([dex, cha], { [spellSourceKey("b")]: { switchedOff: true } })).toEqual(["DEX"]);
		const guided = ["stealth", "arcana"].map((value) => on(SPELLS.guidance, { id: value, choice: { value, label: value } }));
		expect(resolve(guided).diceBonuses.map((d) => d.skillKey)).toEqual(["arcana"]);
		const wards = ["fire", "cold"].map((value) => on(SPELLS.protectionFromEnergy, { id: value, choice: { value, label: value } }));
		expect(resolve(wards).damageResistances).toEqual({ cold: "resistance" });
	});

	it("counts two casters' Magic Weapons on two weapons", () => {
		const active = ["a", "b"].map((id) => on(SPELLS.magicWeapon, { id, choice: { value: id, label: id } }));
		expect(resolve(active).weaponBonuses).toHaveLength(4);
	});

	it("gives each casting its own switches, and a casting that's switched off leaves its place to the next", () => {
		const weapons = ["a", "b"].map((id) => on(SPELLS.magicWeapon, { id, choice: { value: id, label: id } }));
		expect(resolve(weapons, { [spellSourceKey("a")]: { switchedOff: true } }).weaponBonuses.map((b) => b.weaponId)).toEqual(["b", "b"]);
		const aids = [on(SPELLS.aid, { id: "a" }), on(SPELLS.aid, { id: "b", castLevel: 3 })];
		expect(resolve(aids, { [spellSourceKey("b")]: { switchedOff: true } }).flatBonuses.maxHp).toBe(5);
	});

	it("can be switched off by effect or as a whole, and ignores a spell that isn't in the content", () => {
		const key = spellSourceKey("Haste");
		expect(spellOfSource(key)).toBe("Haste");
		expect(spellOfSource("item:x")).toBeNull();
		const active = [on(SPELLS.haste)];
		expect(resolve(active, { [key]: { effectsOff: ["ac:bonus"] } })).toMatchObject({ ac: { bonuses: 0 }, speedFactors: [{ factor: 2 }] });
		expect(resolve(active, { [key]: { switchedOff: true } })).toMatchObject({ ac: { bonuses: 0 }, speedFactors: [] });
		expect(resolve([on(spellRow("Gone", ""))]).parts).toEqual([]);
	});
});

describe("what the numbers come to", () => {
	const leather = item("Leather Armor", { id: "leather", type: "armor", armorType: "light", baseAc: 11 });
	const shield = item("Shield", { id: "shield", type: "armor", armorType: "shield", baseAc: 2 });

	it("Mage Armor replaces the base without armor, and does nothing in armor", () => {
		const r = resolve([on(SPELLS.mageArmor)]);
		expect(armorClass(SCORES, r, [shield])).toMatchObject({ total: 17, parts: [{ label: "Mage Armor", amount: 13 }, { amount: 2 }, { label: "Shield" }] });
		expect(armorClass(SCORES, r, [leather]).total).toBe(13);
	});

	it("Barkskin raises a lower Armor Class to 17, and not a higher one", () => {
		const r = resolve([on(SPELLS.barkskin)]);
		expect(armorClass(SCORES, r, []).parts.at(-1)).toMatchObject({ label: "Barkskin, makes it 17", amount: 5, source: { kind: "spell" } });
		expect(armorClass(SCORES, r, []).total).toBe(17);
		expect(armorClass(SCORES, resolve([on(SPELLS.barkskin), on(SPELLS.mageArmor), on(SPELLS.shieldOfFaith), on(SPELLS.haste)]), []).total).toBe(19);
	});

	it("Haste doubles and Slow halves the Speed, and the other speeds change by as many feet", () => {
		const fly: MechanicalEffect = { type: "SpeedModifier", id: "f", mode: "fly", amount: 50, operation: "set" };
		const climb: MechanicalEffect = { type: "SpeedModifier", id: "c", mode: "climb", amount: 0, operation: "set", equalsWalk: true };
		const hasted = speed(30, resolve([on(SPELLS.haste)], {}, [fly, climb]), 0);
		expect(hasted).toMatchObject({ walk: 60, parts: [{ label: "Species" }, { label: "Haste (×2)", amount: 30 }] });
		expect(hasted.others).toEqual([{ mode: "fly", feet: 80 }, { mode: "climb", feet: 60 }]);
		expect(speed(25, resolve([on(SPELLS.slow)], {}, [fly]), 1)).toMatchObject({ walk: 7, others: [{ mode: "fly", feet: 32 }] });
	});

	it("Slow takes 2 off Dexterity saves only", () => {
		const r = resolve([on(SPELLS.slow)]);
		expect(saveBreakdown("DEX", SCORES, 5, r)).toMatchObject({ total: 0, parts: [{ amount: 2 }, { label: "Slow", amount: -2 }] });
		expect(saveBreakdown("STR", SCORES, 5, r).total).toBe(3);
	});

	it("names the spell and its choice where a number or resistance comes from", () => {
		expect(skillBreakdown("stealth", SCORES, 5, resolve([on(SPELLS.passWithoutTrace)]), [])).toMatchObject({ total: 12, parts: [{}, { label: "Pass without Trace", amount: 10 }] });
		const r = resolve([on(SPELLS.protectionFromEnergy, { choice: { value: "fire", label: "Fire" } })]);
		expect(traitLines(r)[0].entries[0]).toMatchObject({ sources: [{ kind: "spell", name: "Protection from Energy (Fire)" }] });
	});

	it("Divine Favor adds its own damage type to weapons", () => {
		const sword = item("Longsword", { id: "sword", type: "weapon", damageDice: "1d8", damageType: "slashing" });
		const entry = { id: "e", itemContentId: "sword", quantity: 1, equipped: true, attuned: false };
		expect(weaponAttack(entry, sword, SCORES, 5, true, resolve([on(SPELLS.divineFavor)]))!.damage.parts).toMatchObject([
			{ modifier: 3, damageType: "slashing" },
			{ dice: [{ count: 1, sides: 4 }], modifier: 0, damageType: "radiant", from: "Divine Favor" },
		]);
		expect(weaponAttack(entry, sword, SCORES, 5, true, resolve([]))!.damage.parts).toBeUndefined();
	});
});

describe("dice rolled along", () => {
	it("leaves out dice from an imported file that no one could roll", () => {
		/**
		 * Extra dice on attacks.
		 *
		 * @param text - The dice, as the file has them.
		 * @returns The effect.
		 */
		const dice = (text: string): MechanicalEffect => ({ type: "DiceBonus", id: text, target: "attack", dice: text });
		expect(resolve([], {}, ["999999999d6", "1d0", "0d4", "many", "3", "1d4"].map(dice)).diceBonuses.map((b) => b.dice)).toEqual(["1d4"]);
	});

	it("Bless goes with attacks and saves, Guidance with its skill only", () => {
		const dice = resolve([on(SPELLS.bless), on(SPELLS.guidance, { choice: { value: "stealth", label: "Stealth" } })]).diceBonuses;
		/**
		 * The spells that add dice to a roll.
		 *
		 * @param args - The kind of roll and the skill.
		 * @returns Their names.
		 */
		const names = (...args: [Parameters<typeof diceForTest>[1], string?]) => diceForTest(dice, ...args).map((b) => b.source?.name);
		expect(names("attack")).toEqual(["Bless"]);
		expect(names("save")).toEqual(["Bless"]);
		expect(names("check", "stealth")).toEqual(["Guidance (Stealth)"]);
		expect(names("check", "arcana")).toEqual([]);
		expect(names("initiative")).toEqual([]);
	});

	it("rolls each and says so, with Bane taken off", () => {
		jest.spyOn(Math, "random").mockReturnValue(0.5);
		const dice = diceForTest(resolve([on(SPELLS.bless), on(SPELLS.bane)]).diceBonuses, "attack");
		expect(rollBonusDice(dice)).toMatchObject([{ label: "Bless (1d4)", amount: 3, dice: "1d4" }, { label: "Bane (1d4)", amount: -3 }]);
		expect(describeBonusDice(dice)).toBe("Bless adds 1d4 to this roll. Bane takes 1d4 off this roll.");
		expect(describeBonusDice([])).toBeNull();
	});
});
