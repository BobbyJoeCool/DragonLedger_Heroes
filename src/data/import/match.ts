/**
 * Matches an imported character's content ids to this device's compendium:
 * finds the ones that don't exist here, suggests the closest entry by name,
 * and applies the player's answers. Pure functions, no database.
 */

import { fallbackName } from "../../engine/home";
import type { CharacterBundle } from "../characterExport";
import type { InventoryEntry, SkillEntry } from "../../types/character";
import type { Catalog, CatalogEntry, RefKind } from "./types";

/** One id that isn't in the compendium. */
export interface Unmatched {
	/** `${kind}:${id}`, the key of its answer in {@link Fixes}. */
	key: string;
	kind: RefKind;
	/** The id in the file. */
	id: string;
	/** A readable name for it. */
	name: string;
	/** Subclasses only: the class id (as in the file) it was taken in. */
	classId?: string;
}

/** The player's answers by {@link Unmatched} key: a compendium id, or null to go without a match. */
export type Fixes = Record<string, string | null>;

/** Marks an inventory entry that carries its own details instead of a compendium item. */
const CUSTOM_ITEM = "custom";

/** How alike two names must be (0 to 1) before one is suggested for the other. */
const SUGGEST_AT = 0.5;

/**
 * Every content id a character points to.
 *
 * @param bundle - The character.
 * @returns One entry per use (the same id can appear more than once).
 */
function references({ character, state, companions, transforms }: CharacterBundle): { kind: RefKind; id: string; name?: string; classId?: string }[] {
	const conditions = [...state.conditions, ...companions.flatMap((c) => c.conditions)];
	return [
		...character.classes.map((c) => ({ kind: "class" as const, id: c.classId })),
		...character.classes.flatMap((c) => (c.subclassId ? [{ kind: "subclass" as const, id: c.subclassId, classId: c.classId }] : [])),
		...[character.raceId, character.subraceId].flatMap((id) => (id ? [{ kind: "species" as const, id }] : [])),
		...(character.backgroundId ? [{ kind: "background" as const, id: character.backgroundId }] : []),
		...state.knownSpells.map((s) => ({ kind: "spell" as const, id: s.contentId })),
		...state.inventory.filter((e) => e.itemContentId !== CUSTOM_ITEM).map((e) => ({ kind: "item" as const, id: e.itemContentId, name: e.customName })),
		...state.skillEntries.flatMap((s) => (s.kind === "tool" && s.baseKey ? [{ kind: "item" as const, id: s.baseKey }] : [])),
		...conditions.map((c) => ({ kind: "condition" as const, id: c.conditionContentId })),
		...[...companions, ...transforms].map((c) => ({ kind: "creature" as const, id: c.contentMonsterId })),
	];
}

/**
 * The content ids that aren't on this device, each listed once.
 *
 * @param bundles - The characters being imported.
 * @param catalog - What's on this device.
 * @returns The missing ones: classes first, then in the order the character sheet lists them.
 */
export function findUnmatched(bundles: CharacterBundle[], catalog: Catalog): Unmatched[] {
	const known = Object.fromEntries(Object.entries(catalog).map(([kind, rows]) => [kind, new Set(rows.map((r) => r.id))])) as Record<RefKind, Set<string>>;
	const out = new Map<string, Unmatched>();
	for (const { kind, id, name, classId } of bundles.flatMap(references)) {
		const key = `${kind}:${id}`;
		if (known[kind].has(id) || out.has(key)) continue;
		out.set(key, { key, kind, id, name: name || fallbackName(id) || id, classId });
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
 * @param fixes - The answers so far (a subclass only offers its matched class's subclasses).
 * @returns The entries.
 */
export function candidates(item: Unmatched, catalog: Catalog, fixes: Fixes): CatalogEntry[] {
	const classId = item.classId ? (fixes[`class:${item.classId}`] ?? item.classId) : null;
	const name = plainName(item.name);
	return catalog[item.kind]
		.filter((e) => item.kind !== "subclass" || e.classId === classId)
		.map((entry) => ({ entry, score: likeness(name, plainName(entry.name)) }))
		.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
		.map((x) => x.entry);
}

/**
 * A first answer for every unmatched id: the closest name when it's close enough, otherwise no match.
 *
 * @param items - The unmatched ids, classes first (a subclass's guess depends on its class's).
 * @param catalog - What's on this device.
 * @returns The answers.
 */
export function suggestFixes(items: Unmatched[], catalog: Catalog): Fixes {
	const fixes: Fixes = {};
	for (const item of items) {
		const best = candidates(item, catalog, fixes)[0];
		fixes[item.key] = best && likeness(plainName(item.name), plainName(best.name)) >= SUGGEST_AT ? best.id : null;
	}
	return fixes;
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
 * Rewrites a character's content ids with the player's answers. Without a
 * match, an item becomes a custom item and a tool a custom skill row; a
 * species, subclass or background is left blank; a spell, condition or
 * creature is left out.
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
	 * @returns The answer when it has one (null for no match), otherwise the id itself.
	 */
	const fix = (kind: RefKind, id: string | null): string | null => {
		if (id === null) return null;
		const answer = fixes[`${kind}:${id}`];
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
	const spells = new Set<string>();
	const knownSpells = state.knownSpells.flatMap((s) => {
		const contentId = fix("spell", s.contentId);
		const sourceClassId = s.sourceClassId === undefined ? undefined : (classIds.get(s.sourceClassId) ?? s.sourceClassId);
		// Two spells matched to the same entry would list it twice in one class.
		const key = `${contentId}|${sourceClassId ?? ""}|${s.source}`;
		if (!contentId || spells.has(key)) return [];
		spells.add(key);
		return [{ ...s, contentId, ...(sourceClassId === undefined ? {} : { sourceClassId }) }];
	});
	const inventory = state.inventory.map((e): InventoryEntry => {
		if (e.itemContentId === CUSTOM_ITEM) return e;
		const id = fix("item", e.itemContentId);
		if (id) return { ...e, itemContentId: id };
		return {
			...e,
			itemContentId: CUSTOM_ITEM,
			customName: e.customName || fallbackName(e.itemContentId),
			custom: e.custom ?? { type: "Gear", weight: 0, costCp: 0, description: null },
		};
	});
	const skillEntries = state.skillEntries.map((s): SkillEntry => {
		if (s.kind !== "tool" || !s.baseKey) return s;
		const id = fix("item", s.baseKey);
		// A tool row's own id is its item's id, unless it's a copy.
		if (id) return { ...s, id: s.id === s.baseKey ? id : s.id, baseKey: id };
		return { ...s, kind: "custom", baseKey: null, name: s.name ?? fallbackName(s.baseKey) };
	});
	const held = state.combat.concentration;
	const heldId = held ? fix("spell", held.spellId) : null;
	const transforms = creatures(bundle.transforms);
	const transformed = transforms.some((x) => x.id !== "" && x.id === state.activeTransformId);
	return {
		...bundle,
		character: {
			...character,
			raceId: fix("species", character.raceId),
			subraceId: fix("species", character.subraceId),
			backgroundId: fix("background", character.backgroundId),
			classes: character.classes.map((c) => {
				const classId = classIds.get(c.classId)!;
				const subclassId = fix("subclass", c.subclassId);
				// A class matched to another one can't keep the old class's subclass.
				return { ...c, classId, subclassId: subclassId && subclassClass.get(subclassId) === classId ? subclassId : null };
			}),
		},
		hpRolls: bundle.hpRolls.map((h) => ({ ...h, classId: classIds.get(h.classId) ?? h.classId })),
		companions: creatures(bundle.companions).map((c) => ({ ...c, conditions: conditions(c.conditions) })),
		transforms,
		state: {
			...state,
			knownSpells,
			inventory,
			skillEntries,
			conditions: conditions(state.conditions),
			activeTransformId: transformed ? state.activeTransformId : null,
			transformTempHp: transformed ? state.transformTempHp : null,
			quickAccessPins: state.quickAccessPins.flatMap((p) => {
				if (p.pinType !== "spell") return [p];
				const id = fix("spell", p.referenceId);
				return id ? [{ ...p, referenceId: id }] : [];
			}),
			combat: { ...state.combat, concentration: held && heldId ? { ...held, spellId: heldId } : null },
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
 * @returns One row per part of the sheet, totals over every character.
 */
export function checkRows(bundles: CharacterBundle[], items: Unmatched[]): CheckRow[] {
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
		{ key: "features", label: "Features and choices", value: String(bundles.reduce((n, b) => n + b.features.length, 0)) },
		{ key: "notes", label: "Journal notes", value: String(bundles.reduce((n, b) => n + b.notes.length, 0)) },
	];
}
