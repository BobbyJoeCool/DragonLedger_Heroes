/** Unit tests for reading Fight Club 5e exports: what each part of the file becomes, and the message for files that can't be used. */

import { readFightClub } from "../../data/import/fightClub";
import { fightClubSampleText } from "../../data/import/sampleFile";
import { applyFixes } from "../../data/import/match";
import { ImportError, nameId } from "../../data/import/types";
import { CATALOG } from "../helpers/importFixtures";
import { maxHp } from "../../engine/hp";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import type { CharacterBundle } from "../../data/characterExport";

/** What {@link xml} can replace. */
interface Parts {
	name?: string;
	race?: string;
	/** Tags inside the one class, after its name and level. */
	cls?: string;
	className?: string;
	level?: number;
	/** Whole `<class>` tags, replacing the one class. */
	classes?: string;
	background?: string;
	abilities?: string;
	/** Anything else inside `<character>`. */
	rest?: string;
}

/**
 * A character's XML: a level 1 Bard with 10 in every score and 8 hit points, unless changed.
 *
 * @param p - The parts that differ.
 * @returns The `<character>` tag.
 */
function xml(p: Parts = {}): string {
	return `<character><name>${p.name ?? "Vigo"}</name><race><name>Human</name>${p.race ?? ""}</race>${
		p.classes ?? `<class><name>${p.className ?? "Bard"}</name><level>${p.level ?? 1}</level><hd>2</hd><hdCurrent>${p.level ?? 1}</hdCurrent>${p.cls ?? ""}</class>`
	}<background><name>Hermit</name>${p.background ?? ""}</background><abilities>${p.abilities ?? "10,10,10,10,10,10,"}</abilities><hpMax>8</hpMax><hpCurrent>8</hpCurrent>${p.rest ?? ""}</character>`;
}

/**
 * Reads one character.
 *
 * @param p - The parts that differ from {@link xml}'s.
 * @returns The character read.
 */
function read(p: Parts = {}): CharacterBundle {
	return readFightClub(`<pc version="5">${xml(p)}</pc>`).characters[0].bundle;
}

/**
 * A `<feat>` tag.
 *
 * @param name - Its name.
 * @param inside - Tags after its text.
 * @returns The XML.
 */
const feat = (name: string, inside = "") => `<feat><name>${name}</name><text>About ${name}.</text>${inside}</feat>`;

/**
 * The hit points the sheet would show.
 *
 * @param b - The character.
 * @returns The maximum.
 */
function sheetHp(b: CharacterBundle): number {
	const con = Math.floor((b.character.baseAbilityScores.CON - 10) / 2);
	return maxHp(b.hpRolls, con, resolveMechanicalEffects(b.features.flatMap((f) => f.mechanicalEffectsOverride ?? []), 3));
}

it("reads the development sample", () => {
	const [{ bundle: b, portrait }] = readFightClub(fightClubSampleText()).characters;
	expect(b.character).toMatchObject({
		name: "Maestro Brawler",
		raceId: nameId("Hill Dwarf"),
		backgroundId: nameId("Hermit"),
		details: { age: "52" },
		// The species' +2 Constitution and +1 Wisdom are in.
		baseAbilityScores: { STR: 12, DEX: 15, CON: 15, INT: 10, WIS: 15, CHA: 8 },
		classes: [{ classId: nameId("Monk"), subclassId: nameId("Way of the Drunken Master"), level: 3 }],
	});
	// 24 in the file, plus 6 from Tough.
	expect(sheetHp(b)).toBe(30);
	expect(b.state).toMatchObject({ currentHp: 28, hitDiceUsed: { [nameId("Monk")]: 1 }, money: { gp: 25 }, spellSlots: {} });
	expect(b.state.skillEntries.map((s) => [s.id, s.proficiency])).toEqual([["acrobatics", "full"], ["medicine", "full"], ["religion", "full"]]);
	expect(b.state.inventory.map((i) => i.customName)).toEqual(["Quarterstaff", "Engraved Bone Dice"]);
	expect(b.state.inventory[1].custom?.description).toBe("Made from an ogre • lucky.");
	expect(b.features.map((f) => f.name)).toEqual(["Tough", "Martial Arts", "Ki", "Monastic Tradition: Way of the Drunken Master", "Drunken Technique (Way of the Drunken Master)", "Darkvision", "Dwarven Combat Training", "Feature: Discovery"]);
	const ki = b.features.find((f) => f.name === "Ki")!;
	expect(b.settings.featureOverrides).toEqual({ [`custom:${ki.id}`]: { uses: { name: "Ki", max: 3, resetOn: "shortRest" } } });
	expect(b.state.classResources).toEqual({ [`feature:custom:${ki.id}`]: { max: 3, current: 2 } });
	expect(portrait).toMatchObject({ type: "png" });
});

it.each([
	["a feat", { rest: feat("Resilient", "<mod><category>1</category><type>4</type><value>1</value></mod>") }, "WIS", 11],
	["a class level, with Strength's 0 left out", { cls: "<mod><category>1</category><value>2</value></mod>" }, "STR", 12],
	["a class feature", { cls: feat("Primal Champion", "<mod><category>1</category><type>2</type><value>4</value></mod>") }, "CON", 14],
])("adds the ability score increase from %s", (_from, parts, ability, score) => {
	expect(read(parts).character.baseAbilityScores).toMatchObject({ [ability]: score });
});

it("leaves an item's bonus out of the ability scores", () => {
	expect(read({ rest: "<item><name>Gauntlets</name><slot>1</slot><mod><category>1</category><value>4</value></mod></item>" }).character.baseAbilityScores.STR).toBe(10);
});

it.each([
	[1, 6, "10,10,10,10,10,10,"],
	[5, 44, "13,15,12,10,14,8,"],
	[9, 63, "12,15,13,10,14,8,"],
	[20, 21, "10,10,10,10,10,10,"],
])("keeps a level %i character's %i hit points", (level, hp, abilities) => {
	const b = readFightClub(`<pc>${xml({ level, abilities }).replace("<hpMax>8<", `<hpMax>${hp}<`)}</pc>`).characters[0].bundle;
	expect(b.hpRolls).toHaveLength(level);
	expect(Math.min(...b.hpRolls.map((r) => r.rollValue))).toBeGreaterThanOrEqual(1);
	expect(sheetHp(b)).toBe(hp);
});

it("keeps every level's hit points within its die when the total allows it", () => {
	const cls = (name: string, level: number, hd: number) => `<class><name>${name}</name><level>${level}</level><hd>${hd}</hd><hdCurrent>${level}</hdCurrent></class>`;
	const rolls = (hp: number) => readFightClub(`<pc>${xml({ classes: cls("Fighter", 1, 3) + cls("Barbarian", 3, 4) + cls("Wizard", 1, 1) }).replace("<hpMax>8<", `<hpMax>${hp}<`)}</pc>`).characters[0].bundle.hpRolls.map((r) => r.rollValue);
	expect(rolls(52)).toEqual([10, 12, 12, 12, 6]);
	expect(rolls(30)).toEqual([10, 5, 5, 5, 5]);
	// More than the dice can give still adds up.
	expect(rolls(60).reduce((a, b) => a + b)).toBe(60);
});

it("keeps a maximum the sheet's 1 hit point a level would change", () => {
	/**
	 * A level 3 Fighter.
	 *
	 * @param hp - Maximum hit points in the file.
	 * @param con - Constitution.
	 * @param rest - Other tags.
	 * @returns The character read.
	 */
	const fighter = (hp: number, con: number, rest = "") => readFightClub(`<pc>${xml({ className: "Fighter", level: 3, abilities: `10,10,${con},10,10,10,`, rest }).replace("<hpMax>8<", `<hpMax>${hp}<`).replace("<hd>2<", "<hd>3<")}</pc>`).characters[0].bundle;
	const low = fighter(8, 6);
	expect([sheetHp(low), low.state.maxHpOverride]).toEqual([8, null]);
	expect(Math.max(...low.hpRolls.map((r) => r.rollValue))).toBeLessThanOrEqual(10);
	// Three levels can't add up to 2, or to 5 with Constitution 14, so those are fixed (with Tough's 6 in).
	expect(fighter(2, 6).state.maxHpOverride).toBe(2);
	expect(fighter(5, 14, feat("Tough", "<mod><type>9</type><value>6</value></mod>")).state.maxHpOverride).toBe(11);
});

it("keeps initiative and speed bonuses on the features that give them", () => {
	const b = read({ rest: feat("Alert", "<mod><type>12</type><value>5</value></mod>") + feat("Mobile", "<mod><type>13</type><value>10</value></mod>"), cls: feat("Fast Movement", "<mod><type>13</type><value>10</value></mod>") });
	expect(b.features.map((f) => [f.name, f.mechanicalEffectsOverride])).toEqual([
		["Alert", [{ type: "FlatBonus", id: "mod-0", target: "initiative", amount: 5 }]],
		["Mobile", [{ type: "SpeedModifier", id: "mod-0", mode: "walk", amount: 10, operation: "add" }]],
		["Fast Movement", [{ type: "SpeedModifier", id: "mod-0", mode: "walk", amount: 10, operation: "add" }]],
	]);
});

it("reads skills from every source, and Expertise only where the text says so", () => {
	const b = read({
		race: "<proficiency>111</proficiency>",
		background: "<proficiency>117</proficiency><proficiency>4</proficiency>",
		cls: "<proficiency>100</proficiency>" + feat("Deft Explorer", "<text>Your proficiency bonus is doubled.</text><mod><category>4</category><type>11</type></mod>") + feat("Courtier", "<mod><category>4</category><type>13</type></mod>"),
		rest: feat("Skilled", "<proficiency>115</proficiency>"),
	});
	expect(b.state.skillEntries.map((s) => [s.id, s.ability, s.proficiency])).toEqual([
		["acrobatics", "DEX", "full"],
		["perception", "WIS", "expertise"],
		["sleightOfHand", "DEX", "full"],
		["survival", "WIS", "full"],
	]);
});

/**
 * `<spell>` tags.
 *
 * @param list - Each spell's name, level (0 for a cantrip) and whether it's marked prepared.
 * @returns The XML.
 */
const spells = (...list: [string, number, boolean?][]) => list.map(([n, l, p]) => `<spell><name>${n}</name>${l ? `<level>${l}</level>` : ""}${p ? "<prepared>1</prepared>" : ""}</spell>`).join("");

it("reads spells: cantrips always ready, the marked ones prepared, species spells with a free cast", () => {
	const known = read({ cls: spells(["Light", 0], ["Bless", 1, true], ["Bane", 1]), race: "<spellAbility>5</spellAbility>" + spells(["Faerie Fire", 1], ["Thaumaturgy", 0]) }).state.knownSpells;
	expect(known.map((k) => [k.contentId, k.isPrepared, k.usesSlot, k.source])).toEqual([
		["name:Light", true, false, "class"],
		["name:Bless", true, true, "class"],
		["name:Bane", false, true, "class"],
		["name:Faerie Fire", true, true, "racial"],
		["name:Thaumaturgy", true, false, "racial"],
	]);
	expect(known[3]).toMatchObject({ freeCasts: [{ used: 0, max: 1 }], castingAbility: "CHA" });
	expect(known[4].freeCasts).toBeUndefined();
});

it("has a 2014 Bard's known spells ready, but not a Paladin's or a whole class list", () => {
	const five = spells(["A", 1], ["B", 1], ["C", 1], ["D", 1], ["E", 1]);
	const ready = (p: Parts) => read(p).state.knownSpells.filter((k) => k.isPrepared).length;
	expect(ready({ cls: five })).toBe(5);
	expect(ready({ cls: five + spells(["F", 1], ["G", 1]) })).toBe(0);
	expect(ready({ cls: five, className: "Paladin" })).toBe(0);
	// A level 10 Lore Bard's 14, and 2 from Additional Magical Secrets.
	expect(ready({ level: 10, cls: spells(...Array.from({ length: 16 }, (_, i): [string, number] => [`S${i}`, 1])) })).toBe(16);
});

it("reads spell slots and what's left of them", () => {
	const rest = "<slots>3,4,2,0,0,0,0,0,0,0,</slots><slotsCurrent>3,1,9,0,0,0,0,0,0,0,</slotsCurrent>";
	expect(read({ rest }).state.spellSlots).toEqual({ "1": { max: 4, current: 1 }, "2": { max: 2, current: 2 } });
});

it("keeps a Warlock's Pact Magic apart from other slots", () => {
	/**
	 * Slot tags.
	 *
	 * @param most - The slots by level.
	 * @param now - What's left of them.
	 * @returns The XML.
	 */
	const slots = (most: string, now: string) => `<slots>${most}</slots><slotsCurrent>${now}</slotsCurrent>`;
	const pactOnly = { pact: { max: 2, current: 1 } };
	expect(read({ className: "Warlock", rest: slots("2,0,2,0,", "2,0,1,0,") }).state.spellSlots).toEqual(pactOnly);
	expect(read({ className: "Warlock", cls: slots("2,0,2,0,", "2,0,1,0,") }).state.spellSlots).toEqual(pactOnly);
	const both = `<class><name>Bard</name><level>1</level>${slots("2,2,", "2,2,")}</class><class><name>Warlock</name><level>3</level>${slots("2,0,2,", "2,0,1,")}</class>`;
	expect(read({ classes: both, rest: slots("2,2,", "2,1,") }).state.spellSlots).toEqual({ "1": { max: 2, current: 1 }, ...pactOnly });
	// The same, with the pact slots added into the total: at a level of their own, and at the Bard's.
	expect(read({ classes: both, rest: slots("2,2,2,", "2,1,1,") }).state.spellSlots).toEqual({ "1": { max: 2, current: 1 }, ...pactOnly });
	const sameLevel = `<class><name>Bard</name><level>3</level>${slots("2,4,2,", "2,4,2,")}</class><class><name>Warlock</name><level>3</level>${slots("2,0,2,", "2,0,1,")}</class>`;
	expect(read({ classes: sameLevel, rest: slots("2,4,4,", "2,4,2,") }).state.spellSlots).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 2, current: 1 }, ...pactOnly });
	// Two other casters share slots, so theirs come from the table (level 3 together), not from adding their own.
	const three = `<class><name>Cleric</name><level>2</level>${slots("3,3,", "3,3,")}</class>` + both;
	expect(read({ classes: three, rest: slots("5,4,4,", "5,4,3,") }).state.spellSlots).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 2, current: 2 }, ...pactOnly });
	// 2014 rounds a Ranger's half down (level 3 together), 2024 rounds it up (level 4).
	const ranger = (name: string) => `<class><name>${name}</name><level>5</level>${slots("0,4,2,", "0,4,2,")}</class><class><name>Cleric</name><level>1</level>${slots("3,2,", "3,2,")}</class><class><name>Warlock</name><level>3</level>${slots("2,0,2,", "2,0,1,")}</class>`;
	expect(read({ classes: ranger("Ranger"), rest: slots("5,4,4,", "5,4,3,") }).state.spellSlots).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 2, current: 2 }, ...pactOnly });
	expect(read({ classes: ranger("Ranger (One D&amp;D)"), rest: slots("5,4,5,", "5,4,4,") }).state.spellSlots).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 3, current: 3 }, ...pactOnly });
	// Without a total, two casters share the slots of their levels together, minus what each spent.
	const wizard = `<class><name>Wizard</name><level>3</level>${slots("3,4,2,", "3,3,2,")}</class><class><name>Cleric</name><level>1</level>${slots("3,2,", "3,1,")}</class>`;
	expect(read({ classes: wizard }).state.spellSlots).toEqual({ "1": { max: 4, current: 2 }, "2": { max: 3, current: 3 } });
	// Slots only on the whole character: the Wizard's and the pact slots are told apart by the levels.
	const bare = (wizardLevel: number) => `<class><name>Warlock</name><level>3</level></class><class><name>Wizard</name><level>${wizardLevel}</level></class>`;
	expect(read({ classes: bare(1), rest: slots("5,2,2,", "5,1,1,") }).state.spellSlots).toEqual({ "1": { max: 2, current: 1 }, ...pactOnly });
	expect(read({ classes: bare(3), rest: slots("5,4,4,", "5,4,3,") }).state.spellSlots).toEqual({ "1": { max: 4, current: 4 }, "2": { max: 2, current: 1 }, pact: { max: 2, current: 2 } });
	expect(read({ classes: bare(1) }).state.spellSlots).toEqual({});
	// Slots written only on the class still count.
	expect(read({ cls: slots("2,2,", "2,2,") }).state.spellSlots).toEqual({ "1": { max: 2, current: 2 } });
});

it("counts a feat listed twice once, but different increases together", () => {
	const twice = feat("Resilient", "<mod><category>1</category><type>4</type><value>1</value></mod>");
	expect(read({ rest: twice, cls: twice }).character.baseAbilityScores.WIS).toBe(11);
	const asi = feat("Ability Score Improvement", "<mod><category>1</category><type>4</type><value>1</value></mod>");
	expect(read({ cls: asi + asi }).character.baseAbilityScores.WIS).toBe(12);
});

it("lets a container nothing matches hold its contents", () => {
	const { inventory } = read({ rest: "<container><name>Odd Sack</name><ignore>1</ignore><item><name>Anvil</name><weight>50.5</weight></item></container><container><name>Pouch</name></container>" }).state;
	expect(inventory[0].custom).toMatchObject({ type: "Container", capacity: 51, contentsWeightless: true });
	expect(inventory[2].custom).toMatchObject({ capacity: 30 });
	const out = applyFixes(read({ rest: "<container><name>Odd Sack</name><item><name>Anvil</name></item></container>" }), { "item:name:Odd Sack": null, "item:name:Anvil": null }, CATALOG).state.inventory;
	expect(out[1].containerId).toBe(out[0].id);
});

it("reads items with their own details, and what's inside a container", () => {
	const { inventory } = read({
		rest: `<item><name>Moon Blade</name><detail>rare (requires attunment)</detail><text>Glows.</text><text>Hums.</text><type>5</type><slot>2</slot><damage1H>1d8</damage1H><damage2H>1d10</damage2H><damageType>3</damageType><weight>3.0</weight><value>15.5</value></item>
			<item><name>Dart</name><quantity>12</quantity></item><item><text>nameless</text></item>
			<container><label>Pack</label><name>Bag of Holding</name><weight>15.0</weight><item><name>Rope</name></item></container><container><label>Saddlebag</label></container>`,
	}).state;
	expect(inventory[0]).toMatchObject({
		itemContentId: "name:Moon Blade",
		equipped: true,
		attuned: true,
		quantity: 1,
		custom: { type: "Melee weapon", weight: 3, costCp: 1550, description: "rare (requires attunment)\n\nDamage: 1d8, 1d10 two-handed slashing\n\nGlows.\nHums." },
	});
	expect(inventory[1]).toMatchObject({ quantity: 12, equipped: false, attuned: false, custom: { type: "Gear", description: null } });
	expect(inventory.slice(2).map((i) => [i.customName, i.containerId])).toEqual([["Bag of Holding", undefined], ["Rope", inventory[2].id], ["Saddlebag", undefined]]);
});

it("reads coins from coin items, or the starting gold when there are none", () => {
	expect(read({ rest: "<money>110.0</money><item><name>Gold (gp)</name><quantity>130</quantity></item><item><name>Silver (sp)</name><quantity>4</quantity></item>" }).state.money).toEqual({ pp: 0, gp: 130, ep: 0, sp: 4, cp: 0 });
	expect(read({ rest: "<money>12.34</money>" }).state.money).toEqual({ pp: 0, gp: 12, ep: 0, sp: 3, cp: 4 });
});

it("keeps features once, without descriptions and placeholders", () => {
	const b = read({
		race: feat("Age") + feat("Languages"),
		cls: feat("Starting Bard") + feat("Bard College") + feat("Level 3: Bard Subclass: College of Lore") + feat("Expertise") + feat("Expertise") + feat("Ability Score Improvement"),
		background: feat("Description") + feat("Feature: Discovery"),
	});
	expect(b.features.map((f) => [f.name, (f.chosenOptions as { customSource: string }).customSource])).toEqual([
		["Bard Subclass: College of Lore", "Bard"],
		["Expertise", "Bard"],
		["Languages", "Human"],
		["Feature: Discovery", "Hermit"],
	]);
	expect(b.character.classes[0].subclassId).toBe("name:College of Lore");
});

it("works out tracked uses from a formula, and skips dice and counters that never reset", () => {
	/**
	 * A `<tracker>` tag.
	 *
	 * @param label - Its name.
	 * @param formula - Its maximum.
	 * @param reset - Its reset code, or "" for none.
	 * @returns The XML.
	 */
	const tracker = (label: string, formula: string, reset: string) => `<tracker><label>${label}</label><formula>${formula}</formula><value>2</value>${reset && `<resetType>${reset}</resetType>`}</tracker>`;
	const names = ["Sense", "Focus", "Dice", "Save DC", "Weak"];
	const b = read({
		abilities: "10,10,10,10,10,16,",
		cls: names.map((n) => feat(n)).join("") + tracker("Sense", "1+%6", "2") + tracker("Focus", "%8+1", "1") + tracker("Dice", "1n8", "2") + tracker("Save DC", "8+%8", "") + tracker("Weak", "%1", "2"),
	});
	expect(Object.values(b.settings.featureOverrides!).map((o) => [o.uses!.name, o.uses!.max, o.uses!.resetOn])).toEqual([["Sense", 4, "longRest"], ["Focus", 3, "shortRest"], ["Weak", 1, "longRest"]]);
	expect(Object.values(b.state.classResources)).toEqual([{ max: 4, current: 2 }, { max: 3, current: 2 }, { max: 1, current: 1 }]);
});

it("keeps the player's own counters without a feature, but not a class's", () => {
	const tracker = (label: string) => `<tracker><label>${label}</label><formula>3</formula><value>1</value><resetType>2</resetType></tracker>`;
	const b = read({ cls: feat("Call the Hunt (Path of the Beast)") + tracker("Call the Hunt") + tracker("Psionic Energy"), rest: tracker("Hero Points") });
	expect(b.features.map((f) => f.name)).toEqual(["Call the Hunt (Path of the Beast)", "Hero Points"]);
	expect(Object.values(b.settings.featureOverrides!).map((o) => o.uses!.name)).toEqual(["Call the Hunt (Path of the Beast)", "Hero Points"]);
	expect(b.state.classResources[`feature:custom:${b.features[1].id}`]).toEqual({ max: 3, current: 1 });
});

it("adds Unconscious at 0 hit points", () => {
	const b = readFightClub(`<pc>${xml().replace("<hpCurrent>8</hpCurrent>", "")}</pc>`).characters[0].bundle;
	expect(b.state.currentHp).toBe(0);
	expect(b.state.conditions).toHaveLength(1);
	expect(read().state.conditions).toEqual([]);
});

it("reads several classes, with hit dice and hit points for each", () => {
	/**
	 * A `<class>` tag.
	 *
	 * @param name - The class.
	 * @param level - Its level.
	 * @param hd - Its hit die code.
	 * @param left - Hit dice left ("" for none, as the file does).
	 * @returns The XML.
	 */
	const cls = (name: string, level: number, hd: number, left: string) => `<class><name>${name}</name><level>${level}</level><hd>${hd}</hd>${left && `<hdCurrent>${left}</hdCurrent>`}</class>`;
	const b = read({ classes: cls("Fighter 2024", 2, 3, "1") + cls("Wizard (One D&amp;D)", 1, 1, "") });
	expect(b.character.classes.map((c) => [c.classId, c.level, c.order])).toEqual([["name:Fighter", 2, 0], ["name:Wizard", 1, 1]]);
	expect(b.hpRolls.map((r) => r.classId)).toEqual(["name:Fighter", "name:Fighter", "name:Wizard"]);
	expect(b.state.hitDiceUsed).toEqual({ [nameId("Fighter")]: 1, [nameId("Wizard")]: 1 });
	expect(() => read({ level: 21 })).toThrow("above level 20");
	expect(() => read({ classes: cls("Bard", 1, 2, "1") + cls("Bard (Heavy Metal)", 1, 2, "1") })).toThrow("same class twice");
	expect(() => read({ classes: cls("Bard", 15, 2, "1") + cls("Monk", 15, 2, "1") })).toThrow("above level 20");
});

it("keeps a separate original, with its own picture, for each character", () => {
	const image = (uid: number) => `<imageData><uid>${uid}</uid><encoded>/9j/${uid}000</encoded></imageData>`;
	const text = `<?xml version="1.0"?><pc version="5">${xml({ rest: "<imageData><uid>7</uid></imageData>" })}${xml({ name: "Bea", rest: "<imageData><uid> 8 </uid></imageData>" }).replace("<character>", '<character id="b" >')}${xml({ name: "" })}${image(7)}${image(8)}</pc>`;
	const out = readFightClub(text);
	expect(out.problems).toEqual(["A character in this file has no name."]);
	expect(out.characters.map((c) => [c.bundle.character.name, c.portrait?.base64])).toEqual([["Vigo", "/9j/7000"], ["Bea", "/9j/8000"]]);
	const again = readFightClub(out.characters[1].original).characters;
	expect(again.map((c) => [c.bundle.character.name, c.portrait?.base64])).toEqual([["Bea", "/9j/8000"]]);
});

it("isn't misled by a closing tag inside a text or a comment when it splits the file", () => {
	const text = `<pc>${xml({ race: "<!-- </character> --><feat><name>Lore</name><text><![CDATA[Ends with </character>]]></text></feat>" })}${xml({ name: "Bea" })}</pc>`;
	const again = readFightClub(readFightClub(text).characters[0].original).characters;
	expect(again.map((c) => [c.bundle.character.name, c.bundle.features[0].description])).toEqual([["Vigo", "Ends with </character>"]]);
});

it.each([
	["another kind of picture", "R0lGODdh"],
	["broken data", "/9j/<b/>"],
	["characters base64 doesn't have", "/9j/!!!!"],
])("goes without a portrait for %s", (_what, encoded) => {
	const text = `<pc>${xml({ rest: "<imageData><uid>7</uid></imageData>" })}<imageData><uid>7</uid><encoded>${encoded}</encoded></imageData></pc>`;
	expect(readFightClub(text).characters[0].portrait).toBeUndefined();
});

it.each([
	["not XML", '{"name":"Drake"}', "isn't a Fight Club 5e character export"],
	["an empty file", "", "isn't a Fight Club 5e character export"],
	["other XML", "<html><body>Hi</body></html>", "isn't a Fight Club 5e character export"],
	["a file with a DOCTYPE", `<!DOCTYPE pc [<!ENTITY a "b">]><pc>${xml()}</pc>`, "isn't a Fight Club 5e character export"],
	["a file cut short in a tag", fightClubSampleText().slice(0, 900) + "</na", "cut short"],
	["a file cut short after everything required", fightClubSampleText().split("</abilities>")[0] + "</abilities>", "cut short"],
	["a compendium", "<compendium><item><name>Rope</name></item></compendium>", "compendium"],
	["a Game Master export", "<characters><pc><name>Drake</name></pc></characters>", "Game Master"],
	["no characters", "<pc></pc>", "isn't a Fight Club 5e character export"],
	["a character without a class", `<pc>${xml({ classes: "" })}</pc>`, "has no class"],
	["a character without scores", `<pc>${xml({ abilities: "10,10" })}</pc>`, "missing ability scores"],
])("rejects %s with a message for the player", (_name, text, message) => {
	expect(() => readFightClub(text)).toThrow(ImportError);
	expect(() => readFightClub(text)).toThrow(message);
});
