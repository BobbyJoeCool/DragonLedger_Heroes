/**
 * Unit tests for the Compendium's rules (src/engine/compendium.ts): source
 * switches, list entries and filter chips, search, bookmarks and recently
 * viewed, and the monster stat block's numbers.
 */

import {
	ADDABLE_CATEGORIES,
	COMPENDIUM_CATEGORIES,
	DEFAULT_SOURCE_TOGGLES,
	RECENT_LIMIT,
	abilityModifier,
	averageHp,
	bonusesText,
	attackBonusFromText,
	canAddEntry,
	damageFromText,
	categoryInfo,
	costText,
	crText,
	featTypeLabel,
	filterBySources,
	groupsOf,
	isBookmarked,
	isMagicItem,
	isSourceShown,
	jsonList,
	jsonObject,
	keysText,
	levelChip,
	monsterAttack,
	monsterKindLine,
	monsterXp,
	pushRecent,
	resolveRefs,
	searchEntries,
	sensesText,
	signedText,
	sourceKeyOf,
	sourceKeysWithContent,
	sourceLabel,
	speedText,
	titleWords,
	toEntries,
	toEntry,
	toggleBookmark,
	weightLabel,
	type CompendiumEntry,
} from "../../engine/compendium";
import { RULES_GLOSSARY } from "../../data/rulesGlossary";

/**
 * Builds a list entry.
 *
 * @param name - Its name.
 * @param fields - Other fields.
 * @returns The entry.
 */
function entry(name: string, fields: Partial<CompendiumEntry> = {}): CompendiumEntry {
	return { category: "spells", id: name.toLowerCase(), sourceId: "srd2024", name, sub: "", chip: "", group: null, groupRank: 0, ...fields };
}

describe("content sources", () => {
	it("maps source ids to their Settings switch", () => {
		expect(sourceKeyOf("srd2024")).toBe("srd");
		expect(sourceKeyOf("homebrew-bob")).toBe("homebrew");
		expect(sourceKeyOf("a5e-2014")).toBe("legacy2014");
		expect(sourceKeyOf("tob-2023")).toBe("open5e");
		expect(sourceKeyOf(undefined)).toBe("srd");
		expect(sourceLabel("srd2024")).toBe("SRD 5.2");
		expect(sourceLabel("homebrew-x")).toBe("Homebrew");
		expect(sourceLabel("tob")).toBe("Open5e");
		expect(sourceLabel("legacy-2014")).toBe("Legacy 2014");
	});

	it("hides rows whose switch is off, and uses the defaults for missing switches", () => {
		const rows = [{ sourceId: "srd2024" }, { sourceId: "homebrew-bob" }, { sourceId: "srd-2014" }];
		expect(filterBySources(rows, { ...DEFAULT_SOURCE_TOGGLES, homebrew: false })).toEqual([{ sourceId: "srd2024" }]);
		expect(filterBySources(rows, undefined)).toEqual([{ sourceId: "srd2024" }, { sourceId: "homebrew-bob" }]);
		expect(isSourceShown("srd2024", { srd: false })).toBe(false);
		expect(isSourceShown("srd-2014", { legacy2014: true })).toBe(true);
	});

	it("lists the switches that have content behind them", () => {
		expect(sourceKeysWithContent(["srd2024"])).toEqual(new Set(["srd"]));
		expect(sourceKeysWithContent([])).toEqual(new Set());
	});
});

describe("text helpers", () => {
	it("reads JSON lists and objects, empty on bad text", () => {
		expect(jsonList('["a", 2, "b"]')).toEqual(["a", "b"]);
		expect(jsonList("nope")).toEqual([]);
		expect(jsonList(null)).toEqual([]);
		expect(jsonObject('{"a":1}')).toEqual({ a: 1 });
		expect(jsonObject("[1]")).toEqual({});
		expect(jsonObject("{")).toEqual({});
	});

	it("formats keys, levels, prices and weights", () => {
		expect(titleWords("very-rare")).toBe("Very Rare");
		expect(titleWords(null)).toBe("");
		expect(levelChip(0)).toBe("Cantrip");
		expect(levelChip(1)).toBe("1st");
		expect(levelChip(2)).toBe("2nd");
		expect(levelChip(3)).toBe("3rd");
		expect(levelChip(7)).toBe("7th");
		expect(costText("1500")).toBe("1,500 gp");
		expect(costText("0.5")).toBe("5 sp");
		expect(costText("0.01")).toBe("1 cp");
		expect(costText("0")).toBe("—");
		expect(costText(null)).toBe("—");
		expect(weightLabel(0.5)).toBe("½ lb");
		expect(weightLabel(0.25)).toBe("¼ lb");
		expect(weightLabel(65)).toBe("65 lb");
		expect(weightLabel(0)).toBe("—");
	});
});

describe("categories", () => {
	it("lists the ten categories with Bookmarks-free keys, and knows which can be added", () => {
		expect(COMPENDIUM_CATEGORIES.map((c) => c.key)).toEqual(["spells", "classes", "species", "backgrounds", "feats", "equipment", "magicItems", "monsters", "conditions", "rules"]);
		expect(categoryInfo("magicItems").singular).toBe("Magic item");
		expect([...ADDABLE_CATEGORIES].sort()).toEqual(["equipment", "feats", "magicItems", "spells"]);
	});

	it("tells magic items from mundane ones", () => {
		expect(isMagicItem({ rarity: "rare", requiresAttunement: null, type: "weapon" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: 0 as never, type: "armor" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "wand" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "weapon" })).toBe(false);
		// Open5e files Antitoxin under potions and Case, Map or Scroll under scrolls; neither is magic.
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "potion" })).toBe(false);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "scroll" })).toBe(false);
		expect(isMagicItem({ rarity: "common", requiresAttunement: 0 as never, type: "potion" })).toBe(true);
		// Served from the ordinary items list with no rarity, but magic.
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "potion", name: "Potion of Healing" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "potion", name: "Potions of Healing" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "scroll", name: "Spell Scroll" })).toBe(true);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "potion", name: "Antitoxin" })).toBe(false);
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "scroll", name: "Case, Map or Scroll" })).toBe(false);
		// The Airship is filed as a wondrous item, but it's a vehicle.
		expect(isMagicItem({ rarity: null, requiresAttunement: null, type: "wondrous-item", name: "Airship" })).toBe(false);
	});
});

describe("entries", () => {
	it("gives spells a level chip and their school, ritual and concentration tags", () => {
		const e = toEntry("spells", { id: "bless", sourceId: "srd2024", name: "Bless", level: 1, school: "enchantment", ritual: 0, concentration: 1 });
		expect(e).toMatchObject({ sub: "Enchantment · conc.", chip: "1st", group: "1st", groupRank: 1 });
		expect(toEntry("spells", { id: "a", sourceId: "s", name: "Alarm", level: 1, school: "abjuration", ritual: 1, concentration: 0 }).sub).toBe("Abjuration · ritual");
	});

	it("groups equipment, magic items, feats and monsters for the filter chips", () => {
		const sword = toEntry("equipment", { id: "s", sourceId: "x", name: "Longsword", type: "weapon", weight: 3, cost: "15", damageDice: "1d8", baseAc: null });
		expect(sword).toMatchObject({ sub: "Weapon · 3 lb · 15 gp", chip: "Weapon", group: "Weapon" });
		const plate = toEntry("equipment", { id: "p", sourceId: "x", name: "Plate", type: "heavy-armor", weight: 65, cost: "1500", damageDice: null, baseAc: 18 });
		expect(plate).toMatchObject({ sub: "Heavy Armor · 65 lb · 1,500 gp", group: "Armor" });
		expect(toEntry("equipment", { id: "h", sourceId: "x", name: "Horse", type: "mount", weight: 0, cost: "75", damageDice: null, baseAc: null }).group).toBe("Mount");
		expect(toEntry("equipment", { id: "t", sourceId: "x", name: "Thieves' Tools", type: "tools", weight: 1, cost: "25", damageDice: null, baseAc: null }).group).toBe("Tools");
		const bag = toEntry("magicItems", { id: "b", sourceId: "x", name: "Bag of Holding", type: "wondrous-item", rarity: "uncommon", requiresAttunement: 0 });
		expect(bag).toMatchObject({ sub: "Wondrous Item · uncommon", chip: "Uncommon", groupRank: 1 });
		const ring = toEntry("magicItems", { id: "r", sourceId: "x", name: "Ring", type: "ring", rarity: "very-rare", requiresAttunement: 1 });
		expect(ring.sub).toBe("Ring · very rare · attunement");
		const feat = toEntry("feats", { id: "g", sourceId: "x", name: "Grappler", featureType: "FEAT", prerequisite: "Level 4+" });
		expect(feat).toMatchObject({ sub: "General feat · Level 4+", chip: "Feat", group: "General feat" });
		const owlbear = toEntry("monsters", { id: "o", sourceId: "x", name: "Owlbear", cr: 3, type: "monstrosity" });
		expect(owlbear).toMatchObject({ sub: "CR 3 monstrosity", chip: "CR 3", group: "CR 2–4" });
		expect(toEntry("monsters", { id: "r", sourceId: "x", name: "Rat", cr: 0.125, type: "beast" }).group).toBe("CR 0–1");
		expect(toEntry("monsters", { id: "d", sourceId: "x", name: "Dragon", cr: 24, type: "dragon" }).group).toBe("CR 17+");
	});

	it("describes classes, species, backgrounds, conditions and rules", () => {
		expect(toEntry("classes", { id: "w", sourceId: "x", name: "Wizard", hitDie: 6, casterType: "FULL" }).sub).toBe("d6 hit die · Full caster");
		expect(toEntry("classes", { id: "f", sourceId: "x", name: "Fighter", hitDie: 10, casterType: "NONE" }).sub).toBe("d10 hit die · no spellcasting");
		expect(toEntry("species", { id: "d", sourceId: "x", name: "Dwarf", size: "medium", speed: 30 }).sub).toBe("Medium · Speed 30 ft");
		expect(toEntry("backgrounds", { id: "a", sourceId: "x", name: "Acolyte", skillProficiencies: '["insight", "religion"]' }).sub).toBe("Insight, Religion");
		expect(toEntry("conditions", { id: "g", sourceId: "x", name: "Grappled" }).chip).toBe("Condition");
		expect(toEntry("rules", RULES_GLOSSARY[0])).toMatchObject({ chip: "Rule", group: "Actions" });
	});

	it("sorts entries by name and builds the chips in order, none for a single group", () => {
		const list = toEntries("spells", [
			{ id: "b", sourceId: "x", name: "Bless", level: 1, school: "enchantment" },
			{ id: "a", sourceId: "x", name: "Acid Splash", level: 0, school: "conjuration" },
			{ id: "c", sourceId: "x", name: "Cure Wounds", level: 1, school: "abjuration" },
		]);
		expect(list.map((e) => e.name)).toEqual(["Acid Splash", "Bless", "Cure Wounds"]);
		expect(groupsOf(list)).toEqual(["Cantrip", "1st"]);
		expect(groupsOf(list.filter((e) => e.group === "1st"))).toEqual([]);
		expect(groupsOf([entry("x")])).toEqual([]);
		expect(featTypeLabel("FEAT_EPIC_BOON")).toBe("Epic boon");
		expect(featTypeLabel("OTHER")).toBe("Feat");
	});
});

describe("search", () => {
	const list = [entry("Bless", { group: "1st" }), entry("Blink", { group: "3rd" }), entry("Noble Blade", { group: "1st" }), entry("Fire Bolt", { group: "Cantrip" })];

	it("matches names anywhere, those starting with the search first, ignoring case", () => {
		expect(searchEntries(list, "BL").map((e) => e.name)).toEqual(["Bless", "Blink", "Noble Blade"]);
	});

	it("filters by chip, and returns everything for a blank search", () => {
		expect(searchEntries(list, "  ", "1st").map((e) => e.name)).toEqual(["Bless", "Noble Blade"]);
		expect(searchEntries(list, "")).toHaveLength(4);
		expect(searchEntries(list, "zzz")).toEqual([]);
	});
});

describe("bookmarks and recently viewed", () => {
	const bless = { category: "spells" as const, id: "bless" };
	const owlbear = { category: "monsters" as const, id: "owlbear" };

	it("adds a bookmark first and removes it when toggled again", () => {
		const one = toggleBookmark([owlbear], bless);
		expect(one).toEqual([bless, owlbear]);
		expect(isBookmarked(one, bless)).toBe(true);
		expect(toggleBookmark(one, bless)).toEqual([owlbear]);
		expect(isBookmarked([], bless)).toBe(false);
	});

	it("moves a reopened entry to the front and keeps at most ten", () => {
		expect(pushRecent([owlbear, bless], bless)).toEqual([bless, owlbear]);
		const same = [bless, owlbear];
		expect(pushRecent(same, bless)).toBe(same);
		const many = Array.from({ length: RECENT_LIMIT }, (_, i) => ({ category: "rules" as const, id: `r${i}` }));
		const next = pushRecent(many, bless);
		expect(next).toHaveLength(RECENT_LIMIT);
		expect(next[0]).toEqual(bless);
		expect(next).not.toContainEqual({ category: "rules", id: `r${RECENT_LIMIT - 1}` });
	});

	it("looks up referenced entries, skipping hidden or deleted ones", () => {
		const shown = { spells: [entry("Bless")] };
		expect(resolveRefs([owlbear, bless, { category: "spells", id: "gone" }], shown).map((e) => e.name)).toEqual(["Bless"]);
	});
});

describe("monsters", () => {
	it("works out modifiers, average HP and CR text", () => {
		expect(abilityModifier(20)).toBe(5);
		expect(abilityModifier(7)).toBe(-2);
		expect(abilityModifier(10)).toBe(0);
		expect(signedText(5)).toBe("+5");
		expect(signedText(-2)).toBe("−2");
		expect(averageHp("7d10+21")).toBe(59);
		expect(averageHp("1d4")).toBe(2);
		expect(averageHp("1d4-5")).toBe(1);
		expect(averageHp("lots")).toBeNull();
		expect(crText(0.125)).toBe("1/8");
		expect(crText(0.25)).toBe("1/4");
		expect(crText(0.5)).toBe("1/2");
		expect(crText(3)).toBe("3");
	});

	it("writes speeds, senses, bonuses and damage keys as text", () => {
		expect(speedText('{"unit":"feet","walk":40,"climb":40,"fly":0,"hover":false}')).toBe("40 ft, climb 40 ft");
		expect(speedText('{"walk":10,"fly":60,"hover":true}')).toBe("10 ft, fly 60 ft (hover)");
		expect(speedText("{}")).toBe("—");
		expect(sensesText('{"darkvision":60,"passivePerception":15}')).toBe("Darkvision 60 ft, Passive Perception 15");
		expect(sensesText("{}")).toBe("Passive Perception 10");
		expect(bonusesText('{"dexterity":5,"constitution":8}', true)).toBe("Dex +5, Con +8");
		expect(bonusesText('{"stealth":5}')).toBe("Stealth +5");
		expect(bonusesText(null)).toBeNull();
		expect(keysText('["fire","cold"]')).toBe("Fire, Cold");
		expect(keysText(null)).toBeNull();
	});

	it("leaves out speed_all's derived speeds on older rows, and shows every speed on explicit ones", () => {
		// Open5e speed_all for the Owlbear: half-speed swimming and crawling added to walk 40, climb 20.
		expect(speedText('{"walk":40,"climb":20,"swim":20,"crawl":20,"fly":0,"hover":false}')).toBe("40 ft");
		expect(speedText('{"walk":40,"climb":20,"explicit":true,"hover":false}')).toBe("40 ft, climb 20 ft");
		expect(speedText('{"walk":30,"swim":15,"explicit":true}')).toBe("30 ft, swim 15 ft");
		expect(speedText('{"walk":40,"climb":40,"swim":20,"crawl":20}')).toBe("40 ft, climb 40 ft");
	});

	it("reads the kind line and XP", () => {
		expect(monsterKindLine({ size: "large", type: "monstrosity", extraData: '{"alignment":"unaligned"}' })).toBe("Large Monstrosity, Unaligned");
		expect(monsterKindLine({ size: "tiny", type: "beast", extraData: null })).toBe("Tiny Beast");
		expect(monsterXp({ extraData: '{"experiencePoints":700}' })).toBe(700);
		expect(monsterXp({ extraData: null })).toBeNull();
	});

	it("reads an attack's bonus and damage, and nothing from an action with no attack roll", () => {
		expect(monsterAttack({ name: "Rend", attackBonus: 7, damageDice: "2d8+5", damageType: "slashing" })).toEqual({
			name: "Rend",
			attackBonus: 7,
			damage: { dice: [{ count: 2, sides: 8 }], modifier: 5, damageType: "slashing" },
		});
		expect(
			monsterAttack({
				name: "Rend",
				attackBonus: 11,
				damageDice: "2d6+6",
				damageType: "slashing",
				description: "Melee Attack Roll: +11, reach 10 ft. Hit: 13 (2d6 + 6) Slashing damage plus 4 (1d8) Acid damage.",
			}),
		).toEqual({
			name: "Rend",
			attackBonus: 11,
			damage: {
				dice: [{ count: 2, sides: 6 }, { count: 1, sides: 8 }],
				modifier: 6,
				damageType: "slashing + acid",
				parts: [
					{ dice: [{ count: 2, sides: 6 }], modifier: 6, damageType: "slashing" },
					{ dice: [{ count: 1, sides: 8 }], modifier: 0, damageType: "acid" },
				],
			},
		});
		// No stored bonus or dice: both come from the text, and flat damage is read.
		expect(monsterAttack({ name: "Tentacles", attackBonus: null, damageDice: null, damageType: null, description: "Melee Attack Roll: +4, reach 5 ft. Hit: 1 Bludgeoning damage." })).toEqual({
			name: "Tentacles",
			attackBonus: 4,
			damage: { dice: [], modifier: 1, damageType: "bludgeoning" },
		});
		expect(monsterAttack({ name: "Bite", attackBonus: 4, damageDice: "1d6+2", damageType: "piercing", description: "Hit: the target is grappled." })?.damage).toEqual({
			dice: [{ count: 1, sides: 6 }],
			modifier: 2,
			damageType: "piercing",
		});
		expect(monsterAttack({ name: "Net", attackBonus: 5, damageDice: null, damageType: null })).toEqual({ name: "Net", attackBonus: 5, damage: null });
		expect(monsterAttack({ name: "Multiattack", attackBonus: null, damageDice: null, damageType: null })).toBeNull();
	});
});

describe("damage from action text", () => {
	it("reads each damage roll and its type, and nothing from text without one", () => {
		expect(damageFromText("Hit: 10 (1d10 + 5) Piercing damage plus 7 (2d6) Fire damage.")).toEqual([
			{ formula: "1d10 + 5", type: "piercing" },
			{ formula: "2d6", type: "fire" },
		]);
		expect(damageFromText("Hit: 1 Bludgeoning damage.")).toEqual([{ formula: "1", type: "bludgeoning" }]);
		// Alternate damage (against a Bloodied target) and later damage (while grappled) aren't added to the hit.
		expect(damageFromText("Melee Attack Roll: +4, reach 5 ft. Hit: 4 (1d4 + 2) Piercing damage, or 6 (1d8 + 2) Piercing damage if the target is Bloodied.")).toEqual([
			{ formula: "1d4 + 2", type: "piercing" },
		]);
		expect(damageFromText("Hit: 10 (2d6 + 3) Bludgeoning damage, and the target is Grappled. At the start of each of its turns it takes 10 (2d6 + 3) Bludgeoning damage.")).toEqual([
			{ formula: "2d6 + 3", type: "bludgeoning" },
		]);
		expect(damageFromText("Strength Saving Throw: DC 13. Failure: the target is pushed.")).toEqual([]);
		// Conditional and ongoing "plus" damage isn't rolled on every hit.
		expect(damageFromText("Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing damage if the attack roll had Advantage.")).toEqual([
			{ formula: "1d6 + 2", type: "slashing" },
		]);
		expect(damageFromText("Hit: 20 (3d8 + 7) Piercing damage plus 10 (3d6) Fire damage at the start of each of the remorhaz's turns.")).toEqual([{ formula: "3d8 + 7", type: "piercing" }]);
		expect(damageFromText("Hit: 7 (1d6 + 4) Piercing damage plus 17 (5d6) Poison damage, and the target has the Poisoned condition.")).toEqual([
			{ formula: "1d6 + 4", type: "piercing" },
			{ formula: "5d6", type: "poison" },
		]);
		// The Mimic's Bite: the alternative is skipped, the acid after it is kept.
		expect(damageFromText("Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage—or 12 (2d8 + 3) Piercing damage if the target is Grappled—plus 4 (1d8) Acid damage.")).toEqual([
			{ formula: "1d8 + 3", type: "piercing" },
			{ formula: "1d8", type: "acid" },
		]);
		expect(damageFromText("Hit: 8 (1d10 + 3) Piercing damage, or 6 (1d6 + 3) Piercing damage if the swarm is Bloodied, plus 10 (3d6) Poison damage.")).toEqual([
			{ formula: "1d10 + 3", type: "piercing" },
			{ formula: "3d6", type: "poison" },
		]);
		expect(damageFromText(null)).toEqual([]);
		expect(attackBonusFromText("Ranged Attack Roll: +9, range 120 ft.")).toBe(9);
		expect(attackBonusFromText("Melee Attack Roll: −1, reach 5 ft.")).toBe(-1);
		expect(attackBonusFromText("Dexterity Saving Throw: DC 15.")).toBeNull();
	});
});

describe("adding entries", () => {
	it("offers Add for spells, feats and carried items, but not mounts and vehicles or other categories", () => {
		expect(canAddEntry({ category: "spells", group: null })).toBe(true);
		expect(canAddEntry({ category: "feats", group: null })).toBe(true);
		expect(canAddEntry({ category: "equipment", group: "Gear" })).toBe(true);
		expect(canAddEntry({ category: "magicItems", group: null })).toBe(true);
		expect(canAddEntry({ category: "equipment", group: "Mount" })).toBe(false);
		expect(canAddEntry({ category: "monsters", group: null })).toBe(false);
		expect(canAddEntry({ category: "magicItems", group: null, name: "Airship" })).toBe(false);
	});
});

describe("rules glossary", () => {
	it("has unique ids, a topic and text for every rule, all filed under the SRD 5.2", () => {
		expect(RULES_GLOSSARY.length).toBeGreaterThanOrEqual(30);
		expect(new Set(RULES_GLOSSARY.map((r) => r.id)).size).toBe(RULES_GLOSSARY.length);
		for (const r of RULES_GLOSSARY) {
			expect(r.sourceId).toBe("srd2024");
			expect(r.topic).toBeTruthy();
			expect(r.text.length).toBeGreaterThan(40);
		}
	});
});
