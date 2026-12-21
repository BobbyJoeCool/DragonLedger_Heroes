/**
 * Loads everything the Compendium lists: each category's content rows (raw,
 * by id) and their list entries, keeping only the sources switched on in
 * Settings. Rules come from the bundled glossary.
 */

import { useEffect, useMemo, useState } from "react";
import { getAll, getContentSources, getFeats } from "../../db/contentDb";
import { useContentStore } from "../../store/contentStore";
import { useSettingsStore } from "../../store/settingsStore";
import { COMPENDIUM_CATEGORIES, DEFAULT_SOURCE_TOGGLES, filterBySources, isMagicItem, sourceKeysWithContent, toEntries, type CompendiumEntry } from "../../engine/compendium";
import { RULES_GLOSSARY } from "../../data/rulesGlossary";
import type { CompendiumCategory, ContentSourceKey } from "../../types/character";
import type { ContentItem } from "../../types/content";

/** A content row as read from the database (booleans as 0/1, JSON as text). */
export type RawRow = { id: string; sourceId: string; name: string } & Record<string, unknown>;

/** The Compendium's content. */
export interface CompendiumData {
	/** False until the first load finishes. */
	loaded: boolean;
	/** Every row by category and id, whatever its source. */
	rows: Record<CompendiumCategory, Map<string, RawRow>>;
	/** List entries by category, only from sources switched on. */
	entries: Record<CompendiumCategory, CompendiumEntry[]>;
	/** Class names by id (for a spell's class chips). */
	classNames: Record<string, string>;
}

/**
 * An empty record with a value for each category.
 *
 * @param make - Builds one category's value.
 * @returns The record.
 */
function byCategory<T>(make: () => T): Record<CompendiumCategory, T> {
	return Object.fromEntries(COMPENDIUM_CATEGORIES.map((c) => [c.key, make()])) as Record<CompendiumCategory, T>;
}

/**
 * Reads a table, or nothing when the read fails (a table not imported yet).
 *
 * @param read - The read.
 * @returns The rows, or an empty list.
 */
async function safely(read: Promise<unknown[]>): Promise<RawRow[]> {
	try {
		return (await read) as RawRow[];
	} catch {
		return [];
	}
}

/**
 * Reads every category's rows.
 *
 * Side effect: reads the content tables.
 *
 * @returns Rows by category.
 */
export async function loadCompendiumRows(): Promise<Record<CompendiumCategory, RawRow[]>> {
	const [spells, classes, species, backgrounds, feats, items, monsters, conditions] = await Promise.all([
		safely(getAll("contentSpells")),
		safely(getAll("contentClasses")),
		safely(getAll("contentRaces")),
		safely(getAll("contentBackgrounds")),
		safely(getFeats()),
		safely(getAll("contentItems")),
		safely(getAll("contentMonsters")),
		safely(getAll("contentConditions")),
	]);
	const magic = items.filter((i) => isMagicItem(i as unknown as ContentItem));
	const equipment = items.filter((i) => !isMagicItem(i as unknown as ContentItem));
	return {
		spells,
		classes,
		species,
		backgrounds,
		feats,
		equipment,
		magicItems: magic,
		monsters,
		conditions,
		rules: RULES_GLOSSARY as unknown as RawRow[],
	};
}

/**
 * Loads the Compendium's content, again after each content import, and
 * filters it by the Settings source switches.
 *
 * Side effect: reads the content tables.
 *
 * @returns The content; `loaded` is false until the first load finishes.
 */
export function useCompendium(): CompendiumData {
	const revision = useContentStore((s) => s.revision);
	const toggles = useSettingsStore((s) => s.settings?.contentSources ?? DEFAULT_SOURCE_TOGGLES);
	const [all, setAll] = useState<Record<CompendiumCategory, RawRow[]> | null>(null);

	useEffect(() => {
		let cancelled = false;
		void loadCompendiumRows().then((rows) => {
			if (!cancelled) setAll(rows);
		});
		return () => {
			cancelled = true;
		};
	}, [revision]);

	return useMemo(() => {
		const rows = byCategory(() => new Map<string, RawRow>());
		const entries = byCategory<CompendiumEntry[]>(() => []);
		const classNames: Record<string, string> = {};
		if (!all) return { loaded: false, rows, entries, classNames };
		for (const c of COMPENDIUM_CATEGORIES) {
			for (const r of all[c.key]) rows[c.key].set(r.id, r);
			entries[c.key] = toEntries(c.key, filterBySources(all[c.key], toggles));
		}
		for (const r of all.classes) classNames[r.id] = r.name;
		return { loaded: true, rows, entries, classNames };
	}, [all, toggles]);
}

/** Sources with content bundled in the app (the rules glossary), so their switch works before any download. */
const BUNDLED_SOURCE_IDS: readonly string[] = [...new Set(RULES_GLOSSARY.map((r) => r.sourceId))];

/**
 * Which source switches have content behind them: the SRD 5.2 always (its
 * rules glossary is bundled with the app), Open5e and Homebrew once they have
 * imported entries. Read again after each content import.
 *
 * Side effect: reads contentSources.
 *
 * @returns The switch keys with content, or null until read.
 */
export function useSourcesWithContent(): Set<ContentSourceKey> | null {
	const revision = useContentStore((s) => s.revision);
	const [keys, setKeys] = useState<Set<ContentSourceKey> | null>(null);
	useEffect(() => {
		let cancelled = false;
		getContentSources()
			.then((rows) => !cancelled && setKeys(sourceKeysWithContent([...rows.map((r) => r.id), ...BUNDLED_SOURCE_IDS])))
			.catch(() => !cancelled && setKeys(sourceKeysWithContent(BUNDLED_SOURCE_IDS)));
		return () => {
			cancelled = true;
		};
	}, [revision]);
	return keys;
}
