/** Unit tests for reading Dragon Ledger JSON: good files round-trip, broken ones give a clear message or lose only the broken part. */

import { EXPORT_VERSION } from "../../data/characterExport";
import { readDragonLedger } from "../../data/import/dragonLedger";
import { loreBardSampleText, sampleFileText } from "../../data/import/sampleFile";
import { ImportError } from "../../data/import/types";
import { OLD, bundle, fileText, state } from "../helpers/importFixtures";

/**
 * Reads a file holding one character with some raw fields replaced.
 *
 * @param change - Edits the parsed character entry in place.
 * @returns The character read.
 */
function readChanged(change: (raw: any) => void) {
	const file = JSON.parse(fileText(bundle()));
	change(file.characters[0]);
	return readDragonLedger(JSON.stringify(file)).characters[0].bundle;
}

/** A choice left for later. */
const OPEN_SLOT = { key: "srd_paladin:asi:4", kind: "asi", classId: "srd_paladin", level: 4, count: 1, featureId: "pal_asi" };

it("reads back everything an export holds", () => {
	const full = bundle(
		{
			state: state({
				inventory: [{ id: "i1", itemContentId: "srd_rope", quantity: 2, equipped: false, attuned: false }],
				knownSpells: [{ contentId: "srd_bless", isPrepared: true, source: "class", sourceClassId: "srd_paladin", usesSlot: true }],
				spellSlots: { "1": { current: 1, max: 2 } },
				money: { pp: 0, gp: 7, ep: 0, sp: 0, cp: 3 },
				numberOverrides: { armorClass: 18, "slots:1": 2 },
				activeSpells: [{ id: "a1", spellId: "srd_bless", name: "Bless", castBy: "other", timeLeft: { amount: 8, unit: "rounds" } }],
			}),
			notes: [{ id: OLD.note, characterId: OLD.character, title: "Phandalin", body: "Met Gundren", sortOrder: 0, updatedAt: 5, tags: ["Session"], pinned: true, noteDate: 9, sessionNumber: 1 }],
			settings: { levelUpHp: "roll", spellLists: { wizard: "all", bard: 3 as never }, openChoices: [{ slot: OPEN_SLOT, characterLevel: 4, turnedDown: true }, { slot: { key: 1 } }] },
		},
		{ details: { alignment: "Lawful Good", cardMarble: false } },
	);
	const [{ bundle: read }] = readDragonLedger(fileText(full)).characters;
	expect(read.state).toEqual(full.state);
	expect(read.character).toMatchObject({ name: "Drake", raceId: "srd_dwarf", baseAbilityScores: full.character.baseAbilityScores, details: { alignment: "Lawful Good", cardMarble: false } });
	expect(read.notes[0]).toMatchObject({ title: "Phandalin", tags: ["Session"], pinned: true, noteDate: 9, sessionNumber: 1 });
	expect(read.hpRolls).toHaveLength(1);
	expect(read.settings).toEqual({ levelUpHp: "roll", spellLists: { wizard: "all" }, openChoices: [{ slot: OPEN_SLOT, characterLevel: 4, turnedDown: true }] });
});

it("reads the development sample, and a file that starts with a byte-order mark", () => {
	expect(readDragonLedger(`\uFEFF${sampleFileText()}`).characters[0].bundle.character.name).toBe("Maestro Import");
});

it("keeps a separate original for each character that can be read again on its own", () => {
	const read = readDragonLedger(fileText(bundle(), bundle({}, { name: "Vigo" }))).characters;
	expect(read.map((r) => r.bundle.character.name)).toEqual(["Drake", "Vigo"]);
	expect(readDragonLedger(read[1].original).characters.map((r) => r.bundle.character.name)).toEqual(["Vigo"]);
});

it("leaves drafts out", () => {
	const draft = bundle({}, { name: "Half done", isDraft: true });
	expect(readDragonLedger(fileText(draft, bundle())).characters).toHaveLength(1);
	expect(() => readDragonLedger(fileText(draft))).toThrow("no finished characters");
});

it.each([
	["not JSON", "<pc></pc>", "isn't Dragon Ledger JSON"],
	["a cut-short file", fileText(bundle()).slice(0, 200), "cut short"],
	["another app's JSON", '{"name":"Drake"}', "isn't a Dragon Ledger character export"],
	["JSON null", "null", "isn't a Dragon Ledger character export"],
	["a newer version", fileText(bundle()).replace(`"version":${EXPORT_VERSION}`, `"version":${EXPORT_VERSION + 1}`), "newer version"],
	["no characters", fileText(), "no finished characters"],
])("rejects %s with a message for the player", (_name, text, message) => {
	expect(() => readDragonLedger(text)).toThrow(ImportError);
	expect(() => readDragonLedger(text)).toThrow(message);
});

it("rejects a character without a name, class or ability scores, a repeated class, or a level over 20", () => {
	expect(() => readChanged((r) => (r.character.name = "  "))).toThrow("no name");
	expect(() => readChanged((r) => (r.character.classes = []))).toThrow("no class");
	expect(() => readChanged((r) => delete r.character.baseAbilityScores.WIS)).toThrow("WIS");
	expect(() => readChanged((r) => r.character.classes.push(r.character.classes[0]))).toThrow("same class twice");
	expect(() => readChanged((r) => (r.character.classes[0].level = 21))).toThrow("above level 20");
});

it("drops broken entries and fixes out-of-range numbers instead of failing", () => {
	const read = readChanged((r) => {
		r.state.inventory = [null, { id: "x" }, { id: "ok", itemContentId: "srd_rope", quantity: "two", containerId: "gone" }, { id: "c", itemContentId: "custom", custom: { weight: -3 } }];
		r.state.exhaustionLevel = 99;
		r.state.currentHp = "lots";
		r.state.spellSlots = { "1": { current: 9, max: 2 }, "2": "none" };
		r.state.skillEntries = [{ id: "arcana", kind: "skill", baseKey: "arcana", ability: "LUCK", proficiency: "super" }];
		r.features = [{ name: "Lucky", grantSource: "magic", mechanicalEffectsOverride: "x" }, { description: "nameless" }];
		r.character.details = { faith: 7, bonds: "Family" };
		r.character.portraitUri = "file:///someone/elses/phone.png";
		delete r.settings;
		delete r.notes;
	});
	expect(read.state.inventory).toEqual([
		{ id: "ok", itemContentId: "srd_rope", quantity: 1, equipped: false, attuned: false },
		{ id: "c", itemContentId: "custom", quantity: 1, equipped: false, attuned: false, custom: { type: "Gear", weight: 0, costCp: 0, description: null } },
	]);
	expect(read.state).toMatchObject({ exhaustionLevel: 6, currentHp: 0, spellSlots: { "1": { current: 2, max: 2 } } });
	expect(read.state.spellSlots["2"]).toBeUndefined();
	expect(read.state.skillEntries[0]).toMatchObject({ ability: "STR", proficiency: null });
	expect(read.features).toHaveLength(1);
	expect(read.features[0]).toMatchObject({ grantSource: "manual", mechanicalEffectsOverride: null });
	expect(read.character).toMatchObject({ details: { bonds: "Family" }, portraitUri: null });
	expect(read.settings).toEqual({});
	expect(read.notes).toEqual([]);
});

it("reads a character whose play state is missing as a fresh one", () => {
	expect(readChanged((r) => delete r.state).state).toEqual(state({ currentHp: 0 }));
});

it("drops broken names, settings and pins the sheet would trip over", () => {
	const read = readChanged((r) => {
		r.state.inventory = [{ id: "a", itemContentId: "srd_rope", customName: 7, charges: "many" }];
		r.state.knownSpells = [{ contentId: "srd_bless", freeCasts: 3, castingAbility: "LUCK" }];
		r.state.quickAccessPins = [{ id: "p", pinType: "portal", referenceId: "x", label: "X" }];
		r.settings = { featureOverrides: { a: null, b: { pinned: true, uses: { max: 2 } }, c: { uses: { name: "Luck", max: 3 } } }, levelUpHp: "cheat", other: 1 };
	});
	expect(read.state.inventory[0]).toEqual({ id: "a", itemContentId: "srd_rope", quantity: 1, equipped: false, attuned: false });
	expect(read.state.knownSpells[0]).toEqual({ contentId: "srd_bless", isPrepared: false, source: "class", usesSlot: true });
	expect(read.state.quickAccessPins).toEqual([]);
	expect(read.settings).toEqual({ featureOverrides: { b: { pinned: true }, c: { uses: { name: "Luck", max: 3, resetOn: "longRest" } } } });
});

it("reads free casts with names, and from files made before they had them", () => {
	const mark = { contentId: "srd_mark", isPrepared: true, usesSlot: true };
	const read = readChanged((r) => {
		r.state.knownSpells = [
			{ ...mark, source: "racial", freeCasts: { used: 1, max: 1 } },
			{ ...mark, source: "racial", sourceName: "Fey Touched", freeCasts: [{ name: "Fey Touched", used: 0, max: 1 }] },
			{ ...mark, source: "class", sourceName: "Not a feat", freeCasts: [{ max: "many" }] },
		];
	});
	expect(read.state.knownSpells).toEqual([
		{ ...mark, source: "racial", freeCasts: [{ used: 1, max: 1 }] },
		{ ...mark, source: "racial", sourceName: "Fey Touched", freeCasts: [{ name: "Fey Touched", used: 0, max: 1 }] },
		{ ...mark, source: "class" },
	]);
});

it("keeps which feature a spell was picked for, and drops a broken one", () => {
	const [{ bundle: bard }] = readDragonLedger(loreBardSampleText()).characters;
	const pickedFor = { featureId: "srd-2024_college-of-lore_magical-discoveries", name: "Magical Discoveries" };
	expect(bard.state.knownSpells).toMatchObject([{ contentId: "srd-2024_bless", alwaysPrepared: true, pickedFor }, { contentId: "srd-2024_shield", alwaysPrepared: true, pickedFor }]);
	const read = readChanged((r) => {
		r.state.knownSpells = [{ contentId: "srd_bless", pickedFor: "Magical Discoveries" }, { contentId: "srd_aid", pickedFor: { featureId: 6, name: "Magical Discoveries" } }];
	});
	expect(read.state.knownSpells.map((k) => k.pickedFor)).toEqual([undefined, undefined]);
});

it("gives a spell's switches from an older file to its castings", () => {
	const read = readChanged((r) => {
		r.state.activeSpells = [{ id: "a", spellId: "srd_bless", name: "Bless", castBy: "other", timeLeft: null }];
		r.settings.featureOverrides = { "spell:srd_bless": { effectsOff: ["x"] }, "spell:srd_aid": { switchedOff: true } };
	});
	expect(read.settings.featureOverrides).toEqual({ "spell:a": { effectsOff: ["x"] } });
});

it("opens files of the version before this one", () => {
	const file = JSON.parse(sampleFileText());
	expect(readDragonLedger(JSON.stringify({ ...file, version: 1 })).characters).toHaveLength(1);
});

it("keeps nested containers, and frees items in a loop of containers or with a repeated id", () => {
	/**
	 * Makes an inventory entry as a file holds it.
	 *
	 * @param id - Its id.
	 * @param containerId - What it's in; omit for nothing.
	 * @returns The entry.
	 */
	const item = (id: string, containerId?: string) => ({ id, itemContentId: "srd_rope", containerId });
	const read = readChanged((r) => (r.state.inventory = [item("box"), item("bag", "box"), item("coin", "bag"), item("x", "y"), item("y", "x"), item("coin")]));
	expect(read.state.inventory.map((e) => [e.id, e.containerId])).toEqual([["box", undefined], ["bag", "box"], ["coin", "bag"], ["x", undefined], ["y", "x"]]);
});

it("keeps a condition's source and time", () => {
	const kept = { conditionContentId: "srd_prone", source: "Ogre", duration: { amount: 1, unit: "minutes" } };
	expect(readChanged((r) => (r.state.conditions = [kept, { conditionContentId: "srd_prone", duration: { amount: "x" } }])).state.conditions).toEqual([kept, { conditionContentId: "srd_prone" }]);
});

it("keeps the good characters of a backup and says what's wrong with the others", () => {
	const read = readDragonLedger(fileText(bundle({}, { name: "Vigo", classes: [] }), bundle()));
	expect(read.characters.map((c) => c.bundle.character.name)).toEqual(["Drake"]);
	expect(read.problems).toEqual(["Vigo has no class in this file, so it can't be imported."]);
});

it("drops effects and choices the engine can't read, and keeps the good ones", () => {
	const good = { type: "ProficiencyGrant", id: "p", category: "skill", options: ["arcana"] };
	const scaled = { type: "ResourceGrant", id: "r", resourceKey: "rage", displayName: "Rage", maxFormula: "2", resetOn: "longRest", scaling: [{ level: 3, max: 3 }] };
	const bad = [{ type: "ProficiencyGrant", id: "p", category: "skill" }, { type: "toString", id: "x" }, { type: "FlatBonus", id: "f", target: "maxHp", amount: "2" }, { ...scaled, scaling: [null] }, { type: "Custom", description: "no id" }];
	const read = readChanged((r) => {
		r.features = [{ name: "Lucky", chosenOptions: { customSource: 5, via: "srd_lucky", weaponIds: ["a"] }, mechanicalEffectsOverride: [good, ...bad, scaled], snapshot: { name: "Lucky", text: 3, mechanicalEffects: [bad[0], good] } }];
	});
	expect(read.features[0]).toMatchObject({ chosenOptions: { via: "srd_lucky", weaponIds: ["a"] }, mechanicalEffectsOverride: [good, scaled], snapshot: { name: "Lucky", text: null, mechanicalEffects: [good] } });
	expect(read.features[0].chosenOptions).not.toHaveProperty("customSource");
	expect(read.features[0].mechanicalEffectsOverride).toHaveLength(2);
});

it("keeps the effects the player switched off, and drops switches it can't read", () => {
	const read = readChanged((r) => {
		r.settings = { featureOverrides: { a: { switchedOff: true, effectsOff: ["ac:bonus", 3] }, b: { switchedOff: "yes", effectsOff: "all" } } };
	});
	expect(read.settings.featureOverrides).toEqual({ a: { switchedOff: true, effectsOff: ["ac:bonus"] }, b: {} });
});

it("keeps numbers set by hand, drops ones it can't read, and reads files made before there were any", () => {
	/**
	 * Reads a file with these numbers set by hand.
	 *
	 * @param numberOverrides - What the file holds.
	 * @returns What the import keeps.
	 */
	const read = (numberOverrides: unknown) => readChanged((r) => void (r.state.numberOverrides = numberOverrides)).state.numberOverrides;
	expect(read({ initiative: 4, speed: "fast", wings: 2 })).toEqual({ initiative: 4 });
	expect(read(undefined)).toEqual({});
});

it("drops effects whose words the engine doesn't know, such as an object's built-in names", () => {
	const speed = { type: "SpeedModifier", id: "s", mode: "fly", amount: 30, operation: "set" };
	const sense = { type: "SenseGrant", id: "d", sense: "darkvision", range: 60, operation: "max" };
	const read = readChanged((r) => {
		r.features = [{ name: "Wings", mechanicalEffectsOverride: [{ ...speed, mode: "constructor" }, speed, { ...sense, sense: "toString" }, sense, { ...sense, operation: "double" }] }];
	});
	expect(read.features[0].mechanicalEffectsOverride).toEqual([speed, sense]);
});

it("keeps advantage, attacks against the character and saves that fail, and drops ones it can't read", () => {
	const good = [
		{ type: "Advantage", id: "a", state: "advantage", roll: "save", ability: "DEX", when: "against spells" },
		{ type: "AttacksAgainst", id: "b", state: "disadvantage" },
		{ type: "SaveFailure", id: "c", abilities: ["STR", "DEX"] },
	];
	const bad = [{ ...good[0], state: "both" }, { ...good[0], roll: "toString" }, { ...good[0], ability: "LCK" }, { ...good[1], when: 5 }, { ...good[2], abilities: "STR" }];
	const read = readChanged((r) => void (r.features = [{ name: "Ward", mechanicalEffectsOverride: [...bad, ...good] }]));
	expect(read.features[0].mechanicalEffectsOverride).toEqual(good);
});

it("counts a coin that isn't a number as none, without stopping the backup", () => {
	const file = JSON.parse(fileText(bundle(), bundle({}, { name: "Vigo" })));
	// Number() throws on this one: neither of its conversions can be called.
	file.characters[0].state.money = { gp: { valueOf: 1, toString: 1 }, sp: 4 };
	const read = readDragonLedger(JSON.stringify(file));
	expect(read.problems).toEqual([]);
	expect(read.characters.map((c) => c.bundle.state.money)).toMatchObject([{ gp: 0, sp: 4 }, { gp: 0 }]);
});

it("drops an effect whose type isn't text, without stopping the backup", () => {
	const read = readChanged((r) => {
		// String() throws on this type: neither of its conversions can be called.
		r.features = [{ name: "Odd", mechanicalEffectsOverride: [{ type: { toString: 1, valueOf: 1 }, id: "x" }] }];
	});
	expect(read.features[0].mechanicalEffectsOverride).toEqual([]);
});

it("keeps a speed whose condition an older file wrote in its own words, without the condition", () => {
	const speed = { type: "SpeedModifier", id: "s", mode: "walk", amount: 10, operation: "add" };
	const read = readChanged((r) => {
		r.features = [{ name: "Fast", mechanicalEffectsOverride: [{ ...speed, condition: "while raging" }, { ...speed, condition: "noArmor" }] }];
	});
	expect(read.features[0].mechanicalEffectsOverride).toEqual([speed, { ...speed, condition: "noArmor" }]);
});
