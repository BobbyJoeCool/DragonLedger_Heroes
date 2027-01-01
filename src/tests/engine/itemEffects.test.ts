/**
 * Tests for what items do to the sheet's numbers (#98): reading the SRD's own
 * sentences, when an effect counts (worn, held, carried, attuned, switched
 * off, twice the same item), and what the numbers come to with each source named.
 */

import { effectiveAbilityScores } from "../../engine/abilities";
import { describeEffect } from "../../engine/effectText";
import { resolveSourcedEffects, type ResolvedEffects } from "../../engine/mechanicalEffects";
import { countingItemEffects, entryOfSource, itemEffectList, itemSourceKey, readItemText } from "../../engine/itemEffects";
import { armorClass, initiativeBreakdown, scoreBreakdown, traitLines, weaponAttack } from "../../engine/sheetStats";
import { abilityCheckBreakdown, saveBreakdown } from "../../engine/skills";
import type { FeatureOverride, InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
import type { MechanicalEffect } from "../../types/mechanicalEffects";
import { item } from "../helpers/equipmentItems";

const BASE = { STR: 10, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 10 };
const CLASSES = [{ level: 5 }];
const PROTECTION = "You gain a +1 bonus to Armor Class and saving throws while you wear this cloak.";
const WEAPON = "You have a bonus to attack rolls and damage rolls made with this magic weapon. The bonus is determined by the weapon's rarity.";
const BELT = `While wearing this belt, your Strength changes to a score granted by the belt. The type of giant determines the score (see the table below).

| Belt | Str. | Rarity |
|------|------|--------|
| Belt of Giant Strength (hill) | 21 | Rare |
| Belt of Giant Strength (frost or stone) | 23 | Very Rare |`;

/** The items the tests put in an inventory, by id. */
const ITEMS: Record<string, ContentItem> = Object.fromEntries(
	[
		item("Cloak of Protection", { id: "cloak", type: "wondrous-item", requiresAttunement: true, description: PROTECTION }),
		item("Ring of Protection", { id: "ring", type: "ring", requiresAttunement: true, description: PROTECTION.replace("cloak", "ring") }),
		item("Amulet of Health", { id: "amulet", requiresAttunement: true, description: "Your Constitution is 19 while you wear this amulet. It has no effect on you if your Constitution is 19 or higher without it." }),
		item("Luckstone", { id: "luck", requiresAttunement: true, description: "While this polished agate is on your person, you gain a +1 bonus to ability checks and saving throws." }),
		item("Bracers of Defense", { id: "bracers", requiresAttunement: true, description: "While wearing these bracers, you gain a +2 bonus to Armor Class if you are wearing no armor and using no Shield." }),
		item("Longsword (+1)", { id: "sword", type: "weapon", damageDice: "1d8", damageType: "slashing", description: WEAPON }),
		item("Goggles of Night", { id: "goggles", description: "While wearing these dark lenses, you have Darkvision out to 60 feet. If you already have Darkvision, wearing the goggles increases its range by 60 feet." }),
		item("Shield", { id: "shield", type: "armor", armorType: "shield", baseAc: 2 }),
	].map((i) => [i.id, i]),
);

/**
 * An inventory entry, worn and attuned unless said otherwise.
 *
 * @param itemContentId - The item.
 * @param fields - Fields to change.
 * @returns The entry; its id is the item's unless given.
 */
function has(itemContentId: string, fields: Partial<InventoryEntry> = {}): InventoryEntry {
	return { id: itemContentId, itemContentId, quantity: 1, equipped: true, attuned: true, ...fields };
}

/**
 * The words for everything a text does.
 *
 * @param description - The item's text.
 * @param fields - Its name and other fields.
 * @returns "effect [when it counts]" for each.
 */
function reads(description: string, fields: Partial<ContentItem> = {}): string[] {
	const ctx = { level: 5, classLevel: null, gainedAt: null, tableValue: null, classLevels: new Map() };
	return readItemText(item(fields.name ?? "Thing", { ...fields, description }), "e", ctx).map(({ effect, use }) => `${describeEffect(effect, 5)} [${use}]`);
}

/**
 * What an inventory comes to.
 *
 * @param inventory - The entries.
 * @param overrides - The player's switches.
 * @param others - Effects from features.
 * @returns The resolved effects.
 */
function resolve(inventory: InventoryEntry[], overrides: Record<string, FeatureOverride> = {}, others: MechanicalEffect[] = []): ResolvedEffects {
	const features = others.map((effect) => ({ effect, source: { kind: "feature" as const, key: "f", name: "A feature" } }));
	return resolveSourcedEffects([...features, ...countingItemEffects(inventory, ITEMS, CLASSES, overrides)], 5, {});
}

describe("reading an item's text", () => {
	it("reads the SRD's sentences", () => {
		expect(reads(PROTECTION)).toEqual(["+1 Armor Class [worn]", "+1 to all saving throws [worn]"]);
		expect(reads(ITEMS.amulet.description!)).toEqual(["Constitution 19, when it's lower [worn]"]);
		expect(reads(ITEMS.luck.description!)).toEqual(["+1 to ability checks [carried]", "+1 to all saving throws [carried]"]);
		expect(reads(ITEMS.bracers.description!)).toEqual(["+2 Armor Class without armor or a shield [worn]"]);
		expect(reads("You have a Swim Speed of 40 feet while wearing this ring.")).toEqual(["Swim speed 40 ft [worn]"]);
	});

	it("takes a magic weapon's or armor's bonus from its name", () => {
		expect(reads(WEAPON, { name: "Longsword (+2)", type: "weapon", damageDice: "1d8" })).toEqual(["+2 to attack rolls with this weapon [attack]", "+2 to damage rolls with this weapon [attack]"]);
		expect(reads("You have a bonus to Armor Class while wearing this armor. The bonus is determined by its rarity.", { name: "Chain Mail (+3)" })).toEqual(["+3 Armor Class [worn]"]);
		// Without a number in the name there is no bonus to give.
		expect(reads(WEAPON, { name: "Longsword", type: "weapon", damageDice: "1d8" })).toEqual([]);
	});

	it("finds a belt's Strength in the row with its name", () => {
		expect(reads(BELT, { name: "Belt of Giant Strength (Hill)" })).toEqual(["Strength 21, when it's lower [worn]"]);
		expect(reads(BELT, { name: "Belt of Giant Strength (Frost or Stone)" })).toEqual(["Strength 23, when it's lower [worn]"]);
		expect(reads(BELT, { name: "Belt of Nobody" })).toEqual([]);
	});

	it("reads a list of benefits, and the parts of a sentence it knows", () => {
		const arachnida =
			"While wearing it, you gain the following benefits. Poison Resistance. You have Resistance to Poison damage. Spider Climb. You have a Climb Speed equal to your Speed and can move up, down, and across vertical surfaces and along ceilings, while leaving your hands free.";
		expect(reads(arachnida)).toEqual(["Resistance: poison [worn]", "Climb speed equal to your Speed [worn]"]);
		const scarab = "This beetle-shaped medallion provides three benefits while it is on your person. Defense. You gain a +1 bonus to Armor Class. Spell Resistance. You have Advantage on saving throws against spells.";
		expect(reads(scarab)).toEqual(["+1 Armor Class [carried]", "Advantage on saving throws against spells [carried]"]);
	});

	it("reads advantage, also when the sentence is about the item or an attacker", () => {
		expect(reads("While you wear this cloak, Wisdom (Perception) checks made to perceive you have Disadvantage, and you have Advantage on Dexterity (Stealth) checks.")).toEqual(["Advantage on Stealth checks [worn]"]);
		expect(reads("The robe gives you Advantage on Wisdom (Perception) checks that rely on sight.")).toEqual(["Advantage on Perception checks that rely on sight [worn]"]);
		expect(reads("While you wear this cloak, it magically projects an illusion, causing any creature to have Disadvantage on attack rolls against you. If you take damage, the property ceases to function until the start of your next turn. This property is suppressed while your Speed is 0.")).toEqual(["Attacks against you: Disadvantage unless you took damage since your last turn or your Speed is 0 [worn]"]);
		expect(reads("While holding this Shield, you have Advantage on saving throws against spells and other magical effects, and spell attack rolls have Disadvantage against you.")).toEqual([
			"Advantage on saving throws against spells and other magical effects [worn]",
			"Attacks against you: Disadvantage on spell attack rolls [worn]",
		]);
		const warning = "As long as this weapon is within your reach and you are attuned to it, you and allies within 30 feet of you gain the following benefits.\n\n**Supernatural Readiness.** Each subject has Advantage on its Initiative rolls.";
		expect(reads(warning)).toEqual(["Advantage on Initiative [carried]"]);
	});

	it("offers advantage for a situation after something temporary, and doesn't count the kind that's always on", () => {
		const avenger = "When you hit a Fiend with it, that creature takes an extra 2d10 Radiant damage. You and all creatures Friendly to you in the Emanation have Advantage on saving throws against spells.";
		expect(reads(avenger)).toEqual(["Advantage on saving throws against spells [worn]"]);
		expect(reads("As a Bonus Action, you can light it for 1 hour. You have Advantage on ability checks.")).toEqual([]);
		const reaction = "If you fail a saving throw, you can take a Reaction to expend 1 charge. You have Advantage on saving throws against spells.";
		expect(reads(reaction)).toEqual(["Advantage on saving throws against spells [worn]"]);
	});

	it("doesn't offer advantage that has to be turned on first", () => {
		expect(reads("You can take a Bonus Action to activate it for 1 minute. You have Advantage on saving throws against spells.")).toEqual([]);
		expect(reads("While the ring glows, it sheds light. You have Advantage on saving throws against spells.")).toEqual([]);
	});

	it("keeps a requirement the app can't check after \"within your reach\"", () => {
		expect(reads("As long as this weapon is within your reach and in dim light, you gain a +1 bonus to Armor Class.")).toEqual([]);
		expect(reads("As long as this weapon is within your reach, you gain a +1 bonus to Armor Class.")).toEqual(["+1 Armor Class [carried]"]);
	});

	it("gives Disadvantage on Stealth in armor that's marked with it, except Mithral", () => {
		expect(reads("", { stealthDisadvantage: true })).toEqual(["Disadvantage on Stealth checks [worn]"]);
		expect(reads("Mithral is a light, flexible metal. If the armor normally imposes Disadvantage on Dexterity (Stealth) checks or has a Strength requirement, the mithral version of the armor doesn\u2019t.", { stealthDisadvantage: true })).toEqual([]);
	});

	it("reads a condition the sheet knows, and leaves one it doesn't as text", () => {
		expect(reads("When you roll Initiative, you can add your Proficiency Bonus to the roll.")).toHaveLength(1);
		expect(reads("While you're wearing armor, you gain a +1 bonus to Armor Class.")).toEqual(["+1 Armor Class in armor [worn]"]);
		expect(reads("You gain a +1 bonus to Armor Class while you wear this cloak and are in dim light.")).toEqual([]);
		expect(reads("While wearing this cloak and standing in dim light, you gain a +1 bonus to Armor Class.")).toEqual([]);
		expect(reads("While wearing this suit of magic armor, you gain a +1 bonus to saving throws.")).toHaveLength(1);
	});

	it("leaves a weapon's bonus as text when it only lasts a while", () => {
		const flaring = "You can take a Bonus Action to make this weapon burn for 1 minute. You gain a +2 bonus to attack rolls and damage rolls made with this weapon.";
		expect(reads(flaring, { type: "weapon", damageDice: "1d8" })).toEqual([]);
	});

	it("leaves out what has to be turned on, doesn't last, or needs a choice", () => {
		expect(reads("While wearing the boots, you can take a Magic action to expend 1 charge, gaining a Fly Speed of 30 feet for 1 hour.")).toEqual([]);
		expect(reads("When you drink this potion, your Strength is 21 for 1 hour.")).toEqual([]);
		expect(reads("You have Resistance to one damage type while wearing this ring. The gemstone in the ring indicates the type.")).toEqual([]);
		expect(reads("While you wear these boots, you can take a Bonus Action to click the boots' heels together. If you do, the boots double your Speed.")).toEqual([]);
		expect(reads("A sturdy rope, 50 feet long.")).toEqual([]);
	});
});

describe("when an item's effects count", () => {
	it("needs the item worn and attuned", () => {
		/**
		 * How many effects of a cloak count.
		 *
		 * @param fields - The entry's fields.
		 * @returns The number.
		 */
		const counting = (fields: Partial<InventoryEntry>) => countingItemEffects([has("cloak", fields)], ITEMS, CLASSES).length;
		expect(counting({})).toBe(2);
		expect(counting({ equipped: false })).toBe(0);
		expect(counting({ attuned: false })).toBe(0);
		// The effects are still listed, so they can be shown as waiting.
		expect(itemEffectList([has("cloak", { equipped: false })], ITEMS, CLASSES).map((e) => e.counts)).toEqual([false, false]);
	});

	it("lets a Luckstone count from the pack, but not without attunement", () => {
		expect(countingItemEffects([has("luck", { equipped: false })], ITEMS, CLASSES)).toHaveLength(2);
		expect(countingItemEffects([has("luck", { attuned: false })], ITEMS, CLASSES)).toHaveLength(0);
	});

	it("counts two of the same item once, and two different ones both", () => {
		expect(resolve([has("cloak"), has("cloak", { id: "cloak2" })]).ac.bonuses).toBe(1);
		expect(resolve([has("cloak"), has("ring")]).ac.bonuses).toBe(2);
		// Nor does one that's switched off.
		expect(resolve([has("cloak"), has("cloak", { id: "cloak2" })], { [itemSourceKey("cloak")]: { switchedOff: true } }).ac.bonuses).toBe(1);
		// The one that isn't worn doesn't stand in the way of the one that is.
		expect(resolve([has("cloak", { equipped: false }), has("cloak", { id: "cloak2" })]).ac.bonuses).toBe(1);
	});

	it("follows the switches of that item only", () => {
		const list = itemEffectList([has("cloak"), has("ring")], ITEMS, CLASSES);
		const ac = list[0].effectKey;
		const one = resolve([has("cloak"), has("ring")], { [itemSourceKey("cloak")]: { effectsOff: [ac] } });
		expect([one.ac.bonuses, one.flatBonuses.savingThrowAll]).toEqual([1, 2]);
		const all = resolve([has("cloak"), has("ring")], { [itemSourceKey("cloak")]: { switchedOff: true } });
		expect([all.ac.bonuses, all.flatBonuses.savingThrowAll]).toEqual([1, 1]);
	});

	it("reads a custom item by its own text", () => {
		const custom = has("custom", { id: "x", customName: "Lucky Coat", custom: { weight: 1, description: PROTECTION } as never, attuned: false });
		expect(resolve([custom]).ac.bonuses).toBe(1);
	});

	it("finds the entry behind a line", () => {
		const inventory = [has("cloak", { id: "a" }), has("shield", { id: "b" })];
		expect(entryOfSource(inventory, itemSourceKey("a"))?.id).toBe("a");
		// The shield itself is known by its content id.
		expect(entryOfSource(inventory, "shield")?.id).toBe("b");
		expect(entryOfSource(inventory, itemSourceKey("gone"))).toBeUndefined();
	});
});

describe("the numbers", () => {
	it("names the item on Armor Class, saves and checks", () => {
		const r = resolve([has("cloak"), has("luck")]);
		const ac = armorClass(BASE, r, []);
		expect(ac.total).toBe(13);
		expect(ac.parts.at(-1)).toMatchObject({ label: "Cloak of Protection", amount: 1, source: { kind: "item", key: "item:cloak" } });
		expect(saveBreakdown("STR", BASE, 5, r)).toMatchObject({ total: 2 });
		expect(abilityCheckBreakdown("STR", BASE, r).parts.map((p) => [p.label, p.amount])).toEqual([
			["Strength modifier", 0],
			["Luckstone", 1],
		]);
		// Initiative is a Dexterity check.
		expect(initiativeBreakdown(BASE, r).total).toBe(3);
	});

	it("gives Bracers of Defense only without armor and shield", () => {
		const r = resolve([has("bracers")]);
		expect(armorClass(BASE, r, []).total).toBe(14);
		expect(armorClass(BASE, r, [ITEMS.shield]).total).toBe(14); // 12 and the shield's 2, no bracers
	});

	it("raises a score to the item's, after everything else, and never lowers it", () => {
		const r = resolve([has("amulet")]);
		expect(effectiveAbilityScores(BASE, r).CON).toBe(19);
		expect(effectiveAbilityScores({ ...BASE, CON: 20 }, r).CON).toBe(20);
		const more = resolve([has("amulet")], {}, [{ type: "AbilityScoreBonus", id: "b", ability: "CON", amount: 2 }]);
		expect(effectiveAbilityScores(BASE, more).CON).toBe(19);
		const lines = scoreBreakdown("CON", BASE, more);
		expect(lines.total).toBe(19);
		expect(lines.parts.reduce((sum, p) => sum + p.amount, 0)).toBe(19);
		expect(lines.parts.at(-1)?.label).toBe("Amulet of Health, makes it 19");
	});

	it("adds a magic weapon's bonus to its own attack only, in hand or not", () => {
		const r = resolve([has("sword", { equipped: false }), has("sword", { id: "other", equipped: false })]);
		expect(r.weaponBonuses.filter((b) => b.weaponId === "sword")).toHaveLength(2);
		expect(r.flatBonuses.attackRoll).toBe(0);
		const attack = weaponAttack(has("sword"), ITEMS.sword, BASE, 5, false, r)!;
		expect(attack.hit.parts.at(-1)).toMatchObject({ label: "Longsword (+1)", amount: 1, source: { key: "item:sword" } });
		expect([attack.hit.total, attack.damage.modifier]).toEqual([1, 1]);
		// Another sword, without the bonus, stays as it was.
		expect(weaponAttack(has("plain"), { ...ITEMS.sword, id: "plain" }, BASE, 5, false, r)!.hit.total).toBe(0);
	});

	it("lengthens Darkvision the character already has", () => {
		/**
		 * The senses line.
		 *
		 * @param r - The effects.
		 * @returns Its labels.
		 */
		const senses = (r: ResolvedEffects) => traitLines(r).find((l) => l.kind === "sense")?.entries.map((e) => e.label);
		expect(senses(resolve([has("goggles")]))).toEqual(["Darkvision 60 ft"]);
		expect(senses(resolve([has("goggles")], {}, [{ type: "SenseGrant", id: "d", sense: "darkvision", range: 60, operation: "max" }]))).toEqual(["Darkvision 120 ft"]);
	});

	it("lists resistances with every source, and nothing when there are none", () => {
		const cold: MechanicalEffect = { type: "DamageResistance", id: "c", damageTypes: ["cold"], level: "resistance" };
		const lines = traitLines(resolve([], {}, [cold, { ...cold, id: "c2" }]));
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatchObject({ kind: "resistance", entries: [{ label: "Cold" }] });
		expect(traitLines(resolve([]))).toEqual([]);
		// A blank type from an imported file is nothing to show.
		expect(traitLines(resolve([], {}, [{ ...cold, damageTypes: ["", " "] }]))).toEqual([]);
	});
});
