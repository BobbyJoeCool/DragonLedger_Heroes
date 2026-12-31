/**
 * The Spells pane's model (docs/UI_DESIGN.md, "Spells pane"): spell sources
 * (each class with its subclass merged in, the species, and each feat), each with its
 * casting stats and prepared count, and the spells in each, grouped by level
 * with a state icon (not prepared, prepared, always prepared).
 *
 * Spells granted by content are worked out here and never stored: the rows
 * of a subclass's spell table up to the class level, and class features whose
 * text says "you always have the *X* spell prepared".
 *
 * Pure functions over the character's data and the content rows it uses.
 */

import type { AbilityScores, CharacterClass, KnownSpellEntry, NumberOverrides, SpellSlotLevel } from "../types/character";
import type { ContentClass, ContentFeature, ContentSpell, ContentSubclass } from "../types/content";
import type { AbilityKey } from "../types/mechanicalEffects";
import { abilityModifier, characterProficiency } from "./abilities";
import { numberKeys, withHandSet } from "./byHand";
import { sameEntry } from "./freeCasts";
import type { ResolvedEffects } from "./mechanicalEffects";
import { sumParts, type BonusPart } from "./rolls";
import { ABILITY_NAMES, featureParts, type Breakdown } from "./sheetStats";
import { effectiveCasterLevel, highestSpellLevelAvailable } from "./spells";

/** Classes that prepare from their whole class list, so All shows that list (2024). */
const FULL_LIST_CLASSES = new Set(["cleric", "druid", "paladin"]);

/**
 * Spellcasting ability by class (2024). Open5e's class records have none, so
 * the stored value is only a guess from the caster type.
 */
export const SPELLCASTING_ABILITY: Record<string, AbilityKey> = {
	bard: "CHA",
	cleric: "WIS",
	druid: "WIS",
	paladin: "CHA",
	ranger: "WIS",
	sorcerer: "CHA",
	warlock: "CHA",
	wizard: "INT",
};

/** How many unprepared spells a level shows before collapsing the rest. */
export const UNPREPARED_SHOWN = 3;

/** A spell's state icon. */
export type SpellState = "unprepared" | "prepared" | "always";

/** The list filter. */
export type SpellFilter = "all" | "prepared" | "known";

/** What spells of one source are cast with. */
export interface CastingStats {
	ability: AbilityKey;
	saveDc: number;
	attackBonus: number;
}

/** One place spells come from: a class (with its subclass), the species or a feat. */
export interface SpellSource extends CastingStats {
	/** The class id, "species", or a feat's {@link featSourceId}. */
	id: string;
	kind: "class" | "species" | "feat";
	/** "Paladin", or the species' or feat's name. */
	name: string;
	/** The subclass name ("Oath of Devotion"), or null. */
	subclassName: string | null;
	/** Short badge for subclass spells ("Oath"), or null. */
	subclassBadge: string | null;
	/** Prepared count and limit for a class with a Prepared Spells column (and its limit before one set by hand); null otherwise. */
	prepared: { count: number; max: number; worked?: number } | null;
	/** Where the save DC and the attack bonus come from; missing for a source that only stands in for one. */
	numbers?: { saveDc: Breakdown; attack: Breakdown };
	/** Prepares from the whole class list (Cleric, Druid, Paladin). */
	fullList: boolean;
	/**
	 * The highest spell level this source's slots reach (0 for cantrips only). Spells the
	 * character added above it still show, but don't raise it: it limits the full class list,
	 * which entries may be dropped, and which slot levels show.
	 */
	maxLevel: number;
	/** What the class and subclass always have prepared; missing for species and feats. */
	granted?: GrantedSpell[];
}

/** One spell row. */
export interface SpellRow {
	spell: ContentSpell;
	sourceId: string;
	state: SpellState;
	/** In the character's known spells (learned or added). */
	known: boolean;
	/** The feature that grants it ("Paladin's Smite") or that the player picked it for ("Magical Discoveries"), or null. */
	grantedBy: string | null;
	/** Comes from a subclass feature (shows the subclass badge). */
	fromSubclass: boolean;
	/** The known-spell entry, when there is one. */
	entry: KnownSpellEntry | null;
	/** What this spell is cast with, when that isn't what its source's header says; null otherwise. */
	casting: CastingStats | null;
}

/** Spells of one level within a source. */
export interface SpellLevelGroup {
	level: number;
	rows: SpellRow[];
	/** Unprepared rows left out of `rows` until expanded. */
	hidden: SpellRow[];
}

/** A source and its spells. */
export interface SourceSpells {
	source: SpellSource;
	levels: SpellLevelGroup[];
}

/** Everything the model needs. */
export interface SpellbookInput {
	known: KnownSpellEntry[];
	classes: CharacterClass[];
	classRows: Record<string, ContentClass>;
	subclassRows: Record<string, ContentSubclass>;
	/** Feature rows by id (class and subclass features, and the Prepared Spells column). */
	features: Record<string, ContentFeature>;
	/** Every spell row. */
	spells: ContentSpell[];
	scores: AbilityScores;
	level: number;
	speciesName: string | null;
	/** The numbers set by hand. */
	byHand: NumberOverrides;
	/** Resolved effects, for what magic items add to spell attacks and save DCs. */
	effects: Pick<ResolvedEffects, "parts" | "flatBonuses">;
}

/**
 * Reads a class table column's value at a level from a feature's extraData.
 *
 * @param feature - The CLASS_TABLE_DATA feature ("Prepared Spells"), or undefined.
 * @param level - Class level.
 * @returns The number at that level (or the closest lower level), or null.
 */
export function classTableValue(feature: ContentFeature | undefined, level: number): number | null {
	if (!feature?.extraData) return null;
	try {
		const rows = (JSON.parse(feature.extraData) as { classTableData?: { level: number; column_value: string }[] }).classTableData ?? [];
		const at = rows.filter((r) => r.level <= level).sort((a, b) => b.level - a.level)[0];
		const n = at ? parseInt(at.column_value, 10) : NaN;
		return Number.isFinite(n) ? n : null;
	} catch {
		return null;
	}
}

/**
 * Spell names in a subclass spell table ("|3|Protection from Evil and Good, Shield of Faith|") up to a level.
 *
 * @param description - The feature text with the table.
 * @param classLevel - The class level.
 * @returns The spell names gained so far.
 */
export function subclassTableSpells(description: string | null, classLevel: number): string[] {
	const names: string[] = [];
	for (const line of (description ?? "").split("\n")) {
		const m = line.match(/^\s*\|\s*(\d+)\s*\|\s*([^|]+)\|/);
		if (!m || parseInt(m[1], 10) > classLevel) continue;
		names.push(...m[2].split(",").map((n) => n.replace(/\*/g, "").trim()).filter(Boolean));
	}
	return names;
}

/**
 * Spell names a feature's text says are always prepared ("You always have the *Divine Smite* spell prepared").
 *
 * @param description - The feature text.
 * @returns The spell names (empty when there are none).
 */
export function alwaysPreparedSpells(description: string | null): string[] {
	const names: string[] = [];
	for (const m of (description ?? "").matchAll(/always have the ((?:\*[^*]+\*(?:,\s*|\s+and\s+)?)+) spells? prepared/gi)) {
		names.push(...[...m[1].matchAll(/\*([^*]+)\*/g)].map((x) => x[1].trim()));
	}
	return names;
}

/**
 * A short badge for a subclass's spells ("Oath of Devotion" → "Oath", "Life Domain" → "Domain").
 *
 * @param name - The subclass name.
 * @returns The badge.
 */
export function subclassBadgeFor(name: string): string {
	const first = name.match(/^(Oath|Circle|College|Path|Way|School|Order)\b/i);
	if (first) return first[1][0].toUpperCase() + first[1].slice(1).toLowerCase();
	const last = name.match(/\b(Domain|Patron|Archetype|Conclave|Tradition|Origin)$/i);
	return last ? last[1][0].toUpperCase() + last[1].slice(1).toLowerCase() : "Subclass";
}

/**
 * The class's short key ("srd-2024_paladin" → "paladin").
 *
 * @param classId - Class content id.
 * @returns The key.
 */
function classKey(classId: string): string {
	return classId.replace(/^.*?_/, "").toLowerCase();
}

/**
 * Parses a JSON list of strings, empty on bad input.
 *
 * @param raw - The text.
 * @returns The list.
 */
function list(raw: string | null | undefined): string[] {
	try {
		const v: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

/**
 * Feature ids gained up to a level, from a class or subclass progression.
 *
 * @param progression - The progression JSON ([{level, featureId}]).
 * @param level - Class level.
 * @returns The feature ids.
 */
function featuresUpTo(progression: string | null | undefined, level: number): string[] {
	try {
		const rows = JSON.parse(progression ?? "[]") as { level: number; featureId: string }[];
		return rows.filter((r) => r.level <= level).map((r) => r.featureId);
	} catch {
		return [];
	}
}

/** A spell a class or subclass feature gives: always prepared, and not counted toward the prepared limit. */
export interface GrantedSpell {
	/** The spell's name, as the feature writes it. */
	name: string;
	/** The feature's name. */
	by: string;
	/** Whether it comes from the subclass. */
	fromSubclass: boolean;
	/** Set when its feature has a table for each of several options, and which one the character uses isn't known (Circle of the Land). */
	oneOf?: true;
}

/**
 * The spells a class and subclass grant up to a class level: named in class
 * features, then in subclass spell tables and features.
 *
 * @param progression - The class's progression JSON.
 * @param subclassProgression - The subclass's progression JSON, or null.
 * @param level - The class level.
 * @param features - Feature rows by id.
 * @returns The spells, class features first (a spell can be listed twice).
 */
export function grantedSpells(progression: string | null | undefined, subclassProgression: string | null | undefined, level: number, features: Record<string, ContentFeature>): GrantedSpell[] {
	const out: GrantedSpell[] = [];
	for (const fid of featuresUpTo(progression, level)) {
		const f = features[fid];
		for (const name of alwaysPreparedSpells(f?.description ?? null)) out.push({ name, by: f!.name, fromSubclass: false });
	}
	for (const fid of featuresUpTo(subclassProgression, level)) {
		const f = features[fid];
		// "Table: Arid Land", "Table: Polar Land", …: the character has the spells of one of them.
		const oneOf = (f?.description?.match(/^\s*\|\s*1?\d\s*\|/gm) ?? []).length > 0 && (f?.description?.match(/^\s*\|[\s|:-]*-[\s|:-]*\|\s*$/gm) ?? []).length > 1;
		for (const name of subclassTableSpells(f?.description ?? null, level)) out.push({ name, by: f!.name, fromSubclass: true, ...(oneOf ? { oneOf } : {}) });
		for (const name of alwaysPreparedSpells(f?.description ?? null)) out.push({ name, by: f!.name, fromSubclass: true });
	}
	return out;
}

/**
 * The grant that gives a spell for sure, so it needn't be added or picked. Features name their spells, so any source's
 * spell with that name counts; one from only one of a feature's tables (a land the Druid may not have chosen) doesn't.
 *
 * @param granted - What a class and subclass grant ({@link grantedSpells}).
 * @param spell - The spell.
 * @returns The first grant of it, or null when the character's class doesn't grant it.
 */
export function grantOf(granted: readonly GrantedSpell[], spell: Pick<ContentSpell, "name">): GrantedSpell | null {
	return granted.find((g) => !g.oneOf && g.name.toLowerCase() === spell.name.toLowerCase()) ?? null;
}

/**
 * Tells whether a spell is on a class's list.
 *
 * @param spell - The spell.
 * @param classId - Class content id.
 * @returns True when the spell's classes include it.
 */
export function onClassList(spell: ContentSpell, classId: string): boolean {
	return list(spell.classes).includes(classId);
}

/**
 * The best of Intelligence, Wisdom and Charisma (species spells with no chosen ability).
 *
 * @param scores - Ability scores.
 * @returns The ability.
 */
function bestMental(scores: AbilityScores): AbilityKey {
	return (["INT", "WIS", "CHA"] as AbilityKey[]).reduce((best, a) => (scores[a] > scores[best] ? a : best), "CHA" as AbilityKey);
}

/**
 * The id of a feat's spell source.
 *
 * @param name - The feat's name.
 * @returns The id.
 */
export function featSourceId(name: string): string {
	return `feat:${name}`;
}

/**
 * Builds the spellbook: one entry per source with its spells by level, filtered.
 *
 * @param input - The character's spells, classes and content rows.
 * @param filter - All, Prepared or Known.
 * @returns The sources in class order, then the species, then each feat; sources with nothing to show are left out.
 */
export function buildSpellbook(input: SpellbookInput, filter: SpellFilter): SourceSpells[] {
	const { known, classes, classRows, subclassRows, features, spells, scores, level, byHand, effects } = input;
	const prof = characterProficiency(level, byHand);
	const byId = new Map(spells.map((s) => [s.id, s]));
	const byName = new Map(spells.map((s) => [s.name.toLowerCase(), s]));
	const out: SourceSpells[] = [];

	/**
	 * A source's save DC and attack bonus, with where they come from.
	 *
	 * @param sourceId - The source's id, which numbers set by hand are kept under.
	 * @param ability - Its spellcasting ability, or null when it has none.
	 * @returns The two numbers and their breakdowns.
	 */
	const numbersOf = (sourceId: string, ability: AbilityKey | null): Pick<SpellSource, "saveDc" | "attackBonus"> & { numbers: NonNullable<SpellSource["numbers"]> } => {
		const parts: BonusPart[] = [{ label: "Proficiency", amount: prof }, ...(ability ? [{ label: `${ABILITY_NAMES[ability]} modifier`, amount: abilityModifier(scores[ability]) }] : [])];
		const forAttack = [...parts, ...featureParts(effects, ["flat:spellAttack"], effects.flatBonuses.spellAttack)];
		const forDc = [{ label: "Base", amount: 8 }, ...parts, ...featureParts(effects, ["flat:spellSaveDc"], effects.flatBonuses.spellSaveDc)];
		const attack = withHandSet({ total: sumParts(forAttack), parts: forAttack }, numberKeys.spellAttack(sourceId), byHand);
		const saveDc = withHandSet({ total: sumParts(forDc), parts: forDc }, numberKeys.spellDc(sourceId), byHand);
		return { saveDc: saveDc.total, attackBonus: attack.total, numbers: { saveDc, attack } };
	};

	for (const cc of [...classes].sort((a, b) => a.order - b.order)) {
		const row = classRows[cc.classId];
		if (!row) continue;
		const sub = cc.subclassId ? subclassRows[cc.subclassId] ?? null : null;
		const ability =
			SPELLCASTING_ABILITY[classKey(cc.classId)] ??
			(row.casterType && row.casterType !== "NONE" ? ((row.spellcastingAbility?.toUpperCase() as AbilityKey | undefined) ?? null) : null);
		const entries = known.filter((k) => k.source === "class" && k.sourceClassId === cc.classId);

		// Granted spells: feature prose, then the subclass spell table.
		const grants = new Map<string, Omit<GrantedSpell, "name">>();
		const granted = grantedSpells(row.progression, sub?.progression, cc.level, features);
		for (const g of granted) {
			const sp = byName.get(g.name.toLowerCase());
			// One the character surely has wins over one that depends on an option.
			if (sp && !(g.oneOf && grants.has(sp.id))) grants.set(sp.id, g);
		}
		if (!ability && entries.length === 0 && grants.size === 0) continue;

		// Pact Magic: slots reach level 5 at Warlock 9, one level per two Warlock levels (2024 table).
		const slotLevel =
			(row.casterType as string) === "PACT"
				? Math.min(5, Math.ceil(cc.level / 2))
				: highestSpellLevelAvailable(effectiveCasterLevel([{ classLevel: cc.level, casterType: row.casterType ?? "NONE" }]));
		const maxLevel = slotLevel;
		const fullList = FULL_LIST_CLASSES.has(classKey(cc.classId));

		const subclassFeatures = new Set(featuresUpTo(sub?.progression, cc.level));

		const rows = new Map<string, SpellRow>();
		/**
		 * Adds a row for one of the class's spells.
		 *
		 * @param spell - The spell.
		 * @param entry - Its known-spell entry, or null.
		 */
		const add = (spell: ContentSpell, entry: KnownSpellEntry | null) => {
			const found = grants.get(spell.id) ?? null;
			// A spell the player added counts as theirs when the feature may not give it: it can be prepared and removed.
			const grant = found?.oneOf && entry ? null : found;
			const state: SpellState =
				spell.level === 0 || grant || entry?.pickedFor || entry?.alwaysPrepared ? "always" : entry?.isPrepared ? "prepared" : "unprepared";
			rows.set(spell.id, {
				spell,
				sourceId: cc.classId,
				state,
				known: !!entry,
				// Both, when a feature gives a spell that was picked for another one: Swap changes the pick.
				grantedBy: [...new Set([grant?.by, entry?.pickedFor?.name].filter(Boolean))].join(" and ") || null,
				fromSubclass: grant?.fromSubclass ?? subclassFeatures.has(entry?.pickedFor?.featureId ?? ""),
				entry,
				casting: null,
			});
		};
		for (const e of entries) {
			const sp = byId.get(e.contentId);
			if (sp) add(sp, e);
		}
		for (const id of grants.keys()) {
			const sp = byId.get(id);
			if (sp && !rows.has(id)) add(sp, null);
		}
		if (fullList && filter === "all") {
			for (const sp of spells) {
				if (!rows.has(sp.id) && sp.level > 0 && sp.level <= maxLevel && onClassList(sp, cc.classId)) add(sp, null);
			}
		}

		const all = [...rows.values()];
		const preparedMax = classTableValue(features[`${cc.classId}_prepared-spells`], cc.level);
		const preparedByHand = byHand[numberKeys.prepared(cc.classId)];
		const source: SpellSource = {
			id: cc.classId,
			kind: "class",
			name: row.name,
			subclassName: sub?.name ?? null,
			subclassBadge: sub ? subclassBadgeFor(sub.name) : null,
			ability: ability ?? "INT",
			...numbersOf(cc.classId, ability),
			prepared: preparedMax === null ? null : { count: all.filter((r) => r.state === "prepared").length, max: preparedByHand ?? preparedMax, ...(preparedByHand === undefined ? {} : { worked: preparedMax }) },
			fullList,
			maxLevel,
			granted,
		};
		const levels = groupByLevel(all.filter((r) => passes(r, filter)), filter);
		if (levels.length || ability) out.push({ source, levels });
	}

	/**
	 * What a spell cast with an ability has.
	 *
	 * @param ability - The ability.
	 * @returns Its save DC and attack bonus.
	 */
	const castingWith = (ability: AbilityKey): CastingStats => {
		const bonus = prof + abilityModifier(scores[ability]);
		return { ability, saveDc: 8 + bonus + effects.flatBonuses.spellSaveDc, attackBonus: bonus + effects.flatBonuses.spellAttack };
	};
	// The species' own spells first, then each feat's.
	const others = new Map<string, KnownSpellEntry[]>([["species", []]]);
	for (const k of known.filter((e) => e.source === "racial")) {
		const id = k.sourceName ? featSourceId(k.sourceName) : "species";
		others.set(id, [...(others.get(id) ?? []), k]);
	}
	for (const [id, entries] of others) {
		if (entries.length === 0) continue;
		const casting = castingWith(entries.find((e) => e.castingAbility)?.castingAbility ?? bestMental(scores));
		const rows: SpellRow[] = [];
		for (const e of entries) {
			const spell = byId.get(e.contentId);
			// Characters saved before feats had their own source have every feat's spells with the species',
			// so one group can still mix abilities. Such a spell shows its own numbers.
			const own = e.castingAbility && e.castingAbility !== casting.ability ? castingWith(e.castingAbility) : null;
			if (spell) rows.push({ spell, sourceId: id, state: "always", known: true, grantedBy: null, fromSubclass: false, entry: e, casting: own });
		}
		const feat = entries[0].sourceName;
		out.push({
			source: {
				id,
				kind: feat ? "feat" : "species",
				name: feat ?? input.speciesName ?? "Species",
				subclassName: null,
				subclassBadge: null,
				ability: casting.ability,
				...numbersOf(id, casting.ability),
				prepared: null,
				fullList: false,
				maxLevel: Math.max(0, ...rows.map((r) => r.spell.level)),
			},
			levels: groupByLevel(rows.filter((r) => passes(r, filter)), filter),
		});
	}
	return out;
}

/**
 * Whether a row shows under a filter.
 *
 * @param row - The row.
 * @param filter - The filter.
 * @returns True to show it.
 */
function passes(row: SpellRow, filter: SpellFilter): boolean {
	if (filter === "prepared") return row.state !== "unprepared";
	if (filter === "known") return row.known || row.state === "always";
	return true;
}

/**
 * Groups rows by level, A–Z, keeping the first few unprepared rows visible
 * and the rest in `hidden` (only under All, where full class lists are long).
 *
 * @param rows - Rows to group.
 * @param filter - The filter (collapsing only applies to All).
 * @returns Levels in order, empty ones left out.
 */
function groupByLevel(rows: SpellRow[], filter: SpellFilter): SpellLevelGroup[] {
	const levels = [...new Set(rows.map((r) => r.spell.level))].sort((a, b) => a - b);
	return levels.map((level) => {
		const at = rows.filter((r) => r.spell.level === level).sort((a, b) => a.spell.name.localeCompare(b.spell.name));
		if (filter !== "all") return { level, rows: at, hidden: [] };
		const ready = at.filter((r) => r.state !== "unprepared" || r.known);
		const extra = at.filter((r) => r.state === "unprepared" && !r.known);
		const shown = extra.slice(0, UNPREPARED_SHOWN);
		const keep = new Set([...ready, ...shown]);
		return { level, rows: at.filter((r) => keep.has(r)), hidden: extra.slice(UNPREPARED_SHOWN) };
	});
}

/**
 * The All together view: every shown row from every source in one list by level.
 *
 * @param book - The spellbook.
 * @returns Levels with rows from all sources, A–Z (nothing hidden).
 */
export function allTogether(book: SourceSpells[]): SpellLevelGroup[] {
	const rows = book.flatMap((b) => b.levels.flatMap((l) => [...l.rows, ...l.hidden]));
	const levels = [...new Set(rows.map((r) => r.spell.level))].sort((a, b) => a - b);
	return levels.map((level) => ({
		level,
		rows: rows.filter((r) => r.spell.level === level).sort((a, b) => a.spell.name.localeCompare(b.spell.name) || a.sourceId.localeCompare(b.sourceId)),
		hidden: [],
	}));
}

/** What tapping a state icon did. */
export type PrepareResult = { known: KnownSpellEntry[]; blocked: false } | { known: KnownSpellEntry[]; blocked: true; note: string };

/**
 * Taps a row's state icon: prepares an unprepared spell (blocked at the limit) or unprepares a prepared one.
 * Always-prepared spells don't change.
 *
 * @param known - Current known spells.
 * @param row - The row tapped.
 * @param source - Its source.
 * @returns The new known spells, or the same list with a note when blocked.
 */
export function togglePrepared(known: KnownSpellEntry[], row: SpellRow, source: SpellSource): PrepareResult {
	if (row.state === "always") return { known, blocked: false };
	if (row.state === "unprepared") {
		if (source.prepared && source.prepared.count >= source.prepared.max) {
			return { known, blocked: true, note: `${source.prepared.count} of ${source.prepared.max} spells prepared` };
		}
		if (row.entry) return { known: known.map((k) => (sameEntry(k, row.entry) ? { ...k, isPrepared: true } : k)), blocked: false };
		return { known: [...known, newEntry(row, source, { isPrepared: true })], blocked: false };
	}
	// Prepared → unprepared. A full-list caster's list still shows the spell, so the entry can go;
	// an off-list spell (added from All classes) and every other caster's spell stay, unprepared.
	if (droppable(row, source) && row.entry && !row.entry.alwaysPrepared) return { known: known.filter((k) => !sameEntry(k, row.entry)), blocked: false };
	return { known: known.map((k) => (sameEntry(k, row.entry) ? { ...k, isPrepared: false } : k)), blocked: false };
}

/**
 * Long-presses a row's state icon: a circle becomes always prepared (by hand); a
 * hand-set star goes back to a circle. Stars granted by features and cantrips don't change.
 *
 * @param known - Current known spells.
 * @param row - The row.
 * @param source - Its source.
 * @returns The new known spells (the same list when nothing changes).
 */
export function toggleAlwaysPrepared(known: KnownSpellEntry[], row: SpellRow, source: SpellSource): KnownSpellEntry[] {
	if (row.grantedBy || row.spell.level === 0 || source.kind !== "class") return known;
	if (row.state === "always") {
		if (!row.entry) return known;
		if (droppable(row, source)) return known.filter((k) => !sameEntry(k, row.entry));
		return known.map((k) => (sameEntry(k, row.entry) ? { ...k, alwaysPrepared: false, isPrepared: false } : k));
	}
	if (row.entry) return known.map((k) => (sameEntry(k, row.entry) ? { ...k, alwaysPrepared: true, isPrepared: false } : k));
	return [...known, newEntry(row, source, { alwaysPrepared: true })];
}

/**
 * Whether an unprepared row's entry can be dropped: only for a full-list
 * caster, and only when the full list would still show the spell (on the
 * class list, no higher than its spell level).
 *
 * @param row - The row.
 * @param source - Its source.
 * @returns True when dropping the entry keeps the spell visible.
 */
function droppable(row: SpellRow, source: SpellSource): boolean {
	// Without its entry, a spell from one of a feature's tables would show as always prepared again.
	if (source.granted?.some((g) => g.oneOf && g.name.toLowerCase() === row.spell.name.toLowerCase())) return false;
	return source.fullList && source.kind === "class" && onClassList(row.spell, source.id) && row.spell.level <= source.maxLevel;
}

/**
 * A new known-spell entry for a row.
 *
 * @param row - The row.
 * @param source - Its source.
 * @param fields - Extra fields.
 * @returns The entry.
 */
function newEntry(row: SpellRow, source: SpellSource, fields: Partial<KnownSpellEntry>): KnownSpellEntry {
	return {
		contentId: row.spell.id,
		isPrepared: false,
		source: source.kind === "class" ? "class" : "racial",
		sourceClassId: source.kind === "class" ? source.id : undefined,
		...(source.kind === "feat" ? { sourceName: source.name } : {}),
		usesSlot: row.spell.level > 0,
		...fields,
	};
}

/**
 * Adds a spell to a source (the Add spell picker). Species and feat spells above cantrips get one free cast per long rest.
 *
 * @param known - Current known spells.
 * @param spell - The spell.
 * @param source - Where it goes.
 * @returns The new known spells (unchanged when it's already there).
 */
export function addSpell(known: KnownSpellEntry[], spell: ContentSpell, source: Pick<SpellSource, "id" | "kind" | "name">): KnownSpellEntry[] {
	if (isKnownIn(known, spell.id, source)) return known;
	const ofClass = source.kind === "class";
	return [
		...known,
		{
			contentId: spell.id,
			isPrepared: false,
			source: ofClass ? "class" : "racial",
			sourceClassId: ofClass ? source.id : undefined,
			...(source.kind === "feat" ? { sourceName: source.name } : {}),
			usesSlot: ofClass && spell.level > 0,
			...(!ofClass && spell.level > 0 ? { freeCasts: [{ used: 0, max: 1 }] } : {}),
		},
	];
}

/**
 * Removes a spell from a source.
 *
 * @param known - Current known spells.
 * @param spellId - The spell's content id.
 * @param source - The source.
 * @returns The new known spells.
 */
export function removeSpell(known: KnownSpellEntry[], spellId: string, source: Pick<SpellSource, "id" | "kind">): KnownSpellEntry[] {
	return known.filter((k) => !(k.contentId === spellId && matchesSource(k, source)));
}

/**
 * What a swapped spell remembers of the pick it stands in for.
 *
 * @param pick - The pick, from the spell it replaces.
 * @param oldId - The spell it replaces.
 * @param newId - The new spell.
 * @returns The pick, with the spell first picked; without it when that one is back.
 */
function swappedPick({ first = "", ...pick }: NonNullable<KnownSpellEntry["pickedFor"]>, oldId: string, newId: string): NonNullable<KnownSpellEntry["pickedFor"]> {
	const original = first || oldId;
	return original === newId ? pick : { ...pick, first: original };
}

/**
 * Puts another spell in the place of one picked for a feature (Magical Discoveries). It stays picked for that feature.
 *
 * @param known - Current known spells.
 * @param entry - The spell to replace.
 * @param spell - The new spell.
 * @returns The new known spells; the same list when the class has the new spell already.
 */
export function swapSpell(known: KnownSpellEntry[], entry: KnownSpellEntry, spell: ContentSpell): KnownSpellEntry[] {
	const { alwaysPrepared: _star, freeCasts: _casts, ...kept } = entry;
	// Cantrips are always ready; only leveled spells can be always prepared.
	const next: KnownSpellEntry = {
		...kept,
		contentId: spell.id,
		isPrepared: spell.level === 0,
		usesSlot: spell.level > 0,
		...(spell.level > 0 ? { alwaysPrepared: true } : {}),
		...(kept.pickedFor ? { pickedFor: swappedPick(kept.pickedFor, entry.contentId, spell.id) } : {}),
	};
	if (known.some((k) => sameEntry(k, next))) return known;
	return known.map((k) => (sameEntry(k, entry) ? next : k));
}

/**
 * Tells whether a spell is on the list of a class with one of these names, whichever source the class is from.
 *
 * @param spell - The spell.
 * @param names - Class names, as a feature writes them ("Cleric").
 * @returns True when it is.
 */
export function onNamedList(spell: ContentSpell, names: string[]): boolean {
	const wanted = names.map((n) => n.toLowerCase());
	return list(spell.classes).some((id) => wanted.includes(classKey(id)));
}

/**
 * Tells whether a spell is already in a source's known spells.
 *
 * @param known - Known spells.
 * @param spellId - The spell's content id.
 * @param source - The source.
 * @returns True when it's there.
 */
export function isKnownIn(known: KnownSpellEntry[], spellId: string, source: Pick<SpellSource, "id" | "kind">): boolean {
	return known.some((k) => k.contentId === spellId && matchesSource(k, source));
}

/**
 * Whether a known-spell entry belongs to a source.
 *
 * @param k - The entry.
 * @param source - The source.
 * @returns True for a class entry of that class, an entry of that feat, or a species entry (no feat) and the species source.
 */
function matchesSource(k: KnownSpellEntry, source: Pick<SpellSource, "id" | "kind">): boolean {
	if (source.kind === "class") return k.source === "class" && k.sourceClassId === source.id;
	return k.source === "racial" && source.id === (k.sourceName ? featSourceId(k.sourceName) : "species");
}

/**
 * A school's display name ("evocation" → "Evocation").
 *
 * @param key - School key.
 * @returns The name.
 */
export function schoolName(key: string): string {
	return key ? key[0].toUpperCase() + key.slice(1).toLowerCase() : "";
}

/**
 * The components line ("V, S, M").
 *
 * @param raw - The components JSON ({v, s, m, mDesc}).
 * @returns The letters, and the material description or null.
 */
export function componentsOf(raw: string): { short: string; material: string | null } {
	try {
		const c = JSON.parse(raw) as { v?: boolean; s?: boolean; m?: boolean; mDesc?: string | null };
		const parts = [c.v && "V", c.s && "S", c.m && "M"].filter(Boolean) as string[];
		return { short: parts.join(", "), material: c.m ? c.mDesc ?? null : null };
	} catch {
		return { short: "", material: null };
	}
}

/**
 * A level's heading ("Cantrip", "1st Level").
 *
 * @param level - Spell level.
 * @returns The heading.
 */
export function levelName(level: number): string {
	if (level === 0) return "Cantrip";
	const suffix = level === 1 ? "st" : level === 2 ? "nd" : level === 3 ? "rd" : "th";
	return `${level}${suffix} Level`;
}

/**
 * Whether a source casts with Pact Magic (Warlock), whose slots are stored under `pact`.
 *
 * @param source - The source.
 * @returns True for a Warlock class source.
 */
export function usesPactSlots(source: Pick<SpellSource, "id" | "kind">): boolean {
	return source.kind === "class" && classKey(source.id) === "warlock";
}

/**
 * The spell levels whose slots a view should always show, spells or not, so
 * slots stay spendable (for upcasting, or under a filter that hides a level).
 *
 * @param source - The source, or null for All together (every stored numbered slot level).
 * @param spellSlots - The character's slots.
 * @param byHand - The numbers set by hand; a pool set to 0 still shows, so it can be changed back.
 * @returns Levels 1–9 with slots, lowest first. A Warlock gets its pact slot level;
 *   a species or feat source gets none.
 */
export function slotLevelsFor(source: SpellSource | null, spellSlots: Record<string, SpellSlotLevel>, byHand: NumberOverrides = {}): number[] {
	/**
	 * Whether a pool has slots, or was set by hand.
	 *
	 * @param pool - Its key in spellSlots.
	 * @returns True to show it.
	 */
	const shows = (pool: string) => !!spellSlots[pool]?.max || numberKeys.slots(pool) in byHand;
	if (source && source.kind !== "class") return [];
	if (source && usesPactSlots(source)) return shows("pact") ? [source.maxLevel] : [];
	const levels: number[] = [];
	for (let l = 1; l <= 9; l++) {
		if (!shows(String(l))) continue;
		if (source && l > source.maxLevel) continue;
		levels.push(l);
	}
	return levels;
}

/**
 * Adds an empty group for each slot level that has no spells showing.
 *
 * @param levels - The level groups, lowest first.
 * @param slotLevels - Levels whose slot line must show.
 * @returns The groups with empty ones added, lowest first.
 */
export function withSlotLevels(levels: SpellLevelGroup[], slotLevels: number[]): SpellLevelGroup[] {
	const missing = slotLevels.filter((l) => !levels.some((g) => g.level === l));
	if (missing.length === 0) return levels;
	return [...levels, ...missing.map((level) => ({ level, rows: [], hidden: [] }))].sort((a, b) => a.level - b.level);
}
