/**
 * Matches an imported character's content ids to this device's compendium:
 * finds the ones that don't exist here, suggests the closest entry by name,
 * and applies the player's answers. Pure functions, no database.
 */

import type { CharacterBundle } from "../characterExport";
import { readOpenChoices } from "../../engine/openChoices";
import { MAX_LEVEL, fixedHp, itemStackSize } from "../../engine/builder";
import type { CharacterClass, CharacterFeature, CharacterHpRoll, FeatureOverride, InventoryEntry, KnownSpellEntry, SkillEntry } from "../../types/character";
import { SKILLS } from "../../engine/abilities";
import { addFreeCasts } from "../../engine/freeCasts";
import { featureResourceKey } from "../../engine/features";
import { SUBCLASS_FEATURE, idName, nameId, type Catalog, type CatalogEntry, type FreeCastRow, type RefKind } from "./types";

/** One id that isn't in the compendium. */
export interface Unmatched {
	/** The key of its answer in {@link Fixes}, from {@link refKey}. */
	key: string;
	kind: RefKind;
	/** The id in the file. */
	id: string;
	/** A readable name for it. */
	name: string;
	/** Subclasses only: the class id (as in the file) it was taken in. */
	classId?: string;
	/** Items only: it has a tool row on the Stats pane, so it can only be matched to a tool. */
	tool?: boolean;
	/** Items only: other items are in it, so it can only be matched to a container. */
	holds?: boolean;
	/** Items only: its contents don't add to the load, so it can only be matched to a container like that. */
	weightless?: boolean;
}

/** The player's answers by {@link Unmatched} key: a compendium id, or null to go without a match. */
export type Fixes = Record<string, string | null>;

/** Marks an inventory entry that carries its own details instead of a compendium item. */
const CUSTOM_ITEM = "custom";

/** How alike two names must be (0 to 1) before one is suggested for the other. */
const SUGGEST_AT = 0.5;

/** The same for spells and items: there are hundreds, so a half-alike name is usually another thing ("Blade Ward", "Blade Barrier"). */
const SUGGEST_CLOSE_AT = 0.7;

/**
 * The key an id's answer is kept under. A subclass's includes its class: two
 * characters can have the same subclass id in different classes, and an answer
 * for one mustn't change the other.
 *
 * @param kind - The id's kind.
 * @param id - The id in the file.
 * @param classId - Subclasses only: the class id (as in the file) it was taken in.
 * @returns The key.
 */
function refKey(kind: RefKind, id: string, classId?: string): string {
	return kind === "subclass" ? `${kind}:${id}@${classId}` : `${kind}:${id}`;
}

/**
 * Every content id a character points to.
 *
 * @param bundle - The character.
 * @returns One entry per use (the same id can appear more than once).
 */
function references({ character, state, companions, transforms }: CharacterBundle): { kind: RefKind; id: string; name?: string; classId?: string; tool?: boolean; holds?: boolean; weightless?: boolean }[] {
	const conditions = [...state.conditions, ...companions.flatMap((c) => c.conditions)];
	const holders = new Set(state.inventory.map((e) => e.containerId));
	return [
		...character.classes.map((c) => ({ kind: "class" as const, id: c.classId })),
		...character.classes.flatMap((c) => (c.subclassId ? [{ kind: "subclass" as const, id: c.subclassId, classId: c.classId }] : [])),
		...[character.raceId, character.subraceId].flatMap((id) => (id ? [{ kind: "species" as const, id }] : [])),
		...(character.backgroundId ? [{ kind: "background" as const, id: character.backgroundId }] : []),
		...state.knownSpells.map((s) => ({ kind: "spell" as const, id: s.contentId })),
		// Concentration can be on a spell that has since left the spellbook.
		...(state.activeSpells ?? []).map((s) => ({ kind: "spell" as const, id: s.spellId, name: s.name })),
		...(state.combat.concentration ? [{ kind: "spell" as const, id: state.combat.concentration.spellId, name: state.combat.concentration.name }] : []),
		...state.inventory.filter((e) => e.itemContentId !== CUSTOM_ITEM).map((e) => ({ kind: "item" as const, id: e.itemContentId, name: e.customName, holds: holders.has(e.id), weightless: !!e.custom?.contentsWeightless })),
		...state.skillEntries.flatMap((s) => (s.kind === "tool" && s.baseKey ? [{ kind: "item" as const, id: s.baseKey, tool: true }] : [])),
		...conditions.map((c) => ({ kind: "condition" as const, id: c.conditionContentId })),
		...[...companions, ...transforms].map((c) => ({ kind: "creature" as const, id: c.contentMonsterId })),
	];
}

/**
 * The content ids that need an answer, each listed once: the ones that aren't
 * on this device or in the file itself (custom entries), and a subclass whose class is matched to a different one.
 *
 * @param bundles - The characters being imported.
 * @param catalog - What's on this device.
 * @param fixes - The answers so far.
 * @returns The ids: classes first, then in the order the character sheet lists them.
 */
export function findUnmatched(bundles: CharacterBundle[], catalog: Catalog, fixes: Fixes = {}): Unmatched[] {
	const known = Object.fromEntries(Object.entries(catalog).map(([kind, rows]) => [kind, new Map(rows.map((r) => [r.id, r]))])) as Record<RefKind, Map<string, CatalogEntry>>;
	const carried = new Set(bundles.flatMap((b) => b.customEntries ?? []).map((e) => `${e.kind}:${e.id}`));
	const out = new Map<string, Unmatched>();
	for (const { kind, id, name, classId, tool, holds, weightless } of bundles.flatMap(references)) {
		const key = refKey(kind, id, classId);
		const entry = known[kind].get(id);
		const fits = kind !== "subclass" || entry?.classId === (fixes[`class:${classId}`] ?? classId);
		if ((entry && fits) || carried.has(`${kind}:${id}`)) continue;
		const listed = out.get(key);
		// The same item can be in the inventory and on the Stats pane.
		if (listed) {
			listed.tool ||= tool;
			listed.holds ||= holds;
			listed.weightless ||= weightless;
		} else out.set(key, { key, kind, id, name: name || entry?.name || idName(id) || id, classId, tool, holds, weightless });
	}
	const order: RefKind[] = ["class", "subclass", "species", "background", "spell", "item", "condition", "creature"];
	return [...out.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/**
 * A name without case, accents, punctuation or spaces, so "Explorers Pack" equals "Explorer’s Pack".
 *
 * @param name - The name.
 * @returns Its letters and digits.
 */
export function plainName(name: string): string {
	return name
		.normalize("NFD")
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "");
}

/** Words most subclass names share, which would make "College of Swords" look like "College of Lore". */
const SUBCLASS_WORDS = /\b(arcane|bloodline|circle|college|domain|oath|of|path|patron|school|sorcery|the|warrior|way)\b/gi;

/**
 * A name as it's compared for suggestions.
 *
 * @param kind - The kind of content.
 * @param name - The name.
 * @returns The plain name; a subclass's without the words most of them share.
 */
export function comparedName(kind: RefKind, name: string): string {
	return (kind === "subclass" && plainName(name.replace(SUBCLASS_WORDS, " "))) || plainName(name);
}

/**
 * How alike two names are: the share of letter pairs they have in common (Dice's coefficient).
 *
 * @param a - One name, already plain.
 * @param b - The other, already plain.
 * @returns 0 (nothing in common) to 1 (the same).
 */
function likeness(a: string, b: string): number {
	if (a === b) return 1;
	if (a.length < 2 || b.length < 2) return 0;
	const pairs = new Map<string, number>();
	for (let i = 0; i < a.length - 1; i++) pairs.set(a.slice(i, i + 2), (pairs.get(a.slice(i, i + 2)) ?? 0) + 1);
	let shared = 0;
	for (let i = 0; i < b.length - 1; i++) {
		const pair = b.slice(i, i + 2);
		const left = pairs.get(pair) ?? 0;
		// Each pair counts once per time it appears in both names.
		if (left > 0) {
			pairs.set(pair, left - 1);
			shared++;
		}
	}
	return (2 * shared) / (a.length + b.length - 2);
}

/**
 * The entries an unmatched id can be matched to, most alike first.
 *
 * @param item - The unmatched id.
 * @param catalog - What's on this device.
 * @param fixes - The answers so far.
 * @returns The entries: only the matched class's for a subclass, only tools for a tool, only containers for something with items in it, only weightless ones for something whose contents weigh nothing.
 */
export function candidates(item: Unmatched, catalog: Catalog, fixes: Fixes): CatalogEntry[] {
	const classId = item.classId ? (fixes[`class:${item.classId}`] ?? item.classId) : null;
	const name = comparedName(item.kind, item.name);
	return catalog[item.kind]
		.filter((e) => (item.kind !== "subclass" || e.classId === classId) && (!item.tool || e.tool) && (!item.holds || e.container) && (!item.weightless || e.weightless))
		.map((entry) => ({ entry, score: likeness(name, comparedName(item.kind, entry.name)) }))
		.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
		.map((x) => x.entry);
}

/**
 * Fills in every missing answer: the closest name when it's close enough, otherwise no match.
 *
 * @param bundles - The characters being imported.
 * @param catalog - What's on this device.
 * @param given - The answers so far; they are kept.
 * @returns All the answers.
 */
export function suggestFixes(bundles: CharacterBundle[], catalog: Catalog, given: Fixes = {}): Fixes {
	const fixes = { ...given };
	// Twice: which subclasses need an answer depends on the classes answered the first time.
	for (const kinds of [["class"], null]) {
		for (const item of findUnmatched(bundles, catalog, fixes)) {
			if ((kinds && !kinds.includes(item.kind)) || item.key in fixes) continue;
			const best = candidates(item, catalog, fixes)[0];
			fixes[item.key] = best && likeness(comparedName(item.kind, item.name), comparedName(item.kind, best.name)) >= (item.kind === "spell" || item.kind === "item" ? SUGGEST_CLOSE_AT : SUGGEST_AT) ? best.id : null;
		}
	}
	return fixes;
}

/**
 * The answers when a file is checked again with more content on the device: what
 * the player picked stays for things that still need a match, and the rest is suggested anew.
 *
 * @param bundles - The characters being imported.
 * @param catalog - What's on this device now.
 * @param picked - The answers the player gave.
 * @returns All the answers.
 */
export function answersAgain(bundles: CharacterBundle[], catalog: Catalog, picked: Fixes): Fixes {
	/**
	 * The player's answers that still fit.
	 *
	 * @param fixes - The answers that decide which subclasses need one, and of which class.
	 * @returns The answers for things that still need a match, to something that is still there.
	 */
	const still = (fixes: Fixes): Fixes => {
		const open = new Map(findUnmatched(bundles, catalog, fixes).map((u) => [u.key, u]));
		return Object.fromEntries(
			Object.entries(picked).filter(([key, id]) => {
				const u = open.get(key);
				if (!u) return false;
				const classId = u.classId && (fixes[`class:${u.classId}`] ?? u.classId);
				return id === null || catalog[u.kind].some((e) => e.id === id && (u.kind !== "subclass" || e.classId === classId));
			}),
		);
	};
	// Classes first: once a class is here itself, a subclass picked for its match doesn't fit it anymore.
	const classes = Object.fromEntries(Object.entries(still(picked)).filter(([key]) => key.startsWith("class:")));
	return suggestFixes(bundles, catalog, { ...still(classes), ...classes });
}

/**
 * Gives a character whose file only has names the ids of the entries with
 * exactly those names, so only real differences are left to answer. An item
 * found this way drops the details it carried in case nothing matched. One
 * with things in it needs a container, and one whose contents weigh nothing
 * needs one like that: another match would empty it or change the load.
 *
 * @param bundle - The character, with stand-in ids (`nameId` in types.ts).
 * @param catalog - What's on this device.
 * @returns A new bundle; names that aren't in the compendium keep their stand-in.
 */
export function matchNames(bundle: CharacterBundle, catalog: Catalog): CharacterBundle {
	const byName = Object.fromEntries(
		Object.entries(catalog).map(([kind, rows]) => [kind, new Map(rows.map((r) => [plainName(r.name) + (kind === "subclass" ? `@${r.classId}` : ""), r.id]))]),
	) as Record<RefKind, Map<string, string>>;
	/**
	 * The entry with an id's name.
	 *
	 * @param kind - The kind.
	 * @param id - The stand-in id.
	 * @param classId - Subclasses only: the matched class's id.
	 * @returns Its id, or the stand-in when there is none.
	 */
	const find = <T extends string | null>(kind: RefKind, id: T, classId?: string): T => ((id && byName[kind].get(plainName(idName(id)) + (classId ? `@${classId}` : ""))) || id) as T;
	const { character, state } = bundle;
	const items = new Map(catalog.item.map((i) => [i.id, i]));
	/**
	 * Whether an item with the same name can take an entry's place.
	 *
	 * @param e - The entry.
	 * @param id - The item.
	 * @returns False when something about its contents would be lost.
	 */
	const fits = (e: InventoryEntry, id: string) => (!holders.has(e.id) || items.get(id)?.container) && (!e.custom?.contentsWeightless || items.get(id)?.weightless);
	const holders = new Set(state.inventory.map((e) => e.containerId));
	return {
		...bundle,
		character: {
			...character,
			raceId: find("species", character.raceId),
			backgroundId: find("background", character.backgroundId),
			classes: character.classes.map((c) => {
				const classId = find("class", c.classId);
				return { ...c, classId, subclassId: find("subclass", c.subclassId, classId) };
			}),
		},
		hpRolls: bundle.hpRolls.map((h) => ({ ...h, classId: find("class", h.classId) })),
		features: bundle.features.map((f) => {
			const { freeCastOf } = (f.chosenOptions ?? {}) as FreeCastRow;
			return freeCastOf ? { ...f, chosenOptions: { ...(f.chosenOptions as object), freeCastOf: find("spell", freeCastOf) } } : f;
		}),
		state: {
			...state,
			// Another app's file has spent hit dice by class (see applyFixes).
			hitDiceUsed: Object.fromEntries(Object.entries(state.hitDiceUsed).map(([key, used]) => [find("class", key), used])),
			knownSpells: state.knownSpells.map((s) => ({ ...s, contentId: find("spell", s.contentId), ...(s.sourceClassId ? { sourceClassId: find("class", s.sourceClassId) } : {}) })),
			inventory: state.inventory.map((e) => {
				const id = find("item", e.itemContentId);
				if (id === e.itemContentId || !fits(e, id)) return e;
				const { custom: _details, customName: _name, ...rest } = e;
				return { ...rest, itemContentId: id };
			}),
		},
	};
}

/** Bracketed notes that aren't a choice: dice and numbers ("d8", "2nd"), "one use", "replaces the Natural Explorer feature". */
const NOT_A_CHOICE = /\d|\buses?\b|\breplaces\b/i;

/** How alike two feature names must be to be the same one; allows for a typo or an apostrophe, not for another feature. */
const SAME_FEATURE_AT = 0.85;

/** Features Open5e spells differently from the rules, with the right name. */
const MISSPELLED: Record<string, string> = { "Magic Cunning": "Magical Cunning" };

/**
 * Leaves out the custom features that the matched class, subclass, species
 * and background already give, so a feature isn't on the sheet twice. What a
 * left-out feature did moves to the one that replaces it: the uses tracked on
 * it, and its bonuses, which the app only applies from the character's own rows.
 *
 * @param bundle - The character, with every answer applied.
 * @param catalog - What's on this device.
 * @returns A new bundle.
 */
export function dropCovered(bundle: CharacterBundle, catalog: Catalog): CharacterBundle {
	const { character, state, settings } = bundle;
	/**
	 * The features one entry gives.
	 *
	 * @param kind - Its kind.
	 * @param grantSource - How a feature row says it came from this kind.
	 * @param id - Its id, or null.
	 * @param level - The class level, which decides how many it gives so far.
	 * @returns The features, with their names ready to compare.
	 */
	const given = (kind: RefKind, grantSource: CharacterFeature["grantSource"], id: string | null, level = MAX_LEVEL) =>
		(catalog[kind].find((e) => e.id === id)?.features ?? []).filter((f) => f.level <= level).map((f) => ({ ...f, plain: plainName(MISSPELLED[f.name] ?? f.name), grantSource }));
	const content = [
		...character.classes.flatMap((c) => [...given("class", "class", c.classId, c.level), ...given("subclass", "class", c.subclassId, c.level)]),
		...given("species", "race", character.raceId),
		...given("background", "background", character.backgroundId),
	];
	const subclasses = character.classes.flatMap((c) => catalog.subclass.filter((s) => s.id === c.subclassId).map((s) => comparedName("subclass", s.name)));
	// Everything the file says a feature can come from, as plain names: its class, species, background and subclass.
	const sources = [
		...subclasses,
		...bundle.features.flatMap((f) => [(f.chosenOptions as { customSource?: string } | null)?.customSource, SUBCLASS_FEATURE.exec(f.name)?.[1]].flatMap((s) => (s ? [comparedName("subclass", s)] : []))),
	];
	/**
	 * A feature's name as it's compared: without a bracketed note, unless that is what the player chose.
	 *
	 * @param name - The name: "Drunken Technique (Way of the Drunken Master)", "Fighting Style (Dueling)".
	 * @returns The plain name ("drunkentechnique", "fightingstyledueling"), and whether it holds a choice.
	 */
	const featureName = (name: string) => {
		const [, base, note] = /^(.+?)\s*\((.+)\)$/.exec(name) ?? [];
		// "Fighting Style: Dueling" is a choice too.
		if (!note) return { plain: plainName(name), choice: name.includes(": ") };
		const from = comparedName("subclass", note);
		// "Hunter Conclave" is the Hunter.
		const choice = !NOT_A_CHOICE.test(note) && !sources.some((s) => s && from.includes(s));
		return { plain: plainName(choice ? name : base), choice: choice || base.includes(": ") };
	};
	// The key of a left-out feature, and the key of the one that replaces it (null when it only named the subclass).
	const moved = new Map<string, string | null>();
	const features = bundle.features.flatMap((f): CharacterFeature[] => {
		const { plain, choice } = featureName(f.name);
		// "Draconic Ancestry (Red)" is nearly the same as "Draconic Ancestry", but only the first says which: a choice needs the exact name.
		const same = content.find((c) => (choice ? plain === c.plain : likeness(plain, c.plain) >= SAME_FEATURE_AT));
		if (same) {
			moved.set(`custom:${f.id}`, same.id);
			// A row that points at a feature the content lists isn't shown again, but its bonuses count.
			return f.mechanicalEffectsOverride?.length ? [{ ...f, grantSource: same.grantSource, sourceContentId: same.id, isAutomatic: true, chosenOptions: null }] : [];
		}
		// "Ranger Conclave: Hunter" only names the subclass.
		const [, chosen] = SUBCLASS_FEATURE.exec(f.name) ?? [];
		if (!chosen || !subclasses.includes(comparedName("subclass", chosen))) return [f];
		moved.set(`custom:${f.id}`, null);
		return [];
	});
	/**
	 * Moves what's kept under left-out features' keys.
	 *
	 * @param entries - The values by key.
	 * @param keyOf - Turns a feature's key into the one used here.
	 * @returns The values under their new keys.
	 */
	const move = <T>(entries: Record<string, T>, keyOf: (key: string) => string): Record<string, T> => {
		const to = new Map([...moved].map(([from, key]) => [keyOf(from), key && keyOf(key)]));
		return Object.fromEntries(
			Object.entries(entries).flatMap(([key, value]) => {
				const next = to.has(key) ? to.get(key) : key;
				return next ? [[next, value]] : [];
			}),
		);
	};
	return {
		...bundle,
		features,
		state: { ...state, classResources: move(state.classResources, featureResourceKey) },
		settings: settings.featureOverrides ? { ...settings, featureOverrides: move(settings.featureOverrides, (key) => key) } : settings,
	};
}

/**
 * Keeps a character to the skills in its file. The matched background can give
 * others than the file's did (2014's Criminal has no Sleight of Hand), which
 * the sheet would add by itself.
 *
 * @param bundle - The character, with every answer applied.
 * @param catalog - What's on this device.
 * @returns A new bundle; skills the background would add are set to not proficient.
 */
export function keepSkills(bundle: CharacterBundle, catalog: Catalog): CharacterBundle {
	const { character, state } = bundle;
	const given = catalog.background.find((b) => b.id === character.backgroundId)?.skills ?? [];
	const extra = given.filter((key) => !state.skillEntries.some((s) => s.kind === "skill" && s.id === key));
	return {
		...bundle,
		state: { ...state, skillEntries: [...state.skillEntries, ...extra.map((key): SkillEntry => ({ id: key, kind: "skill", baseKey: key, name: null, ability: SKILLS[key], proficiency: "none", description: null }))] },
	};
}

/**
 * Changes one answer. Another class has other subclasses, so the ones taken in it are suggested again.
 *
 * @param bundles - The characters being imported.
 * @param catalog - What's on this device.
 * @param fixes - The answers so far.
 * @param item - The thing answered.
 * @param id - Its new match, or null for none.
 * @returns The new answers.
 */
export function changeFix(bundles: CharacterBundle[], catalog: Catalog, fixes: Fixes, item: Unmatched, id: string | null): Fixes {
	const next = { ...fixes, [item.key]: id };
	if (item.kind !== "class") return next;
	for (const c of bundles.flatMap((b) => b.character.classes)) if (c.classId === item.id && c.subclassId) delete next[refKey("subclass", c.subclassId, c.classId)];
	return suggestFixes(bundles, catalog, next);
}

/**
 * Hit point records for every level. A file can be missing some, and the sheet
 * adds up the records for the maximum, so a missing level would count as 0:
 * those get the fixed value (the die's maximum at level 1).
 *
 * @param rolls - The file's records.
 * @param classes - The character's classes.
 * @param dice - Hit die sizes by class id.
 * @returns One record per level, numbered 1 up without gaps or repeats.
 */
export function completeHpRolls(rolls: CharacterHpRoll[], classes: Pick<CharacterClass, "classId" | "level">[], dice: ReadonlyMap<string, number | undefined>): CharacterHpRoll[] {
	const total = classes.reduce((n, c) => n + c.level, 0);
	const byLevel = new Map<number, CharacterHpRoll>();
	const left = new Map(classes.map((c) => [c.classId, c.level]));
	for (const r of [...rolls].sort((a, b) => a.characterLevel - b.characterLevel)) {
		const room = left.get(r.classId) ?? 0;
		if (room === 0 || r.characterLevel > total || byLevel.has(r.characterLevel)) continue;
		left.set(r.classId, room - 1);
		byLevel.set(r.characterLevel, r);
	}
	for (let level = 1; level <= total; level++) {
		if (byLevel.has(level)) continue;
		const classId = classes.find((c) => left.get(c.classId)! > 0)!.classId;
		left.set(classId, left.get(classId)! - 1);
		const die = dice.get(classId) ?? 8;
		byLevel.set(level, { id: "", characterId: "", classId, characterLevel: level, method: level === 1 ? "max" : "average", rollValue: level === 1 ? die : fixedHp(die), conModifierSnapshot: 0 });
	}
	return [...byLevel.values()].sort((a, b) => a.characterLevel - b.characterLevel);
}

/**
 * Why the answers can't be used yet.
 *
 * @param bundles - The characters being imported.
 * @param items - The unmatched ids.
 * @param fixes - The answers.
 * @returns A sentence for the player, or null when they're fine.
 */
export function fixProblem(bundles: CharacterBundle[], items: Unmatched[], fixes: Fixes): string | null {
	const open = items.find((i) => i.kind === "class" && !fixes[i.key]);
	if (open) return `Pick a class to use for ${open.name}.`;
	for (const { character } of bundles) {
		const ids = character.classes.map((c) => fixes[`class:${c.classId}`] ?? c.classId);
		if (new Set(ids).size !== ids.length) return `Two of ${character.name}'s classes are matched to the same class. Pick a different one.`;
	}
	return null;
}

/**
 * Takes the counters that became a spell's free casts off their features. A counter whose spell was left out stays.
 *
 * @param bundle - The character, with ids as in the file.
 * @param listed - The spells that stay in the spellbook, by their id in the file.
 * @returns The features, uses left and settings.
 */
function settleFreeCasts({ features, state, settings }: CharacterBundle, listed: ReadonlySet<string>): Pick<CharacterBundle, "features" | "settings"> & Pick<CharacterBundle["state"], "classResources"> {
	const gone = new Set<string>();
	const rows = features.flatMap((f): CharacterFeature[] => {
		const { freeCastOf, onlyCounts, ...chosenOptions } = (f.chosenOptions ?? {}) as FreeCastRow;
		if (!freeCastOf) return [f];
		const onSpell = listed.has(freeCastOf);
		if (onSpell) gone.add(`custom:${f.id}`);
		return onSpell && onlyCounts ? [] : [{ ...f, chosenOptions }];
	});
	if (!gone.size) return { features: rows, classResources: state.classResources, settings };
	const resources = new Set([...gone].map(featureResourceKey));
	const { featureOverrides, ...rest } = settings;
	const left = Object.entries(featureOverrides ?? {}).filter(([key]) => !gone.has(key));
	return {
		features: rows,
		classResources: Object.fromEntries(Object.entries(state.classResources).filter(([key]) => !resources.has(key))),
		settings: left.length ? { ...rest, featureOverrides: Object.fromEntries(left) } : rest,
	};
}

/**
 * Rewrites a character's content ids with the player's answers. Without a
 * match, an item becomes a custom item and a tool a custom skill row; a
 * species, subclass or background is left blank; a spell, condition or
 * creature is left out. Things inside an item that is no longer a container
 * become loose, single pieces matched to a stack are counted in stacks, and
 * missing hit point records are filled in.
 *
 * @param bundle - The character.
 * @param fixes - The answers (every class must have one; see {@link fixProblem}).
 * @param catalog - What's on this device.
 * @returns A new bundle; the one given isn't changed.
 */
export function applyFixes(bundle: CharacterBundle, fixes: Fixes, catalog: Catalog): CharacterBundle {
	/**
	 * What an id becomes.
	 *
	 * @param kind - Its kind.
	 * @param id - The id, or null.
	 * @param inClass - Subclasses only: the class id in the file.
	 * @returns The answer when it has one (null for no match), otherwise the id itself.
	 */
	const fix = (kind: RefKind, id: string | null, inClass?: string): string | null => {
		if (id === null) return null;
		const answer = fixes[refKey(kind, id, inClass)];
		return answer === undefined ? id : answer;
	};
	const { character, state } = bundle;
	const classIds = new Map(character.classes.map((c) => [c.classId, fix("class", c.classId) ?? c.classId]));
	const subclassClass = new Map(catalog.subclass.map((s) => [s.id, s.classId]));
	/**
	 * Matches companions or forms, leaving out the ones without a match.
	 *
	 * @param rows - The rows.
	 * @returns The rows kept.
	 */
	const creatures = <T extends { contentMonsterId: string }>(rows: T[]) =>
		rows.flatMap((r) => {
			const id = fix("creature", r.contentMonsterId);
			return id ? [{ ...r, contentMonsterId: id }] : [];
		});
	/**
	 * Matches conditions, leaving out the ones without a match.
	 *
	 * @param rows - The conditions.
	 * @returns The ones kept.
	 */
	const conditions = (rows: typeof state.conditions) =>
		rows.flatMap((c) => {
			const id = fix("condition", c.conditionContentId);
			return id ? [{ ...c, conditionContentId: id }] : [];
		});
	/**
	 * A spell's saved label, renamed when it was matched to another spell.
	 *
	 * @param from - Its id in the file.
	 * @param to - Its id now.
	 * @param label - The saved label.
	 * @returns The label.
	 */
	const spellName = (from: string, to: string, label: string) => (from === to ? label : (catalog.spell.find((s) => s.id === to)?.name ?? label));
	/**
	 * What makes a spellbook entry unique: the same spell can be listed once per class, species and feat.
	 *
	 * @param contentId - The spell's id.
	 * @param classId - The class it's listed under, if any.
	 * @param entry - The entry, for the rest of where it comes from.
	 * @returns The key.
	 */
	const spellKey = (contentId: string | null, classId: string | undefined, { source, sourceName }: KnownSpellEntry) => `${contentId}|${classId ?? ""}|${source}|${sourceName ?? ""}`;
	const spells = new Set<string>();
	// The spells that stay, by their id in the file.
	const listed = new Set<string>();
	const extraCasts: [string, NonNullable<KnownSpellEntry["freeCasts"]>][] = [];
	// Entries that keep their own spell. They win over one matched to the same spell, whose prepared mark was meant for another.
	const kept = new Set(
		state.knownSpells.filter((s) => fix("spell", s.contentId) === s.contentId).map((s) => spellKey(s.contentId, s.sourceClassId && (classIds.get(s.sourceClassId) ?? s.sourceClassId), s)),
	);
	const knownSpells = state.knownSpells.flatMap((s) => {
		const contentId = fix("spell", s.contentId);
		const sourceClassId = s.sourceClassId === undefined ? undefined : (classIds.get(s.sourceClassId) ?? s.sourceClassId);
		// Two spells matched to the same entry would list it twice in one class.
		const key = spellKey(contentId, sourceClassId, s);
		// The same spell twice, once spelled differently: its free casts go to the entry that stays.
		if (s.freeCasts && spells.has(key) && listed.has(s.contentId)) extraCasts.push([key, s.freeCasts]);
		if (!contentId || spells.has(key) || (contentId !== s.contentId && kept.has(key))) return [];
		spells.add(key);
		listed.add(s.contentId);
		return [{ ...s, contentId, ...(sourceClassId === undefined ? {} : { sourceClassId }) }];
	});
	for (const [key, casts] of extraCasts) {
		const entry = knownSpells.find((s) => spellKey(s.contentId, s.sourceClassId, s) === key)!;
		// A copy was made above, so the character given stays as it was.
		entry.freeCasts = addFreeCasts(entry.freeCasts, casts);
	}
	const itemNames = new Map(catalog.item.map((i) => [i.id, i.name]));
	const converted = state.inventory.map((e): InventoryEntry => {
		if (e.itemContentId === CUSTOM_ITEM) return e;
		const id = fix("item", e.itemContentId);
		if (id) {
			// A compendium item has its own details; the ones it carried were for going without a match.
			const { custom: _details, ...matched } = e;
			// Another app's file counts single arrows; "Arrows (20)" is a stack, so 20 of them are 1.
			const name = idName(e.itemContentId);
			const stack = id !== e.itemContentId && e.itemContentId === nameId(name) && itemStackSize(name) === 1 ? itemStackSize(itemNames.get(id) ?? "") : 1;
			if (stack === 1) return { ...matched, itemContentId: id };
			// Called "Arrow", the stack would look like a single one.
			const { customName: _single, ...stacked } = matched;
			return { ...stacked, itemContentId: id, quantity: Math.ceil(e.quantity / stack) };
		}
		return {
			...e,
			itemContentId: CUSTOM_ITEM,
			customName: e.customName || idName(e.itemContentId),
			custom: e.custom ?? { type: "Gear", weight: 0, costCp: 0, description: null },
		};
	});
	const holds = new Set(catalog.item.filter((i) => i.container).map((i) => i.id));
	const containers = new Set(converted.filter((e) => (e.custom ? !!e.custom.capacity : holds.has(e.itemContentId))).map((e) => e.id));
	const inventory = converted.map((e): InventoryEntry => {
		if (e.containerId === undefined || containers.has(e.containerId)) return e;
		const { containerId: _gone, ...loose } = e;
		return loose;
	});
	const skillEntries = state.skillEntries.map((s): SkillEntry => {
		if (s.kind !== "tool" || !s.baseKey) return s;
		const id = fix("item", s.baseKey);
		// A tool row's own id is its item's id, unless it's a copy.
		if (id) return { ...s, id: s.id === s.baseKey ? id : s.id, baseKey: id };
		return { ...s, kind: "custom", baseKey: null, name: s.name ?? idName(s.baseKey) };
	});
	const held = state.combat.concentration;
	const heldId = held ? fix("spell", held.spellId) : null;
	const classes = character.classes.map((c) => {
		const classId = classIds.get(c.classId)!;
		const subclassId = fix("subclass", c.subclassId, c.classId);
		// A class matched to another one can't keep the old class's subclass.
		return { ...c, classId, subclassId: subclassId && subclassClass.get(subclassId) === classId ? subclassId : null };
	});
	const { features: rows, classResources, settings: settled } = settleFreeCasts(bundle, listed);
	/**
	 * Whether a class still has the subclass it had in the file, also as another source's copy with the same name.
	 *
	 * @param fileClassId - The class's id in the file.
	 * @returns True when it does.
	 */
	const sameSubclass = (fileClassId: string) => {
		const was = character.classes.find((c) => c.classId === fileClassId)?.subclassId;
		const now = classes.find((_, i) => character.classes[i].classId === fileClassId)?.subclassId;
		return !!was && !!now && (was === now || catalog.subclass.find((s) => s.id === now)?.name.toLowerCase() === idName(was).toLowerCase());
	};
	/**
	 * A feature's switched off effects, with the keys of picks for a class's level under the class it was matched to:
	 * "…@<classId>:…" is how such an effect is told apart (engine/featureText).
	 *
	 * @param o - The player's changes to the feature.
	 * @returns The changes; the same object when nothing is switched off by itself.
	 */
	const withClassKeys = (o: FeatureOverride): FeatureOverride =>
		o.effectsOff
			? {
					...o,
					effectsOff: o.effectsOff.map((key) => {
						const at = key.indexOf("@") + 1;
						const from = at ? [...classIds.keys()].find((id) => key.startsWith(`${id}:`, at)) : undefined;
						return from === undefined ? key : key.slice(0, at) + classIds.get(from)! + key.slice(at + from.length);
					}),
				}
			: o;
	// The spell list picked for a class follows it to its match, and so does a list
	// that is a matched class's, even when only another character in the file has that class.
	const withLists = settled.spellLists
		? { ...settled, spellLists: Object.fromEntries(Object.entries(settled.spellLists).map(([id, listId]) => [classIds.get(id) ?? id, fix("class", listId) ?? listId])) }
		: settled;
	// Choices left for later follow their class too; the class is part of a choice's key.
	// One a subclass's feature gave (its key names the feature) goes when that subclass didn't come along.
	const left = readOpenChoices(settled.openChoices).flatMap((c) => {
		if (c.slot.featureId && c.slot.key.endsWith(`:${c.slot.featureId}`) && !sameSubclass(c.slot.classId)) return [];
		const classId = classIds.get(c.slot.classId) ?? c.slot.classId;
		return [{ ...c, slot: { ...c.slot, classId, key: classId + c.slot.key.slice(c.slot.classId.length) } }];
	});
	const { openChoices: _old, ...others } = withLists;
	const withChoices = left.length ? { ...others, openChoices: left } : others;
	/**
	 * The features each class matched to another one gives now, by the class's id in the file. A class
	 * that stayed what it was, with its subclass, isn't in here, and neither is one whose features weren't read.
	 */
	const givenNow = new Map(
		character.classes.flatMap((was, i): [string, Set<string>][] => {
			const now = classes[i];
			if (now.classId === was.classId && now.subclassId === was.subclassId) return [];
			const own = catalog.class.find((x) => x.id === now.classId)?.features;
			const sub = now.subclassId ? catalog.subclass.find((x) => x.id === now.subclassId)?.features : [];
			return own && sub ? [[was.classId, new Set([...own, ...sub].filter((f) => f.level <= now.level).map((f) => f.id))]] : [];
		}),
	);
	/**
	 * What the player changed about a feature, moved to the picks made for it when the matched class doesn't
	 * give that feature: each pick has a row of its own in Notes then (engine/featureText).
	 */
	const moved = rows.flatMap((row): [string, string][] => {
		const featureId = row.grantedById ?? row.sourceContentId;
		const slotKey = (row.chosenOptions as { slotKey?: unknown } | null)?.slotKey;
		if (row.grantSource !== "class" || !row.id || !featureId || typeof slotKey !== "string" || !withChoices.featureOverrides?.[featureId]) return [];
		// The class is the first part of a choice's key.
		const given = [...givenNow].find(([classId]) => slotKey.startsWith(`${classId}:`))?.[1];
		return given && !given.has(featureId) ? [[featureId, `saved:${row.id}`]] : [];
	});
	const movedIds = new Set(moved.map(([from]) => from));
	const overrides = Object.fromEntries(Object.entries(withChoices.featureOverrides ?? {}).map(([key, o]) => [key, withClassKeys(o)]));
	const settings = withChoices.featureOverrides
		? { ...withChoices, featureOverrides: { ...Object.fromEntries(Object.entries(overrides).filter(([key]) => !movedIds.has(key))), ...Object.fromEntries(moved.map(([from, to]) => [to, overrides[from]])) } }
		: withChoices;
	// Tracked uses are a pool named after the feature's key, so they move along.
	const pools = Object.fromEntries(Object.entries(classResources).filter(([key]) => ![...movedIds].some((id) => featureResourceKey(id) === key)));
	for (const [from, to] of moved) if (classResources[featureResourceKey(from)]) pools[featureResourceKey(to)] = classResources[featureResourceKey(from)];
	const features = rows.map((row) => {
		// So does what was picked for a class's level, or it couldn't be taken back.
		const slotKey = (row.chosenOptions as { slotKey?: unknown } | null)?.slotKey;
		const from = typeof slotKey === "string" ? [...classIds.keys()].find((id) => slotKey.startsWith(`${id}:`)) : undefined;
		const f = from === undefined ? row : { ...row, chosenOptions: { ...(row.chosenOptions as object), slotKey: classIds.get(from)! + (slotKey as string).slice(from.length) } };
		const weaponIds = (f.chosenOptions as { weaponIds?: unknown } | null)?.weaponIds;
		// Weapon Mastery picks follow a weapon matched to another one; without a match they stay as they were.
		return Array.isArray(weaponIds) ? { ...f, chosenOptions: { ...(f.chosenOptions as object), weaponIds: weaponIds.map((w) => (typeof w === "string" ? (fix("item", w) ?? w) : w)) } } : f;
	});
	const dice = new Map(catalog.class.map((c) => [c.id, c.hitDie]));
	// Spent hit dice listed by class become the matched class's die; ones listed by die stay.
	const hitDiceUsed: Record<string, number> = {};
	for (const [key, used] of Object.entries(state.hitDiceUsed)) {
		const classId = classIds.get(key);
		const die = classId === undefined ? key : `d${dice.get(classId) ?? 8}`;
		hitDiceUsed[die] = (hitDiceUsed[die] ?? 0) + used;
	}
	const itemIds = new Set(state.inventory.map((e) => e.itemContentId));
	// Numbers set by hand are kept by class (spells) or by tool, so they follow those to their match.
	const numberOverrides = Object.fromEntries(
		Object.entries(state.numberOverrides).map(([key, value]) => {
			const at = key.indexOf(":");
			const [kind, id] = [key.slice(0, at), key.slice(at + 1)];
			if (["spellDc", "spellAttack", "prepared"].includes(kind)) return [`${kind}:${classIds.get(id) ?? id}`, value];
			if (kind === "skill" && itemIds.has(id)) return [`${kind}:${fix("item", id) ?? id}`, value];
			return [key, value];
		}),
	);
	// A spell on the character without a match is left out: nothing could show what it does.
	const activeSpells = (state.activeSpells ?? []).flatMap((s) => {
		const id = fix("spell", s.spellId);
		return id ? [{ ...s, spellId: id, name: spellName(s.spellId, id, s.name) }] : [];
	});
	const transforms = creatures(bundle.transforms);
	const transformed = transforms.some((x) => x.id !== "" && x.id === state.activeTransformId);
	return {
		...bundle,
		character: {
			...character,
			raceId: fix("species", character.raceId),
			subraceId: fix("species", character.subraceId),
			backgroundId: fix("background", character.backgroundId),
			classes,
		},
		hpRolls: completeHpRolls(
			bundle.hpRolls.map((h) => ({ ...h, classId: classIds.get(h.classId) ?? h.classId })),
			classes,
			dice,
		),
		companions: creatures(bundle.companions).map((c) => ({ ...c, conditions: conditions(c.conditions) })),
		transforms,
		features,
		settings,
		state: {
			...state,
			classResources: pools,
			hitDiceUsed,
			numberOverrides,
			activeSpells,
			knownSpells,
			inventory,
			skillEntries,
			conditions: conditions(state.conditions),
			activeTransformId: transformed ? state.activeTransformId : null,
			transformTempHp: transformed ? state.transformTempHp : null,
			quickAccessPins: state.quickAccessPins.flatMap((p) => {
				if (p.pinType !== "spell") return [p];
				const id = fix("spell", p.referenceId);
				return id ? [{ ...p, referenceId: id, label: spellName(p.referenceId, id, p.label) }] : [];
			}),
			combat: { ...state.combat, concentration: held && heldId ? { spellId: heldId, name: spellName(held.spellId, heldId, held.name) } : null },
		},
	};
}

/** One row of the "What was read" list. */
export interface CheckRow {
	key: string;
	label: string;
	/** "all", "14 / 14" or a count. */
	value: string;
}

/**
 * What was read from the file, for step 2's checklist.
 *
 * @param bundles - The characters being imported.
 * @param items - Their unmatched ids.
 * @param featureCount - How many features will be added; the ones the matched content gives aren't.
 * @returns One row per part of the sheet, totals over every character.
 */
export function checkRows(bundles: CharacterBundle[], items: Unmatched[], featureCount: number): CheckRow[] {
	const missing = new Set(items.map((i) => i.key));
	/**
	 * "matched / total" for one kind of content.
	 *
	 * @param kind - The kind.
	 * @param ids - The ids used.
	 * @returns The text.
	 */
	const ratio = (kind: RefKind, ids: string[]) => `${ids.filter((id) => !missing.has(`${kind}:${id}`)).length} / ${ids.length}`;
	return [
		{ key: "core", label: "Abilities, HP, level", value: "all" },
		{ key: "skills", label: "Skills changed or added", value: String(bundles.reduce((n, b) => n + b.state.skillEntries.length, 0)) },
		{ key: "spells", label: "Spells", value: ratio("spell", bundles.flatMap((b) => b.state.knownSpells.map((s) => s.contentId))) },
		{ key: "items", label: "Items", value: ratio("item", bundles.flatMap((b) => b.state.inventory.map((e) => e.itemContentId))) },
		{ key: "features", label: "Features and choices", value: String(featureCount) },
		{ key: "notes", label: "Journal notes", value: String(bundles.reduce((n, b) => n + b.notes.length, 0)) },
	];
}
