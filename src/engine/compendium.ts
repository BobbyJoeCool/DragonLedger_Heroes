/**
 * The Compendium's rules, as pure functions (docs/UI_DESIGN.md, "Pickers and
 * Compendium"): its categories, turning content rows into list entries,
 * search and filter chips, which content sources are switched on,
 * bookmarks and recently viewed, and the numbers a monster stat block shows.
 */

import type { CompendiumCategory, CompendiumRef, ContentSourceKey, ContentSourceToggles } from "../types/character";
import type {
	ContentAction,
	ContentBackground,
	ContentClass,
	ContentCondition,
	ContentFeature,
	ContentItem,
	ContentMonster,
	ContentRace,
	ContentSpell,
} from "../types/content";
import { parseDamageFormula, type DamageSpec } from "./rolls";

/** A category's label, its name for one entry, and its glyph. */
export interface CategoryInfo {
	key: CompendiumCategory;
	label: string;
	/** One entry's kind, for chips and labels ("Spell", "Magic item"). */
	singular: string;
	/** A text glyph shown beside the label. */
	glyph: string;
}

/** The categories, in the order the Compendium lists them. */
export const COMPENDIUM_CATEGORIES: readonly CategoryInfo[] = [
	{ key: "spells", label: "Spells", singular: "Spell", glyph: "✦" },
	{ key: "classes", label: "Classes", singular: "Class", glyph: "◆" },
	{ key: "species", label: "Species", singular: "Species", glyph: "▲" },
	{ key: "backgrounds", label: "Backgrounds", singular: "Background", glyph: "⌂" },
	{ key: "feats", label: "Feats", singular: "Feat", glyph: "✪" },
	{ key: "equipment", label: "Equipment", singular: "Item", glyph: "✕" },
	{ key: "magicItems", label: "Magic items", singular: "Magic item", glyph: "✧" },
	{ key: "monsters", label: "Monsters", singular: "Monster", glyph: "☗" },
	{ key: "conditions", label: "Conditions", singular: "Condition", glyph: "○" },
	{ key: "rules", label: "Rules", singular: "Rule", glyph: "§" },
];

/**
 * A category's details.
 *
 * @param key - The category.
 * @returns Its label, singular name and glyph.
 */
export function categoryInfo(key: CompendiumCategory): CategoryInfo {
	return COMPENDIUM_CATEGORIES.find((c) => c.key === key) ?? COMPENDIUM_CATEGORIES[0];
}

/** Categories whose entries can be added to a character. */
export const ADDABLE_CATEGORIES: ReadonlySet<CompendiumCategory> = new Set(["spells", "equipment", "magicItems", "feats"]);

/**
 * Whether an entry can be added to a character: spells, feats, and items
 * that are carried (mounts and vehicles aren't).
 *
 * @param entry - The entry.
 * @returns True when Add to is offered.
 */
export function canAddEntry(entry: Pick<CompendiumEntry, "category" | "group"> & { name?: string }): boolean {
	if (!ADDABLE_CATEGORIES.has(entry.category)) return false;
	if (entry.category === "equipment" && entry.group === "Mount") return false;
	return !(entry.name && isVehicle({ type: "", name: entry.name }));
}

/** One row in the Compendium's list. */
export interface CompendiumEntry {
	category: CompendiumCategory;
	id: string;
	sourceId: string;
	name: string;
	/** The italic second line ("Enchantment · conc.", "CR 3 monstrosity"). */
	sub: string;
	/** The small chip at the row's end ("1st", "CR 3", "Feat"). */
	chip: string;
	/** The filter chip this entry falls under, or null when the category has none. */
	group: string | null;
	/** Sort position of the group among the category's filter chips. */
	groupRank: number;
}

/** A rule from the bundled glossary. */
export interface RuleEntry {
	id: string;
	sourceId: string;
	name: string;
	/** The topic it belongs to ("Combat", "Exploration"). */
	topic: string;
	text: string;
}

// ─── Content sources ─────────────────────────────────────────────────────────

/** Content source switches before Bob changes any: Legacy 2014 off, the rest on. */
export const DEFAULT_SOURCE_TOGGLES: ContentSourceToggles = {
	srd: true,
	open5e: true,
	homebrew: true,
	legacy2014: false,
};

/** Source ids of the built-in SRD 5.2 content. */
const SRD_SOURCE_IDS: ReadonlySet<string> = new Set(["srd2024"]);

/**
 * Which Settings switch covers a content source.
 *
 * @param sourceId - A contentSources id ("srd2024", "homebrew-…"); a missing one counts as the SRD.
 * @returns The switch: srd for the SRD 5.2, homebrew for Bob's own entries,
 *   legacy2014 for 2014 content, open5e for anything else downloaded.
 */
export function sourceKeyOf(sourceId: string | null | undefined): ContentSourceKey {
	if (!sourceId || SRD_SOURCE_IDS.has(sourceId)) return "srd";
	if (sourceId.startsWith("homebrew")) return "homebrew";
	if (sourceId.includes("2014")) return "legacy2014";
	return "open5e";
}

/**
 * Whether a source's content is shown under the current switches.
 *
 * @param sourceId - The row's source id.
 * @param toggles - The Settings switches; missing ones use the defaults.
 * @returns True when its switch is on.
 */
export function isSourceShown(sourceId: string, toggles: Partial<ContentSourceToggles> | null | undefined): boolean {
	const key = sourceKeyOf(sourceId);
	return (toggles?.[key] ?? DEFAULT_SOURCE_TOGGLES[key]) !== false;
}

/**
 * Keeps only the rows whose source is switched on.
 *
 * @param rows - Content rows.
 * @param toggles - The Settings switches; missing ones use the defaults.
 * @returns The rows shown, in the same order.
 */
export function filterBySources<T extends { sourceId: string }>(rows: readonly T[], toggles: Partial<ContentSourceToggles> | null | undefined): T[] {
	return rows.filter((r) => isSourceShown(r.sourceId, toggles));
}

/**
 * The switches that have content behind them, from the imported sources.
 *
 * @param sourceIds - Every contentSources id.
 * @returns The switch keys with at least one source.
 */
export function sourceKeysWithContent(sourceIds: readonly string[]): Set<ContentSourceKey> {
	return new Set(sourceIds.map(sourceKeyOf));
}

/**
 * A source chip's label.
 *
 * @param sourceId - The row's source id.
 * @returns "SRD 5.2", "Open5e", "Homebrew" or "Legacy 2014".
 */
export function sourceLabel(sourceId: string): string {
	switch (sourceKeyOf(sourceId)) {
		case "srd":
			return "SRD 5.2";
		case "homebrew":
			return "Homebrew";
		case "legacy2014":
			return "Legacy 2014";
		default:
			return "Open5e";
	}
}

// ─── Small text helpers ──────────────────────────────────────────────────────

/**
 * Reads a JSON list of strings.
 *
 * @param raw - The text.
 * @returns The strings; empty on missing or bad text.
 */
export function jsonList(raw: string | null | undefined): string[] {
	try {
		const v: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

/**
 * Reads a JSON object.
 *
 * @param raw - The text.
 * @returns The object; empty on missing or bad text.
 */
export function jsonObject(raw: string | null | undefined): Record<string, unknown> {
	try {
		const v: unknown = raw ? JSON.parse(raw) : {};
		return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/**
 * Capitalizes the first letter of each word, and turns dashes and underscores into spaces.
 *
 * @param key - A stored key ("very-rare", "light_armor"); missing gives "".
 * @returns The words ("Very Rare").
 */
export function titleWords(key: string | null | undefined): string {
	return (key ?? "")
		.replace(/[-_]/g, " ")
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
		.join(" ");
}

/**
 * A spell level as a short chip ("Cantrip", "1st", "4th").
 *
 * @param level - Spell level 0–9.
 * @returns The label.
 */
export function levelChip(level: number): string {
	if (level === 0) return "Cantrip";
	const suffix = level === 1 ? "st" : level === 2 ? "nd" : level === 3 ? "rd" : "th";
	return `${level}${suffix}`;
}

/**
 * A price in gold as text ("1,500 gp", "5 sp", "—").
 *
 * @param cost - The stored cost in gp ("1500", "0.5").
 * @returns The price.
 */
export function costText(cost: string | null | undefined): string {
	const gp = Number.parseFloat(cost ?? "");
	if (!Number.isFinite(gp) || gp <= 0) return "—";
	const cp = Math.round(gp * 100);
	if (cp % 100 === 0) return `${(cp / 100).toLocaleString("en-US")} gp`;
	if (cp % 10 === 0) return `${cp / 10} sp`;
	return `${cp} cp`;
}

/**
 * A weight as text ("1 lb", "½ lb", "65 lb", "—").
 *
 * @param pounds - The weight.
 * @returns The text.
 */
export function weightLabel(pounds: number | null | undefined): string {
	if (!pounds) return "—";
	if (pounds === 0.5) return "½ lb";
	if (pounds === 0.25) return "¼ lb";
	return `${pounds} lb`;
}

// ─── Entries ─────────────────────────────────────────────────────────────────

/** Item types that are magic even without a rarity. */
// Potions and scrolls aren't here: Open5e files mundane items (Antitoxin; Case, Map or Scroll) under them too.
const MAGIC_TYPES: ReadonlySet<string> = new Set(["wondrous-item", "ring", "rod", "staff", "wand"]);

/** Item types that aren't carried. */
const MOUNT_TYPES: ReadonlySet<string> = new Set(["mount", "land-vehicle", "waterborne-vehicle"]);

/**
 * Whether an item is a mount or vehicle (not carried). Open5e files the SRD
 * Airship as a wondrous item, so it's recognised by name.
 *
 * @param item - The item row.
 * @returns True for mounts and vehicles.
 */
export function isVehicle(item: Pick<ContentItem, "type" | "name">): boolean {
	return MOUNT_TYPES.has(item.type) || /^airship$/i.test((item.name ?? "").trim());
}

/** Magic items Open5e serves from its ordinary items list, with no rarity: potions of healing, giant strength, and spell scrolls. */
const MAGIC_NAMES = /^(potions? of |spell scroll\b)/i;

/**
 * Whether an item is magic: it has a rarity or an attunement value (the
 * importer sets both on magic items), is a magic-only type, or is one of the
 * SRD's magic potions and scrolls served without a rarity. Vehicles aren't.
 *
 * @param item - The item row.
 * @returns True for magic items.
 */
export function isMagicItem(item: Pick<ContentItem, "rarity" | "requiresAttunement" | "type"> & { name?: string }): boolean {
	if (item.name && isVehicle({ type: item.type, name: item.name })) return false;
	return !!item.rarity || (item.requiresAttunement !== null && item.requiresAttunement !== undefined) || MAGIC_TYPES.has(item.type) || MAGIC_NAMES.test(item.name ?? "");
}

/** Feat types, as labels, in filter-chip order. */
const FEAT_TYPES: readonly [string, string][] = [
	["FEAT_ORIGIN", "Origin feat"],
	["FEAT", "General feat"],
	["FEAT_FIGHTING_STYLE", "Fighting style"],
	["FEAT_EPIC_BOON", "Epic boon"],
	["FEAT_CLASS", "Class feat"],
];

/**
 * A feat type's label.
 *
 * @param featureType - The stored type ("FEAT_ORIGIN").
 * @returns The label ("Origin feat").
 */
export function featTypeLabel(featureType: string): string {
	return FEAT_TYPES.find(([k]) => k === featureType)?.[1] ?? "Feat";
}

/** Rarities, in filter-chip order. */
const RARITIES: readonly string[] = ["common", "uncommon", "rare", "very-rare", "legendary", "artifact"];

/**
 * A rarity's sort position.
 *
 * @param rarity - The stored rarity, or null.
 * @returns Its index, with unknown rarities last.
 */
function rarityRank(rarity: string | null): number {
	const i = RARITIES.indexOf((rarity ?? "").toLowerCase().replace(/\s+/g, "-"));
	return i < 0 ? RARITIES.length : i;
}

/** Challenge rating bands for the monster filter chips. */
const CR_BANDS: readonly { label: string; max: number }[] = [
	{ label: "CR 0–1", max: 1 },
	{ label: "CR 2–4", max: 4 },
	{ label: "CR 5–10", max: 10 },
	{ label: "CR 11–16", max: 16 },
	{ label: "CR 17+", max: Infinity },
];

/**
 * A challenge rating as text ("1/8", "1/2", "3").
 *
 * @param cr - The rating.
 * @returns The text.
 */
export function crText(cr: number): string {
	if (cr === 0.125) return "1/8";
	if (cr === 0.25) return "1/4";
	if (cr === 0.5) return "1/2";
	return String(cr);
}

/**
 * Turns one category's content rows into list entries.
 *
 * @param category - The category.
 * @param rows - Its rows (spells, items… or rules), raw from the database.
 * @returns The entries, sorted by name.
 */
export function toEntries(category: CompendiumCategory, rows: readonly unknown[]): CompendiumEntry[] {
	const out = rows.map((r) => toEntry(category, r));
	return out.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
}

/**
 * Turns one content row into a list entry.
 *
 * @param category - The row's category.
 * @param row - The row, raw from the database (booleans as 0/1, JSON as text).
 * @returns The entry.
 */
export function toEntry(category: CompendiumCategory, row: unknown): CompendiumEntry {
	const base = row as { id: string; sourceId: string; name: string };
	/**
	 * Builds the entry from the row's id, source and name plus its own lines.
	 *
	 * @param sub - The italic second line.
	 * @param chip - The row's chip.
	 * @param group - Its filter chip, or null.
	 * @param groupRank - The filter chip's sort position.
	 * @returns The entry.
	 */
	const entry = (sub: string, chip: string, group: string | null = null, groupRank = 0): CompendiumEntry => ({
		category,
		id: base.id,
		sourceId: base.sourceId,
		name: base.name,
		sub,
		chip,
		group,
		groupRank,
	});
	switch (category) {
		case "spells": {
			const s = row as ContentSpell;
			const tags = [titleWords(s.school), s.ritual ? "ritual" : null, s.concentration ? "conc." : null].filter(Boolean);
			return entry(tags.join(" · "), levelChip(s.level), levelChip(s.level), s.level);
		}
		case "classes": {
			const c = row as ContentClass;
			const caster = !c.casterType || c.casterType === "NONE" ? "no spellcasting" : `${titleWords(c.casterType)} caster`;
			return entry(`d${c.hitDie} hit die · ${caster}`, "Class");
		}
		case "species": {
			const r = row as ContentRace;
			return entry(`${titleWords(r.size)} · Speed ${r.speed} ft`, "Species");
		}
		case "backgrounds": {
			const b = row as ContentBackground;
			const skills = jsonList(b.skillProficiencies).map(titleWords).join(", ");
			return entry(skills || "Background", "Background");
		}
		case "feats": {
			const f = row as ContentFeature;
			const label = featTypeLabel(f.featureType);
			const rank = FEAT_TYPES.findIndex(([k]) => k === f.featureType);
			return entry(f.prerequisite ? `${label} · ${f.prerequisite}` : label, "Feat", label, rank < 0 ? FEAT_TYPES.length : rank);
		}
		case "equipment": {
			const i = row as ContentItem;
			const group = equipmentGroup(i);
			return entry([titleWords(i.type), weightLabel(i.weight), costText(i.cost)].filter((x) => x !== "—").join(" · "), group.label, group.label, group.rank);
		}
		case "magicItems": {
			const i = row as ContentItem;
			const rarity = i.rarity ? titleWords(i.rarity) : "Unknown rarity";
			const attune = i.requiresAttunement ? " · attunement" : "";
			return entry(`${titleWords(i.type)} · ${rarity.toLowerCase()}${attune}`, rarity, rarity, rarityRank(i.rarity));
		}
		case "monsters": {
			const m = row as ContentMonster;
			const band = CR_BANDS.findIndex((b) => m.cr <= b.max);
			return entry(`CR ${crText(m.cr)} ${(m.type ?? "").replace(/-/g, " ")}`, `CR ${crText(m.cr)}`, CR_BANDS[band].label, band);
		}
		case "conditions":
			return entry("Condition", "Condition");
		case "rules": {
			const r = row as RuleEntry;
			return entry(r.topic, "Rule", r.topic, 0);
		}
	}
}

/** Equipment groups, in filter-chip order. */
const EQUIPMENT_GROUPS = ["Weapon", "Armor", "Gear", "Tools", "Mount"] as const;

/**
 * Which equipment group an item belongs to.
 *
 * @param item - The item row.
 * @returns The group's label and sort position.
 */
function equipmentGroup(item: ContentItem): { label: string; rank: number } {
	let label: (typeof EQUIPMENT_GROUPS)[number] = "Gear";
	if (item.damageDice) label = "Weapon";
	else if (item.baseAc !== null && item.baseAc !== undefined) label = "Armor";
	else if (item.type === "tools") label = "Tools";
	else if (isVehicle(item)) label = "Mount";
	return { label, rank: EQUIPMENT_GROUPS.indexOf(label) };
}

/**
 * The filter chips a list offers: its entries' groups, in order.
 *
 * @param entries - The category's entries.
 * @returns The group labels; empty when fewer than two groups exist.
 */
export function groupsOf(entries: readonly CompendiumEntry[]): string[] {
	const ranks = new Map<string, number>();
	for (const e of entries) if (e.group !== null && !ranks.has(e.group)) ranks.set(e.group, e.groupRank);
	const groups = [...ranks.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([g]) => g);
	return groups.length < 2 ? [] : groups;
}

/**
 * Filters entries by a search and a filter chip. Names that start with the
 * search come first.
 *
 * @param entries - The entries.
 * @param query - Search text (case is ignored; blank matches all).
 * @param group - The chosen filter chip, or null for all.
 * @returns The matching entries.
 */
export function searchEntries(entries: readonly CompendiumEntry[], query: string, group: string | null = null): CompendiumEntry[] {
	const q = query.trim().toLowerCase();
	const hits = entries.filter((e) => (group === null || e.group === group) && (!q || e.name.toLowerCase().includes(q)));
	if (!q) return hits;
	const starts = hits.filter((e) => e.name.toLowerCase().startsWith(q));
	return [...starts, ...hits.filter((e) => !e.name.toLowerCase().startsWith(q))];
}

// ─── Bookmarks and recently viewed ───────────────────────────────────────────

/** How many entries Recently viewed keeps. */
export const RECENT_LIMIT = 10;

/**
 * Whether two references name the same entry.
 *
 * @param a - One reference.
 * @param b - The other.
 * @returns True when category and id match.
 */
export function sameRef(a: CompendiumRef, b: CompendiumRef): boolean {
	return a.category === b.category && a.id === b.id;
}

/**
 * Whether an entry is bookmarked.
 *
 * @param bookmarks - The bookmarks.
 * @param ref - The entry.
 * @returns True when it's in the list.
 */
export function isBookmarked(bookmarks: readonly CompendiumRef[], ref: CompendiumRef): boolean {
	return bookmarks.some((b) => sameRef(b, ref));
}

/**
 * Adds or removes a bookmark.
 *
 * @param bookmarks - The bookmarks, newest first.
 * @param ref - The entry.
 * @returns The new list: without the entry if it was there, else with it first.
 */
export function toggleBookmark(bookmarks: readonly CompendiumRef[], ref: CompendiumRef): CompendiumRef[] {
	if (isBookmarked(bookmarks, ref)) return bookmarks.filter((b) => !sameRef(b, ref));
	return [{ category: ref.category, id: ref.id }, ...bookmarks];
}

/**
 * Puts an entry at the front of Recently viewed.
 *
 * @param recent - The list, newest first.
 * @param ref - The entry opened.
 * @param limit - Most entries kept.
 * @returns The new list (the same list when the entry is already first).
 */
export function pushRecent(recent: readonly CompendiumRef[], ref: CompendiumRef, limit: number = RECENT_LIMIT): CompendiumRef[] {
	if (recent.length && sameRef(recent[0], ref)) return recent as CompendiumRef[];
	return [{ category: ref.category, id: ref.id }, ...recent.filter((r) => !sameRef(r, ref))].slice(0, limit);
}

/**
 * Looks up the entries a list of references points at, skipping ones that are
 * gone or hidden by a source switch.
 *
 * @param refs - The references.
 * @param entries - Every shown entry, by category.
 * @returns The entries, in the references' order.
 */
export function resolveRefs(refs: readonly CompendiumRef[], entries: Partial<Record<CompendiumCategory, readonly CompendiumEntry[]>>): CompendiumEntry[] {
	const out: CompendiumEntry[] = [];
	for (const r of refs) {
		const e = entries[r.category]?.find((x) => x.id === r.id);
		if (e) out.push(e);
	}
	return out;
}

// ─── Monsters ────────────────────────────────────────────────────────────────

/** The six abilities, as stat block labels and stored keys. */
export const MONSTER_ABILITIES: readonly [string, string][] = [
	["STR", "strength"],
	["DEX", "dexterity"],
	["CON", "constitution"],
	["INT", "intelligence"],
	["WIS", "wisdom"],
	["CHA", "charisma"],
];

/**
 * An ability score's modifier.
 *
 * @param score - The score.
 * @returns The modifier (score − 10) ÷ 2, rounded down.
 */
export function abilityModifier(score: number): number {
	return Math.floor((score - 10) / 2);
}

/**
 * A modifier with its sign ("+5", "−2", "+0").
 *
 * @param n - The modifier.
 * @returns The text.
 */
export function signedText(n: number): string {
	return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

/**
 * A monster's average hit points from its hit dice.
 *
 * @param hitDice - The formula ("7d10+21").
 * @returns The average, rounded down; null when it can't be read.
 */
export function averageHp(hitDice: string): number | null {
	const parsed = parseDamageFormula(hitDice);
	if (!parsed || parsed.dice.length === 0) return null;
	const dice = parsed.dice.reduce((sum, d) => sum + (d.count * (d.sides + 1)) / 2, 0);
	return Math.max(1, Math.floor(dice + parsed.modifier));
}

/**
 * A monster's speeds as text ("40 ft, climb 40 ft", "30 ft, fly 60 ft (hover)").
 *
 * Rows imported with `explicit: true` hold only the stat block's own speeds.
 * Older rows hold Open5e's speed_all, which adds every creature's ordinary
 * movement (crawling, and climbing and swimming at half speed); for those,
 * crawl and any climb or swim of exactly half the walking speed are left out.
 *
 * @param raw - The speeds JSON ({walk, climb, fly, hover, explicit, …}).
 * @returns The text; "—" when there are none.
 */
export function speedText(raw: string): string {
	const s = jsonObject(raw);
	const explicit = s.explicit === true;
	const walk = typeof s.walk === "number" ? s.walk : 0;
	const parts: string[] = [];
	if (walk > 0) parts.push(`${walk} ft`);
	for (const kind of ["burrow", "climb", "fly", "swim", "crawl"]) {
		const v = s[kind];
		if (typeof v !== "number" || v <= 0) continue;
		if (!explicit && (kind === "crawl" || ((kind === "climb" || kind === "swim") && walk > 0 && v === Math.floor(walk / 2)))) continue;
		parts.push(`${kind} ${v} ft${kind === "fly" && s.hover === true ? " (hover)" : ""}`);
	}
	return parts.length ? parts.join(", ") : "—";
}

/**
 * A monster's senses as text ("Darkvision 60 ft, Passive Perception 15").
 *
 * @param raw - The senses JSON ({darkvision, blindsight, …, passivePerception}).
 * @returns The text.
 */
export function sensesText(raw: string): string {
	const s = jsonObject(raw);
	const parts: string[] = [];
	for (const kind of ["blindsight", "darkvision", "tremorsense", "truesight"]) {
		const v = s[kind];
		if (typeof v === "number" && v > 0) parts.push(`${titleWords(kind)} ${v} ft`);
	}
	parts.push(`Passive Perception ${typeof s.passivePerception === "number" ? s.passivePerception : 10}`);
	return parts.join(", ");
}

/**
 * A list of bonuses as text ("Dex +5, Con +8").
 *
 * @param raw - JSON {key: bonus}, e.g. saving throws or skills.
 * @param short - Use three-letter ability names (for saving throws).
 * @returns The text, or null when empty.
 */
export function bonusesText(raw: string | null, short = false): string | null {
	const o = jsonObject(raw);
	const parts = Object.entries(o)
		.filter((e): e is [string, number] => typeof e[1] === "number")
		.map(([k, v]) => `${short ? titleWords(k).slice(0, 3) : titleWords(k)} ${signedText(v)}`);
	return parts.length ? parts.join(", ") : null;
}

/**
 * A JSON list of keys as text ("Fire, Cold").
 *
 * @param raw - The list.
 * @returns The text, or null when empty.
 */
export function keysText(raw: string | null): string | null {
	const parts = jsonList(raw).map(titleWords);
	return parts.length ? parts.join(", ") : null;
}

/**
 * The XP a monster is worth, from its extra data.
 *
 * @param monster - The monster row.
 * @returns The XP, or null when not stored.
 */
export function monsterXp(monster: Pick<ContentMonster, "extraData">): number | null {
	const xp = jsonObject(monster.extraData).experiencePoints;
	return typeof xp === "number" ? xp : null;
}

/**
 * A monster's size, type and alignment line ("Large Monstrosity, Unaligned").
 *
 * @param monster - The monster row.
 * @returns The line.
 */
export function monsterKindLine(monster: Pick<ContentMonster, "size" | "type" | "extraData">): string {
	const alignment = jsonObject(monster.extraData).alignment;
	const kind = `${titleWords(monster.size)} ${titleWords(monster.type)}`;
	return typeof alignment === "string" && alignment ? `${kind}, ${titleWords(alignment)}` : kind;
}

/** What a monster attack rolls. */
export interface MonsterAttack {
	/** The action's name ("Rend"). */
	name: string;
	/** Bonus to hit. */
	attackBonus: number;
	/** The damage, or null when the attack deals none. */
	damage: DamageSpec | null;
}

/**
 * Reads the damage a hit deals from an action's text: the first damage, and
 * any damage joined to it with "plus" ("Hit: 13 (2d6 + 6) Slashing damage plus
 * 4 (1d8) Acid damage" gives 2d6 + 6 slashing and 1d8 acid). Alternative
 * damage ("or 12 (2d8 + 3) Piercing damage if the target is Grappled") and
 * later or conditional damage ("plus 2 (1d4) Slashing damage if the attack
 * roll had Advantage", "at the start of each turn") are left out, but a "plus"
 * after an alternative still counts. Flat damage ("Hit: 1 Bludgeoning damage") is read too.
 *
 * @param text - The action's description.
 * @returns The damage parts in order; empty when the text names none.
 */
export function damageFromText(text: string | null | undefined): { formula: string; type: string }[] {
	const src = text ?? "";
	const hit = src.search(/\bHit:/i);
	const from = hit >= 0 ? src.slice(hit) : src;
	// "13 (2d6 + 6) Slashing damage" or "1 Bludgeoning damage".
	const one = /(?:(\d+)\s*\((\d+d\d+(?:\s*[+\-−]\s*\d+)?)\)|(\d+))\s+([A-Za-z]+)\s+damage/iy;
	const out: { formula: string; type: string }[] = [];
	const first = /(?:\d+\s*\(\d+d\d+(?:\s*[+\-−]\s*\d+)?\)|\d+)\s+[A-Za-z]+\s+damage/i.exec(from);
	if (!first) return out;
	let at = first.index;
	for (;;) {
		one.lastIndex = at;
		const m = one.exec(from);
		if (!m) break;
		// A "plus" that only applies sometimes ("if the attack roll had Advantage", "at the start of each turn") isn't rolled.
		if (out.length && /^\s*(?:if|when|while|unless|against|at the start|at the end)\b/i.test(from.slice(one.lastIndex))) break;
		out.push({ formula: m[2] ?? m[3], type: m[4].toLowerCase() });
		// Skip an alternative ("—or 12 (2d8 + 3) Piercing damage if the target is Grappled—"), keeping the "plus" after it.
		const next = /^(?:\s*[,—–]\s*or\b[^.]*?(?:[—–]|,)\s*(?=plus\b))?,?\s*plus\s+/i.exec(from.slice(one.lastIndex));
		if (!next) break;
		at = one.lastIndex + next[0].length;
	}
	return out;
}

/**
 * The to-hit bonus written in an action's text ("Melee Attack Roll: +11"), for
 * actions imported without one.
 *
 * @param text - The action's description.
 * @returns The bonus, or null when the text has no attack roll.
 */
export function attackBonusFromText(text: string | null | undefined): number | null {
	const m = /Attack Roll:\s*([+\-−])\s*(\d+)/i.exec(text ?? "");
	if (!m) return null;
	const n = parseInt(m[2], 10);
	return m[1] === "+" ? n : -n;
}

/**
 * Reads the attack roll and damage from a monster action. The bonus comes
 * from the stored value, else the text. Damage comes from the text when it
 * names it, each damage type as its own part (so a dragon's acid is rolled
 * and totalled apart from its slashing), else from the stored dice.
 *
 * @param action - The action row.
 * @returns The attack, or null when the action has no attack roll.
 */
export function monsterAttack(action: Pick<ContentAction, "name" | "attackBonus" | "damageDice" | "damageType"> & { description?: string | null }): MonsterAttack | null {
	const attackBonus = action.attackBonus ?? attackBonusFromText(action.description);
	if (attackBonus === null || attackBonus === undefined) return null;
	const parts: DamageSpec[] = [];
	for (const d of damageFromText(action.description)) {
		const parsed = /d/i.test(d.formula) ? parseDamageFormula(d.formula) : { dice: [], modifier: parseInt(d.formula, 10) };
		if (parsed) parts.push({ ...parsed, damageType: d.type });
	}
	let damage: DamageSpec | null = null;
	if (parts.length === 1) damage = parts[0];
	else if (parts.length > 1) {
		damage = {
			dice: parts.flatMap((p) => p.dice),
			modifier: parts.reduce((n, p) => n + p.modifier, 0),
			damageType: parts.map((p) => p.damageType).join(" + "),
			parts,
		};
	} else if (action.damageDice) {
		const parsed = parseDamageFormula(action.damageDice);
		if (parsed) damage = { ...parsed, damageType: action.damageType ?? null };
	}
	return { name: action.name, attackBonus, damage };
}

/**
 * A condition row's text, for the entry card.
 *
 * @param condition - The condition row.
 * @returns Its description, or a fallback.
 */
export function conditionText(condition: Pick<ContentCondition, "description">): string {
	return condition.description?.trim() || "No description.";
}
