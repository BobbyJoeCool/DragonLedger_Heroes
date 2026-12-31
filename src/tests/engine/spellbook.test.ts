/**
 * Tests for the Spells pane model: class table values, granted spells from
 * subclass tables and feature text, sources and their stats, states,
 * filters, collapsing, All together, preparing (with the limit), starring,
 * adding and removing, free casts, and the 2024 half-caster rounding.
 */

import { resolveMechanicalEffects, resolveSourcedEffects } from "../../engine/mechanicalEffects";
import {
	grantOf,
	addSpell,
	allTogether,
	alwaysPreparedSpells,
	buildSpellbook,
	classTableValue,
	componentsOf,
	levelName,
	onNamedList,
	removeSpell,
	slotLevelsFor,
	subclassBadgeFor,
	subclassTableSpells,
	swapSpell,
	toggleAlwaysPrepared,
	togglePrepared,
	UNPREPARED_SHOWN,
	usesPactSlots,
	withSlotLevels,
	type SpellbookInput,
	type SourceSpells,
} from "../../engine/spellbook";
import { recoverFreeCasts, setFreeCastsUsed } from "../../engine/freeCasts";
import { countingItemEffects } from "../../engine/itemEffects";
import { effectiveCasterLevel } from "../../engine/spells";
import type { CharacterClass, KnownSpellEntry } from "../../types/character";
import type { ContentClass, ContentFeature, ContentItem, ContentSpell, ContentSubclass } from "../../types/content";

const PALADIN = "srd-2024_paladin";
const WIZARD = "srd-2024_wizard";

/**
 * A spell row.
 *
 * @param id - Short id (the content id is srd-2024_<id>).
 * @param name - Name.
 * @param level - Spell level.
 * @param classes - Class ids whose list has it.
 * @param extra - Other fields.
 * @returns The spell.
 */
function spell(id: string, name: string, level: number, classes: string[] = [PALADIN], extra: Partial<ContentSpell> = {}): ContentSpell {
	return {
		id: `srd-2024_${id}`,
		sourceId: "srd2024",
		name,
		level,
		school: "evocation",
		castingTime: "1 action",
		range: "60 feet",
		duration: "Instantaneous",
		concentration: false,
		ritual: false,
		components: JSON.stringify({ v: true, s: true, m: false, mDesc: null }),
		classes: JSON.stringify(classes),
		description: "Text.",
		extraData: null,
		...extra,
	};
}

/**
 * A feature row.
 *
 * @param id - Feature id.
 * @param name - Name.
 * @param description - Text.
 * @param extraData - Extra data JSON.
 * @returns The feature.
 */
function feature(id: string, name: string, description: string | null, extraData: string | null = null): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description, extraData };
}

const SPELLS = [
	spell("bless", "Bless", 1, [PALADIN], { concentration: true }),
	spell("command", "Command", 1),
	spell("cure-wounds", "Cure Wounds", 1),
	spell("divine-favor", "Divine Favor", 1),
	spell("divine-smite", "Divine Smite", 1),
	spell("heroism", "Heroism", 1),
	spell("searing-smite", "Searing Smite", 1),
	spell("shield-of-faith", "Shield of Faith", 1),
	spell("protection-from-evil-and-good", "Protection from Evil and Good", 1),
	spell("aid", "Aid", 2),
	spell("find-steed", "Find Steed", 2),
	spell("revivify", "Revivify", 3),
	spell("fire-bolt", "Fire Bolt", 0, [WIZARD]),
	spell("magic-missile", "Magic Missile", 1, [WIZARD]),
	spell("thaumaturgy", "Thaumaturgy", 0, []),
	spell("hellish-rebuke", "Hellish Rebuke", 1, []),
];

const FEATURES: Record<string, ContentFeature> = {
	[`${PALADIN}_prepared-spells`]: feature(
		`${PALADIN}_prepared-spells`,
		"Prepared Spells",
		"[Column data]",
		JSON.stringify({
			classTableData: [
				{ level: 1, column_value: "2" },
				{ level: 2, column_value: "3" },
				{ level: 3, column_value: "4" },
				{ level: 5, column_value: "6" },
			],
		}),
	),
	smite: feature("smite", "Paladin's Smite", "You always have the *Divine Smite* spell prepared. In addition, you can cast it."),
	steed: feature("steed", "Faithful Steed", "You can call on an otherworldly steed. You always have the *Find Steed* spell prepared."),
	oathSpells: feature(
		"oathSpells",
		"Oath of Devotion Spells",
		"Table: Oath of Devotion Spells\n\n|Paladin Level|Spells|\n|---|---|\n|3|Protection from Evil and Good, Shield of Faith|\n|5|Aid, Zone of Truth|\n|9|Beacon of Hope, Dispel Magic|",
	),
};

const PALADIN_ROW = {
	id: PALADIN,
	name: "Paladin",
	casterType: "HALF",
	spellcastingAbility: "WIS",
	progression: JSON.stringify([
		{ level: 2, featureId: "smite" },
		{ level: 5, featureId: "steed" },
	]),
} as ContentClass;

const DEVOTION = { id: "devotion", classId: PALADIN, name: "Oath of Devotion", progression: JSON.stringify([{ level: 3, featureId: "oathSpells" }]) } as ContentSubclass;

/**
 * A known class spell entry.
 *
 * @param id - Short spell id.
 * @param fields - Other fields.
 * @returns The entry.
 */
function known(id: string, fields: Partial<KnownSpellEntry> = {}): KnownSpellEntry {
	return { contentId: `srd-2024_${id}`, isPrepared: false, source: "class", sourceClassId: PALADIN, usesSlot: true, ...fields };
}

/**
 * The model input for a Paladin of a level with the given known spells.
 *
 * @param entries - Known spells.
 * @param level - Paladin level.
 * @param extraClasses - More classes.
 * @returns The input.
 */
function input(entries: KnownSpellEntry[], level = 5, extraClasses: CharacterClass[] = []): SpellbookInput {
	return {
		known: entries,
		classes: [{ id: "k1", characterId: "c", classId: PALADIN, subclassId: "devotion", level, order: 0 }, ...extraClasses],
		classRows: { [PALADIN]: PALADIN_ROW, [WIZARD]: { id: WIZARD, name: "Wizard", casterType: "FULL", progression: "[]" } as ContentClass },
		subclassRows: { devotion: DEVOTION },
		features: FEATURES,
		spells: SPELLS,
		scores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 },
		level,
		speciesName: "Tiefling",
		byHand: {},
		effects: resolveMechanicalEffects([], 5),
	};
}

/**
 * Every row of a source, shown and hidden, by name.
 *
 * @param book - The spellbook.
 * @param sourceId - Source id.
 * @returns Map of spell name to state.
 */
function states(book: SourceSpells[], sourceId = PALADIN): Record<string, string> {
	const src = book.find((b) => b.source.id === sourceId)!;
	return Object.fromEntries(src.levels.flatMap((l) => [...l.rows, ...l.hidden]).map((r) => [r.spell.name, r.state]));
}

describe("content parsing", () => {
	it("reads a class table column at a level", () => {
		expect(classTableValue(FEATURES[`${PALADIN}_prepared-spells`], 4)).toBe(4);
		expect(classTableValue(FEATURES[`${PALADIN}_prepared-spells`], 5)).toBe(6);
		expect(classTableValue(undefined, 5)).toBeNull();
		expect(classTableValue(feature("x", "x", null, "not json"), 5)).toBeNull();
	});

	it("reads a subclass spell table up to the class level", () => {
		expect(subclassTableSpells(FEATURES.oathSpells.description, 5)).toEqual([
			"Protection from Evil and Good",
			"Shield of Faith",
			"Aid",
			"Zone of Truth",
		]);
		expect(subclassTableSpells(FEATURES.oathSpells.description, 2)).toEqual([]);
		expect(subclassTableSpells(null, 5)).toEqual([]);
	});

	it("reads always-prepared spells from feature text", () => {
		expect(alwaysPreparedSpells(FEATURES.smite.description)).toEqual(["Divine Smite"]);
		expect(alwaysPreparedSpells("You therefore always have the *Power Word Heal* and *Power Word Kill* spells prepared.")).toEqual([
			"Power Word Heal",
			"Power Word Kill",
		]);
		expect(alwaysPreparedSpells("If another Paladin feature gives you spells that you always have prepared, those spells don't count.")).toEqual([]);
	});

	it("names subclass badges", () => {
		expect(subclassBadgeFor("Oath of Devotion")).toBe("Oath");
		expect(subclassBadgeFor("Life Domain")).toBe("Domain");
		expect(subclassBadgeFor("Circle of the Land")).toBe("Circle");
		expect(subclassBadgeFor("Champion")).toBe("Subclass");
	});

	it("formats components and level names", () => {
		expect(componentsOf(JSON.stringify({ v: true, s: false, m: true, mDesc: "a feather" }))).toEqual({ short: "V, M", material: "a feather" });
		expect(componentsOf("bad")).toEqual({ short: "", material: null });
		expect([0, 1, 2, 3, 4].map(levelName)).toEqual(["Cantrip", "1st Level", "2nd Level", "3rd Level", "4th Level"]);
	});
});

describe("sources and states", () => {
	it("works out the Paladin's stats, grants and prepared count", () => {
		const book = buildSpellbook(input([known("bless", { isPrepared: true }), known("command", { isPrepared: true })]), "all");
		const { source } = book[0];
		expect(source).toMatchObject({
			name: "Paladin",
			subclassName: "Oath of Devotion",
			subclassBadge: "Oath",
			ability: "CHA",
			saveDc: 14,
			attackBonus: 6,
			prepared: { count: 2, max: 6 },
			fullList: true,
			maxLevel: 2,
		});
		const s = states(book);
		expect(s).toMatchObject({
			Bless: "prepared",
			Command: "prepared",
			"Divine Smite": "always",
			"Find Steed": "always",
			"Shield of Faith": "always",
			Aid: "always",
			"Cure Wounds": "unprepared",
		});
		expect(s.Revivify).toBeUndefined();
		const row = book[0].levels.flatMap((l) => l.rows).find((r) => r.spell.name === "Divine Smite")!;
		expect(row).toMatchObject({ grantedBy: "Paladin's Smite", fromSubclass: false });
		const aid = book[0].levels[1].rows.find((r) => r.spell.name === "Aid")!;
		expect(aid).toMatchObject({ grantedBy: "Oath of Devotion Spells", fromSubclass: true });
	});

	it("adds what an item in use gives to the save DC and spell attack, by name", () => {
		const wand = { id: "wand", name: "Wand of the War Mage (+2)", type: "wand", requiresAttunement: true, description: "While holding this wand, you gain a +2 bonus to spell attack rolls. Your spell save DC and spell attack bonus each increase by 1." } as ContentItem;
		const held = { id: "w", itemContentId: "wand", quantity: 1, equipped: true, attuned: true };
		const effects = resolveSourcedEffects(countingItemEffects([held], { wand }, [{ level: 5 }]), 5);
		const { source } = buildSpellbook({ ...input([]), effects }, "all")[0];
		expect([source.saveDc, source.attackBonus]).toEqual([15, 9]);
		const from = { label: wand.name, source: { kind: "item", key: "item:w" } };
		expect(source.numbers!.saveDc.parts.at(-1)).toMatchObject({ ...from, amount: 1 });
		expect(source.numbers!.attack.parts.filter((p) => p.source)).toMatchObject([{ ...from, amount: 3 }]);
	});

	it("offers the spells of a feature with several tables without taking them as certain", () => {
		const lands = "Table: Arid Land\n\n|Druid Level|Spells|\n|---|---|\n|3|Command, Fire Bolt|\n\nTable: Polar Land\n\n|Druid Level|Spells|\n|---|---|\n|3|Heroism, Hellish Rebuke|";
		/**
		 * The Paladin's source with the land tables as its subclass feature.
		 *
		 * @param entries - Known spells.
		 * @returns The source.
		 */
		const land = (entries: KnownSpellEntry[]) => buildSpellbook({ ...input(entries), features: { ...FEATURES, oathSpells: feature("oathSpells", "Circle Spells", lands) } }, "all")[0];
		/**
		 * One spell's row.
		 *
		 * @param book - The source.
		 * @returns The row for Command.
		 */
		const command = (book: SourceSpells) => book.levels.flatMap((l) => [...l.rows, ...l.hidden]).find((r) => r.spell.name === "Command")!;
		const { source } = land([]);
		expect(source.granted?.filter((g) => g.oneOf).map((g) => g.name)).toEqual(["Command", "Fire Bolt", "Heroism", "Hellish Rebuke"]);
		// It can still be picked or added: which land the character uses isn't known.
		expect(grantOf(source.granted!, { name: "Command" })).toBeNull();
		expect(grantOf(source.granted!, { name: "Divine Smite" })).toMatchObject({ by: "Paladin's Smite" });
		expect(command(land([]))).toMatchObject({ state: "always", grantedBy: "Circle Spells" });
		// Once added, it's the player's: it can be unprepared, and stays in the list then.
		const entries = [known("command", { isPrepared: true })];
		const mine = land(entries);
		expect(command(mine)).toMatchObject({ state: "prepared", grantedBy: null });
		expect(togglePrepared(entries, command(mine), mine.source).known).toEqual([known("command")]);
	});

	it("gives grants only from features gained so far", () => {
		const s = states(buildSpellbook(input([], 2), "all"));
		expect(s["Divine Smite"]).toBe("always");
		expect(s["Find Steed"]).toBeUndefined();
		expect(s["Shield of Faith"]).toBe("unprepared");
	});

	it("collapses unprepared class-list spells after the first few under All", () => {
		const book = buildSpellbook(input([], 5), "all");
		const first = book[0].levels[0];
		const unprepared = first.rows.filter((r) => r.state === "unprepared");
		expect(unprepared).toHaveLength(UNPREPARED_SHOWN);
		expect(first.hidden.length).toBeGreaterThan(0);
		expect(first.hidden.every((r) => r.state === "unprepared" && !r.known)).toBe(true);
	});

	it("filters Prepared and Known", () => {
		const entries = [known("bless", { isPrepared: true }), known("heroism")];
		expect(Object.keys(states(buildSpellbook(input(entries), "prepared"))).sort()).toEqual(
			["Aid", "Bless", "Divine Smite", "Find Steed", "Protection from Evil and Good", "Shield of Faith"].sort(),
		);
		const knownOnly = states(buildSpellbook(input(entries), "known"));
		expect(knownOnly.Heroism).toBe("unprepared");
		expect(knownOnly["Cure Wounds"]).toBeUndefined();
	});

	it("keeps a Wizard's spellbook only, with cantrips as stars", () => {
		const wiz: CharacterClass = { id: "k2", characterId: "c", classId: WIZARD, subclassId: null, level: 1, order: 1 };
		const entries = [
			known("fire-bolt", { sourceClassId: WIZARD, usesSlot: false }),
			known("magic-missile", { sourceClassId: WIZARD }),
		];
		const book = buildSpellbook(input(entries, 5, [wiz]), "all");
		const w = book.find((b) => b.source.id === WIZARD)!;
		expect(w.source).toMatchObject({ ability: "INT", fullList: false, prepared: null });
		expect(states(book, WIZARD)).toEqual({ "Fire Bolt": "always", "Magic Missile": "unprepared" });
	});

	it("adds a species source with the best mental ability, last", () => {
		const entries: KnownSpellEntry[] = [
			{ contentId: "srd-2024_thaumaturgy", isPrepared: false, source: "racial", usesSlot: false },
			{ contentId: "srd-2024_hellish-rebuke", isPrepared: false, source: "racial", usesSlot: false, freeCasts: [{ used: 0, max: 1 }] },
		];
		const book = buildSpellbook(input(entries), "all");
		const sp = book.at(-1)!;
		expect(sp.source).toMatchObject({ id: "species", kind: "species", name: "Tiefling", ability: "CHA", saveDc: 14 });
		expect(states(book, "species")).toEqual({ Thaumaturgy: "always", "Hellish Rebuke": "always" });
	});

	it("gives the species and each feat its own source, ability and save DC", () => {
		const of = (id: string, fields: Partial<KnownSpellEntry>): KnownSpellEntry => ({ contentId: `srd-2024_${id}`, isPrepared: true, source: "racial", usesSlot: true, ...fields });
		const book = buildSpellbook(
			input([of("bless", { sourceName: "Fey Touched", castingAbility: "CHA" }), of("hellish-rebuke", { castingAbility: "WIS" }), of("hellish-rebuke", { sourceName: "Magic Initiate", castingAbility: "INT" })]),
			"all",
		).slice(-3);
		expect(book.map((b) => [b.source.id, b.source.kind, b.source.name, b.source.ability])).toEqual([
			["species", "species", "Tiefling", "WIS"],
			["feat:Fey Touched", "feat", "Fey Touched", "CHA"],
			["feat:Magic Initiate", "feat", "Magic Initiate", "INT"],
		]);
		expect(new Set(book.map((b) => b.source.saveDc)).size).toBeGreaterThan(1);
		expect(book.flatMap((b) => b.levels.flatMap((l) => l.rows.map((r) => [b.source.id, r.casting])))).toEqual(book.map((b) => [b.source.id, null]));
		expect(slotLevelsFor(book[1].source, { "1": { current: 1, max: 1 } })).toEqual([]);
	});

	it("shows a spell's own numbers when an older character mixes abilities in the species source", () => {
		const of = (id: string, castingAbility: "WIS" | "CHA"): KnownSpellEntry => ({ contentId: `srd-2024_${id}`, isPrepared: true, source: "racial", usesSlot: true, castingAbility });
		const entries = [of("bless", "WIS"), of("hellish-rebuke", "CHA")];
		const source = buildSpellbook(input(entries), "all").at(-1)!;
		const cha = buildSpellbook(input([entries[1]]), "all").at(-1)!.source;
		const rows = source.levels.flatMap((l) => l.rows);
		expect(source.source.ability).toBe("WIS");
		expect(rows.find((r) => r.spell.name === "Bless")!.casting).toBeNull();
		expect(rows.find((r) => r.spell.name === "Hellish Rebuke")!.casting).toEqual({ ability: "CHA", saveDc: cha.saveDc, attackBonus: cha.attackBonus });
	});

	it("puts everything in one list by level for All together", () => {
		const entries: KnownSpellEntry[] = [
			known("bless", { isPrepared: true }),
			{ contentId: "srd-2024_thaumaturgy", isPrepared: false, source: "racial", usesSlot: false },
		];
		const levels = allTogether(buildSpellbook(input(entries), "prepared"));
		expect(levels.map((l) => l.level)).toEqual([0, 1, 2]);
		expect(levels[0].rows.map((r) => [r.spell.name, r.sourceId])).toEqual([["Thaumaturgy", "species"]]);
	});
});

describe("preparing", () => {
	/**
	 * The Paladin source for some known spells.
	 *
	 * @param entries - Known spells.
	 * @returns The source and its spells.
	 */
	const book = (entries: KnownSpellEntry[]) => buildSpellbook(input(entries), "all")[0];
	/**
	 * A row by spell name, shown or hidden.
	 *
	 * @param b - The source and its spells.
	 * @param name - Spell name.
	 * @returns The row.
	 */
	const rowOf = (b: SourceSpells, name: string) => b.levels.flatMap((l) => [...l.rows, ...l.hidden]).find((r) => r.spell.name === name)!;

	it("prepares a class-list spell by adding it, and unprepares by removing it (full-list caster)", () => {
		const b = book([]);
		const res = togglePrepared([], rowOf(b, "Heroism"), b.source);
		expect(res.blocked).toBe(false);
		expect(res.known).toEqual([known("heroism", { isPrepared: true })]);
		const b2 = book(res.known);
		expect(togglePrepared(res.known, rowOf(b2, "Heroism"), b2.source).known).toEqual([]);
	});

	it("blocks preparing at the limit with a note", () => {
		const six = ["bless", "command", "cure-wounds", "divine-favor", "heroism", "searing-smite"].map((id) => known(id, { isPrepared: true }));
		const b = book(six.slice(0, 5));
		const full = book(six);
		expect(full.source.prepared).toEqual({ count: 6, max: 6 });
		const extra = spell("x", "Extra", 1);
		const row = { ...rowOf(b, "Bless"), spell: extra, entry: null, known: false, state: "unprepared" as const };
		const res = togglePrepared(six, row, full.source);
		expect(res).toEqual({ known: six, blocked: true, note: "6 of 6 spells prepared" });
	});

	it("doesn't change granted spells or cantrips", () => {
		const b = book([]);
		const smite = rowOf(b, "Divine Smite");
		expect(togglePrepared([], smite, b.source).known).toEqual([]);
		expect(toggleAlwaysPrepared([], smite, b.source)).toEqual([]);
	});

	it("stars a spell by hand (not counted) and long press puts it back", () => {
		const b = book([known("bless", { isPrepared: true })]);
		const starred = toggleAlwaysPrepared(b.source.prepared ? [known("bless", { isPrepared: true })] : [], rowOf(b, "Bless"), b.source);
		expect(starred).toEqual([known("bless", { isPrepared: false, alwaysPrepared: true })]);
		const b2 = book(starred);
		expect(rowOf(b2, "Bless").state).toBe("always");
		expect(b2.source.prepared?.count).toBe(0);
		expect(toggleAlwaysPrepared(starred, rowOf(b2, "Bless"), b2.source)).toEqual([]);
		const fresh = toggleAlwaysPrepared([], rowOf(book([]), "Heroism"), b.source);
		expect(fresh).toEqual([known("heroism", { alwaysPrepared: true })]);
	});

	it("keeps an off-list spell a full-list caster added when it's unprepared or unstarred", () => {
		const fireBolt = SPELLS.find((s) => s.name === "Magic Missile")!;
		const entry = known("magic-missile", { isPrepared: true });
		const b = book([entry]);
		const row = rowOf(b, "Magic Missile");
		expect(row.spell).toBe(fireBolt);
		expect(togglePrepared([entry], row, b.source).known).toEqual([known("magic-missile")]);
		const starred = known("magic-missile", { alwaysPrepared: true });
		const b2 = book([starred]);
		expect(toggleAlwaysPrepared([starred], rowOf(b2, "Magic Missile"), b2.source)).toEqual([known("magic-missile", { alwaysPrepared: false })]);
	});

	it("doesn't widen the class list for an added higher-level spell, and keeps that spell when unprepared", () => {
		// Paladin 2 reaches 1st-level spells; Revivify (3rd) was added from the picker.
		const entry = known("revivify", { isPrepared: true });
		const b = buildSpellbook(input([entry], 2), "all")[0];
		expect(b.source.maxLevel).toBe(1);
		const names = b.levels.flatMap((l) => [...l.rows, ...l.hidden]).map((r) => r.spell.name);
		expect(names).toContain("Revivify");
		expect(names).not.toContain("Aid");
		const row = b.levels.flatMap((l) => l.rows).find((r) => r.spell.name === "Revivify")!;
		expect(togglePrepared([entry], row, b.source).known).toEqual([known("revivify")]);
	});

	it("keeps an unprepared spell in a Wizard's spellbook", () => {
		const wiz: CharacterClass = { id: "k2", characterId: "c", classId: WIZARD, subclassId: null, level: 1, order: 1 };
		const entries = [known("magic-missile", { sourceClassId: WIZARD, isPrepared: true })];
		const w = buildSpellbook(input(entries, 5, [wiz]), "all").find((x) => x.source.id === WIZARD)!;
		const row = w.levels[0].rows[0];
		expect(togglePrepared(entries, row, w.source).known).toEqual([known("magic-missile", { sourceClassId: WIZARD, isPrepared: false })]);
	});
});

describe("adding, removing and free casts", () => {
	const source = { id: PALADIN, kind: "class" as const, name: "Paladin" };
	const species = { id: "species", kind: "species" as const, name: "Tiefling" };
	const rebuke = SPELLS.find((s) => s.name === "Hellish Rebuke")!;

	it("adds a spell once, and removes it from that source only", () => {
		const bless = SPELLS[0];
		const once = addSpell([], bless, source);
		expect(once).toEqual([{ contentId: bless.id, isPrepared: false, source: "class", sourceClassId: PALADIN, usesSlot: true }]);
		expect(addSpell(once, bless, source)).toBe(once);
		const both = addSpell(once, bless, species);
		expect(removeSpell(both, bless.id, source)).toEqual([both[1]]);
	});

	it("adds to and removes from a feat without touching the species' copy", () => {
		const feat = { id: "feat:Fey Touched", kind: "feat" as const, name: "Fey Touched" };
		const both = addSpell(addSpell([], rebuke, species), rebuke, feat);
		expect(both.map((k) => k.sourceName)).toEqual([undefined, "Fey Touched"]);
		expect(both[1]).toMatchObject({ source: "racial", usesSlot: false, freeCasts: [{ used: 0, max: 1 }] });
		expect(setFreeCastsUsed(both, both[1], 0, 1).map((k) => k.freeCasts![0].used)).toEqual([0, 1]);
		expect(removeSpell(both, rebuke.id, feat)).toEqual([both[0]]);
	});

	it("gives species spells one free cast, spends and recovers it", () => {
		const added = addSpell([], rebuke, species);
		expect(added[0]).toMatchObject({ source: "racial", usesSlot: false, freeCasts: [{ used: 0, max: 1 }] });
		const used = setFreeCastsUsed(added, added[0], 0, 5);
		expect(used[0].freeCasts).toEqual([{ used: 1, max: 1 }]);
		expect(recoverFreeCasts(used)).toEqual({ known: added, changed: true });
		expect(recoverFreeCasts(added).changed).toBe(false);
		expect(addSpell([], SPELLS.find((s) => s.level === 0 && s.classes === "[]")!, species)[0].freeCasts).toBeUndefined();
	});
});

describe("slot levels", () => {
	const slots = { "1": { current: 4, max: 4 }, "2": { current: 2, max: 3 }, "3": { current: 0, max: 0 }, pact: { current: 2, max: 2 } };
	const paladin = buildSpellbook(input([]), "all")[0].source;

	it("lists a class's slot levels up to its spell level, and every numbered level for All together", () => {
		expect(slotLevelsFor(paladin, slots)).toEqual([1, 2]);
		expect(slotLevelsFor({ ...paladin, maxLevel: 1 }, slots)).toEqual([1]);
		expect(slotLevelsFor(null, slots)).toEqual([1, 2]);
	});

	it("gives a Warlock its pact level and a species source none", () => {
		const warlock = { ...paladin, id: "srd-2024_warlock", maxLevel: 2 };
		expect(usesPactSlots(warlock)).toBe(true);
		expect(usesPactSlots(paladin)).toBe(false);
		expect(slotLevelsFor(warlock, slots)).toEqual([2]);
		expect(slotLevelsFor(warlock, {})).toEqual([]);
		expect(slotLevelsFor({ ...paladin, id: "species", kind: "species" }, slots)).toEqual([]);
	});

	it("adds empty groups for slot levels with no spells showing", () => {
		const one = { level: 1, rows: [], hidden: [] };
		expect(withSlotLevels([one], [1, 3]).map((g) => g.level)).toEqual([1, 3]);
		expect(withSlotLevels([], [2])).toEqual([{ level: 2, rows: [], hidden: [] }]);
		const same = [one];
		expect(withSlotLevels(same, [1])).toBe(same);
	});
});

describe("2024 caster level", () => {
	it("rounds half casters up and third casters down", () => {
		expect(effectiveCasterLevel([{ classLevel: 1, casterType: "HALF" }])).toBe(1);
		expect(effectiveCasterLevel([{ classLevel: 5, casterType: "HALF" }])).toBe(3);
		expect(effectiveCasterLevel([{ classLevel: 5, casterType: "THIRD" }])).toBe(1);
		expect(effectiveCasterLevel([{ classLevel: 3, casterType: "FULL" }, { classLevel: 3, casterType: "HALF" }])).toBe(5);
	});
});

describe("spells picked for a feature (Magical Discoveries)", () => {
	const BARD = "srd-2024_bard";
	const pickedFor = { featureId: "discoveries", name: "Magical Discoveries" };
	const aid = SPELLS.find((s) => s.name === "Aid")!;
	const bolt = SPELLS.find((s) => s.name === "Fire Bolt")!;
	const missile = SPELLS.find((s) => s.name === "Magic Missile")!;
	const picked: KnownSpellEntry = { contentId: missile.id, isPrepared: false, alwaysPrepared: true, source: "class", sourceClassId: BARD, usesSlot: true, pickedFor };
	const starred: KnownSpellEntry = { contentId: aid.id, isPrepared: false, alwaysPrepared: true, source: "class", sourceClassId: BARD, usesSlot: true };

	/**
	 * A level 6 College of Lore Bard's spellbook.
	 *
	 * @param known - The spells known.
	 * @returns The Bard's source and its rows.
	 */
	const loreBook = (known: KnownSpellEntry[]) => {
		const [bard] = buildSpellbook(
			{
				known,
				classes: [{ id: "k", characterId: "c", classId: BARD, subclassId: "lore", level: 6, order: 0 }],
				classRows: { [BARD]: { id: BARD, name: "Bard", casterType: "FULL", progression: "[]" } as unknown as ContentClass },
				subclassRows: { lore: { id: "lore", name: "College of Lore", progression: JSON.stringify([{ level: 6, featureId: "discoveries" }]) } as unknown as ContentSubclass },
				features: {},
				spells: SPELLS,
				scores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 16 },
				level: 6,
				speciesName: null,
				byHand: {},
				effects: resolveMechanicalEffects([], 5),
			},
			"all",
		);
		return { source: bard.source, rows: bard.levels.flatMap((l) => l.rows) };
	};

	it("says which feature gives the spell, and a tap or long press leaves it prepared", () => {
		const known = [picked, starred];
		const { source, rows } = loreBook(known);
		const row = rows.find((r) => r.spell === missile)!;
		expect(row).toMatchObject({ state: "always", grantedBy: "Magical Discoveries", fromSubclass: true });
		expect(toggleAlwaysPrepared(known, row, source)).toBe(known);
		expect(togglePrepared(known, row, source).known).toBe(known);
		// One starred by hand still goes back to not prepared.
		const byHand = rows.find((r) => r.spell === aid)!;
		expect(byHand).toMatchObject({ state: "always", grantedBy: null, fromSubclass: false });
		expect(toggleAlwaysPrepared(known, byHand, source)[1]).toMatchObject({ alwaysPrepared: false });
	});

	it("swaps the spell where it stands, still picked for the feature", () => {
		const other = { ...starred, contentId: "x" };
		expect(swapSpell([picked, other], picked, aid)).toEqual([{ ...picked, contentId: aid.id, pickedFor: { ...pickedFor, first: picked.contentId } }, other]);
		// A cantrip is ready without the star, and swapping back brings the star back.
		const cantrip = swapSpell([picked], picked, bolt);
		expect(cantrip).toEqual([{ contentId: bolt.id, isPrepared: true, source: "class", sourceClassId: BARD, usesSlot: false, pickedFor: { ...pickedFor, first: missile.id } }]);
		expect(swapSpell(cantrip, cantrip[0], missile)).toEqual([picked]);
	});

	it("doesn't swap in a spell the class has already", () => {
		const known = [picked, starred];
		expect(swapSpell(known, picked, aid)).toBe(known);
	});

	it("names both when a feature gives the spell another one's pick stands for", () => {
		const row = buildSpellbook(input([known("aid", { alwaysPrepared: true, pickedFor })]), "all")[0].levels.flatMap((l) => l.rows).find((r) => r.spell === aid)!;
		expect(row).toMatchObject({ state: "always", grantedBy: "Oath of Devotion Spells and Magical Discoveries" });
	});

	it("finds a spell on a class's list by the class's name", () => {
		expect(onNamedList(missile, ["Cleric", "Wizard"])).toBe(true);
		expect(onNamedList(missile, ["Cleric", "Druid"])).toBe(false);
	});
});
