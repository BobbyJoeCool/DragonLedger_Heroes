/**
 * SQLite service layer for all content tables.
 * Handles official SRD records and user-imported homebrew identically.
 * What the player writes in the app is saved by customEntryDb.
 * Called by importManager on first launch (SRD seeding) and whenever
 * a user imports homebrew content.
 *
 * All writes use INSERT OR REPLACE (upsert) so re-seeding is always safe.
 */

import { getDb } from "./schema";
import { DEFAULT_SOURCE_TOGGLES } from "../engine/compendium";
import type { AppSettings, CompendiumCategory, CompendiumRef, ContentSourceKey, ContentSourceToggles, CritRule } from "../types/character";
import { inTransaction, queuedWriter } from "./transaction";

// ─── Types ────────────────────────────────────────────────────────────────────

export type ContentTableName =
	| "contentSpells"
	| "contentClasses"
	| "contentSubclasses"
	| "contentRaces"
	| "contentBackgrounds"
	| "contentMonsters"
	| "contentConditions"
	| "contentSkills"
	| "contentItems"
	| "contentFeatures"
	| "contentActions";

// ─── Source management ────────────────────────────────────────────────────────

/**
 * Adds or replaces a content source, stamped as imported now.
 *
 * Side effect: writes a contentSources row.
 *
 * @param id - The source id.
 * @param name - Its name.
 * @param isDeletable - 1 when the user may delete it.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function upsertSource(
	id: string,
	name: string,
	isDeletable: 0 | 1,
): Promise<void> {
	await queuedWriter.runAsync(
		`INSERT OR REPLACE INTO contentSources (id, name, importedAt, isDeletable)
     VALUES (?, ?, ?, ?)`,
		[id, name, Date.now(), isDeletable],
	);
}

// ─── Bulk write ───────────────────────────────────────────────────────────────

/**
 * Bulk INSERT OR REPLACE. Wraps all rows in a single transaction.
 * Row objects must contain only string | number | null values —
 * all JSON columns must be pre-stringified by the caller.
 *
 * Side effect: writes content rows.
 *
 * @param table - The table.
 * @param records - The rows.
 * @returns Resolves when committed (at once with no rows).
 * @throws When an insert fails (nothing is saved).
 */
export async function upsertMany(
	table: ContentTableName,
	records: Record<string, string | number | null>[],
): Promise<void> {
	if (records.length === 0) return;
	await inTransaction(async (tx) => {
		for (const record of records) {
			const cols = Object.keys(record);
			const placeholders = cols.map(() => "?").join(", ");
			const values = Object.values(record);
			await tx.runAsync(
				`INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`,
				values,
			);
		}
	});
}

// ─── Reads ────────────────────────────────────────────────────────────────────

/** Keeps the custom entries the player deleted out of a list. They stay in the database while a character has them. */
const NOT_DELETED = "id NOT IN (SELECT id FROM customEntries WHERE deletedAt IS NOT NULL)";

/**
 * Reads a whole content table, for lists and pickers.
 *
 * Side effect: reads the content table.
 *
 * @param table - The content table (trusted, from code).
 * @param options.withDeleted - Also gives the custom entries the player deleted, and puts `deletedAt` on every row
 *   (null when it isn't deleted). For what a character already has; lists to pick from leave them out.
 * @returns The rows.
 * @throws When the read fails.
 */
export async function getAll<T>(table: ContentTableName, { withDeleted = false }: { withDeleted?: boolean } = {}): Promise<T[]> {
	if (withDeleted) return getDb().getAllAsync<T>(`SELECT content.*, customEntries.deletedAt FROM ${table} AS content LEFT JOIN customEntries ON customEntries.id = content.id`);
	return getDb().getAllAsync<T>(`SELECT * FROM ${table} WHERE ${NOT_DELETED}`);
}

/**
 * Reads only the ids and names in a content table (whole rows are large), without custom entries the player deleted.
 *
 * Side effect: reads the content table.
 *
 * @param table - The content table (trusted, from code).
 * @returns The entries; subclasses also give their class, classes their hit die, and items their type and text (which say what's a tool or a container).
 * @throws When the read fails.
 */
export async function getContentNames(table: ContentTableName): Promise<{ id: string; name: string; classId?: string; hitDie?: number; type?: string; description?: string | null }[]> {
	const extra: Partial<Record<ContentTableName, string>> = { contentSubclasses: ", classId", contentClasses: ", hitDie", contentItems: ", type, description" };
	return getDb().getAllAsync(`SELECT id, name${extra[table] ?? ""} FROM ${table} WHERE ${NOT_DELETED}`);
}

/**
 * Reads one content row, also one the player deleted that a character still has.
 *
 * Side effect: reads the content table.
 *
 * @param table - The content table (trusted, from code).
 * @param id - The row's id.
 * @returns The row, or null when there's none.
 * @throws When the read fails.
 */
export async function getById<T>(
	table: ContentTableName,
	id: string,
): Promise<T | null> {
	return getDb().getFirstAsync<T>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

/**
 * Tells whether contentFeatures has rows of any of the given feature types from
 * a source. Feats share contentFeatures with class, race and background
 * features, so the table alone cannot say whether feats were imported.
 *
 * @param sourceId - Content source id.
 * @param featureTypes - Feature types to look for (must not be empty).
 * @returns True when at least one matching row exists.
 */
export async function isFeatureTypeCached(sourceId: string, featureTypes: readonly string[]): Promise<boolean> {
	const db = getDb();
	const placeholders = featureTypes.map(() => "?").join(", ");
	const row = await db.getFirstAsync<{ count: number }>(
		`SELECT COUNT(*) as count FROM contentFeatures WHERE sourceId = ? AND featureType IN (${placeholders})`,
		[sourceId, ...featureTypes],
	);
	return (row?.count ?? 0) > 0;
}

/**
 * Tells whether a source's magic items have been imported. Magic and mundane
 * items share contentItems; only magic items set requiresAttunement (0 or 1).
 *
 * @param sourceId - Content source id.
 * @returns True when at least one magic item row exists.
 */
export async function isMagicItemCached(sourceId: string): Promise<boolean> {
	const row = await getDb().getFirstAsync<{ count: number }>(
		`SELECT COUNT(*) as count FROM contentItems WHERE sourceId = ? AND requiresAttunement IS NOT NULL`,
		[sourceId],
	);
	return (row?.count ?? 0) > 0;
}

/**
 * Deletes a source's contentFeatures rows of the given feature types, leaving
 * other types' features in place.
 *
 * Side effect: deletes rows from contentFeatures.
 *
 * @param sourceId - Content source id.
 * @param featureTypes - Feature types to delete (must not be empty).
 * @returns Resolves when done.
 */
export async function deleteFeaturesByType(sourceId: string, featureTypes: readonly string[]): Promise<void> {
	const placeholders = featureTypes.map(() => "?").join(", ");
	await queuedWriter.runAsync(
		`DELETE FROM contentFeatures WHERE sourceId = ? AND featureType IN (${placeholders})`,
		[sourceId, ...featureTypes],
	);
}

/**
 * Whether a content table has any rows, of one source or at all.
 *
 * Side effect: reads the content table.
 *
 * @param table - The content table (trusted, from code).
 * @param sourceId - Only count this source's rows; omitted, every row counts.
 * @returns True when there's at least one.
 * @throws When the read fails.
 */
export async function isCached(
	table: ContentTableName,
	sourceId?: string,
): Promise<boolean> {
	const db = getDb();
	const row = sourceId
		? await db.getFirstAsync<{ count: number }>(
				`SELECT COUNT(*) as count FROM ${table} WHERE sourceId = ?`,
				[sourceId],
			)
		: await db.getFirstAsync<{ count: number }>(
				`SELECT COUNT(*) as count FROM ${table}`,
			);
	return (row?.count ?? 0) > 0;
}

// ─── Delete ───────────────────────────────────────────────────────────────────

/**
 * Deletes every row a source put in one content table.
 *
 * Side effect: deletes content rows.
 *
 * @param table - The table.
 * @param sourceId - The source.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function deleteBySource(
	table: ContentTableName,
	sourceId: string,
): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM ${table} WHERE sourceId = ?`, [sourceId]);
}

// ─── App Settings (singleton) ───────────────────────────────────────────────

/**
 * Reads the app's settings row, filling defaults for columns a missing or
 * unknown value would leave unset.
 *
 * Side effect: reads the database.
 *
 * @returns The settings.
 * @throws When the settings row is missing (the database wasn't initialized).
 */
export async function getAppSettings(): Promise<AppSettings> {
	const db = getDb();
	const row = await db.getFirstAsync<Record<string, unknown>>(
		`SELECT * FROM appSettings LIMIT 1`,
	);
	if (!row) throw new Error("appSettings row missing — call initializeDatabase first");
	return {
		id: row.id as string,
		hasPremiumUnlock: (row.hasPremiumUnlock as number) === 1,
		syncEnabled: (row.syncEnabled as number) === 1,
		syncAccountIdentifier: (row.syncAccountIdentifier as string | null) ?? null,
		characterCapOverride: (row.characterCapOverride as number | null) ?? null,
		theme: (row.theme as "parchment" | "grimoire") ?? "parchment",
		diceRollAnimationsEnabled: (row.diceRollAnimationsEnabled as number) !== 0,
		hapticsOnLongPress: (row.hapticsOnLongPress as number | undefined) !== 0,
		rememberPaneLayout: (row.rememberPaneLayout as number | undefined) !== 0,
		critRule: parseCritRule(row.critRule),
		fastRollAutoAdvantage: (row.fastRollAutoAdvantage as number | undefined) !== 0,
		skillOrder: row.skillOrder === "byAbility" ? "byAbility" : "alphabetical",
		coinHandling: row.coinHandling === "keep" ? "keep" : "lowest",
		usePlatinum: (row.usePlatinum as number | undefined) !== 0,
		useElectrum: (row.useElectrum as number | undefined) === 1,
		trackCoinWeight: (row.trackCoinWeight as number | undefined) === 1,
		overCapacityRule: (row.overCapacityRule as number | undefined) !== 0,
		matchDevice: (row.matchDevice as number | undefined) === 1,
		largerText: (row.largerText as number | undefined) === 1,
		rulesVersion: row.rulesVersion === "2014" ? "2014" : "2024",
		contentSources: parseContentSources(row.contentSources),
		compendiumBookmarks: parseCompendiumRefs(row.compendiumBookmarks),
		compendiumRecent: parseCompendiumRefs(row.compendiumRecent),
		proTrialStart: (row.proTrialStart as number | null) ?? null,
	};
}

/**
 * Reads a stored crit rule, falling back to the 2024 default for a missing or unknown value.
 *
 * @param raw - The critRule column's value.
 * @returns A valid crit rule.
 */
function parseCritRule(raw: unknown): CritRule {
	return raw === "maxPlusRoll" || raw === "double" || raw === "rollTwice" ? raw : "rollTwice";
}

/** Content source switches before Bob changes any: Legacy 2014 off, the rest on. */
export const DEFAULT_CONTENT_SOURCES: ContentSourceToggles = DEFAULT_SOURCE_TOGGLES;

/**
 * Reads the stored content source switches; any source not stored uses its default.
 *
 * @param raw - The contentSources column's JSON text.
 * @returns A switch for every source (Legacy 2014 off, the rest on, by default).
 */
export function parseContentSources(raw: unknown): ContentSourceToggles {
	const out: ContentSourceToggles = { ...DEFAULT_CONTENT_SOURCES };
	let parsed: unknown = null;
	try {
		parsed = typeof raw === "string" && raw !== "" ? JSON.parse(raw) : null;
	} catch {
		return out;
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
	for (const key of Object.keys(out) as ContentSourceKey[]) {
		const v = (parsed as Record<string, unknown>)[key];
		if (typeof v === "boolean") out[key] = v;
	}
	return out;
}

/** Every Compendium category, for checking stored references. */
const COMPENDIUM_CATEGORY_KEYS: readonly CompendiumCategory[] = [
	"spells",
	"classes",
	"species",
	"backgrounds",
	"feats",
	"equipment",
	"magicItems",
	"monsters",
	"conditions",
	"rules",
];

/**
 * Reads a stored list of Compendium references (bookmarks or recently viewed),
 * dropping anything that isn't a known category with a string id.
 *
 * @param raw - The column's JSON text.
 * @returns The references, in stored order; empty for missing or bad text.
 */
export function parseCompendiumRefs(raw: unknown): CompendiumRef[] {
	let parsed: unknown = null;
	try {
		parsed = typeof raw === "string" && raw !== "" ? JSON.parse(raw) : null;
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];
	return parsed.filter(
		(r): r is CompendiumRef =>
			!!r &&
			typeof r === "object" &&
			COMPENDIUM_CATEGORY_KEYS.includes((r as CompendiumRef).category) &&
			typeof (r as CompendiumRef).id === "string",
	).map((r) => ({ category: r.category, id: r.id }));
}

/**
 * Reads several rows of one content table by id.
 *
 * Side effect: reads the database.
 *
 * @param table - The table.
 * @param ids - Row ids (may be empty).
 * @returns The rows found, in the table's order; missing ids are left out. No ids gives [] without a read.
 * @throws When the database read fails.
 */
export async function getByIds<T>(table: ContentTableName, ids: readonly string[]): Promise<T[]> {
	if (ids.length === 0) return [];
	const placeholders = ids.map(() => "?").join(", ");
	return getDb().getAllAsync<T>(`SELECT * FROM ${table} WHERE id IN (${placeholders})`, [...ids]);
}

/**
 * Reads every feat (contentFeatures rows whose type starts with FEAT), without custom ones the player deleted.
 *
 * Side effect: reads the database.
 *
 * @returns The feat rows.
 * @throws When the database read fails.
 */
export async function getFeats<T>(): Promise<T[]> {
	return getDb().getAllAsync<T>(`SELECT * FROM contentFeatures WHERE featureType LIKE 'FEAT%' AND ${NOT_DELETED}`);
}

/**
 * Reads the content sources that have been imported.
 *
 * Side effect: reads the database.
 *
 * @returns The source rows (id and name).
 * @throws When the database read fails.
 */
export async function getContentSources(): Promise<{ id: string; name: string }[]> {
	return getDb().getAllAsync<{ id: string; name: string }>(`SELECT id, name FROM contentSources`);
}

// ─── Custom Themes ────────────────────────────────────────────────────────

export interface CustomThemeRow {
	id: string;
	name: string;
	basedOn: string;
	tokens: string;
	createdAt: number;
}

/**
 * Reads the player's custom themes.
 *
 * Side effect: reads the database.
 *
 * @returns The themes, oldest first.
 * @throws When the read fails.
 */
export async function getCustomThemes(): Promise<CustomThemeRow[]> {
	return getDb().getAllAsync<CustomThemeRow>(
		`SELECT * FROM customThemes ORDER BY createdAt`,
	);
}

/**
 * Adds or replaces a custom theme.
 *
 * Side effect: writes a customThemes row.
 *
 * @param theme - The theme.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function saveCustomTheme(theme: CustomThemeRow): Promise<void> {
	await queuedWriter.runAsync(
		`INSERT OR REPLACE INTO customThemes (id, name, basedOn, tokens, createdAt)
     VALUES (?, ?, ?, ?, ?)`,
		[theme.id, theme.name, theme.basedOn, theme.tokens, theme.createdAt],
	);
}

/**
 * Deletes a custom theme.
 *
 * Side effect: deletes a customThemes row.
 *
 * @param id - The theme's id.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function deleteCustomTheme(id: string): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM customThemes WHERE id = ?`, [id]);
}

// ─── App Settings (singleton) ───────────────────────────────────────────────

/**
 * Writes the given settings to the app's settings row; fields left undefined are kept.
 *
 * Side effect: updates the appSettings row (nothing when no field is given).
 *
 * @param fields - The settings to change.
 * @returns Resolves when saved.
 */
export async function updateAppSettings(
	fields: Partial<Omit<AppSettings, "id">>,
): Promise<void> {
	const sets: string[] = [];
	const params: (string | number | null)[] = [];

	if (fields.hasPremiumUnlock !== undefined) {
		sets.push("hasPremiumUnlock = ?");
		params.push(fields.hasPremiumUnlock ? 1 : 0);
	}
	if (fields.syncEnabled !== undefined) {
		sets.push("syncEnabled = ?");
		params.push(fields.syncEnabled ? 1 : 0);
	}
	if (fields.syncAccountIdentifier !== undefined) {
		sets.push("syncAccountIdentifier = ?");
		params.push(fields.syncAccountIdentifier);
	}
	if (fields.characterCapOverride !== undefined) {
		sets.push("characterCapOverride = ?");
		params.push(fields.characterCapOverride);
	}
	if (fields.theme !== undefined) {
		sets.push("theme = ?");
		params.push(fields.theme);
	}
	if (fields.diceRollAnimationsEnabled !== undefined) {
		sets.push("diceRollAnimationsEnabled = ?");
		params.push(fields.diceRollAnimationsEnabled ? 1 : 0);
	}
	if (fields.hapticsOnLongPress !== undefined) {
		sets.push("hapticsOnLongPress = ?");
		params.push(fields.hapticsOnLongPress ? 1 : 0);
	}
	if (fields.rememberPaneLayout !== undefined) {
		sets.push("rememberPaneLayout = ?");
		params.push(fields.rememberPaneLayout ? 1 : 0);
	}
	if (fields.critRule !== undefined) {
		sets.push("critRule = ?");
		params.push(fields.critRule);
	}
	if (fields.fastRollAutoAdvantage !== undefined) {
		sets.push("fastRollAutoAdvantage = ?");
		params.push(fields.fastRollAutoAdvantage ? 1 : 0);
	}
	if (fields.skillOrder !== undefined) {
		sets.push("skillOrder = ?");
		params.push(fields.skillOrder);
	}
	if (fields.coinHandling !== undefined) {
		sets.push("coinHandling = ?");
		params.push(fields.coinHandling);
	}
	for (const key of ["usePlatinum", "useElectrum", "trackCoinWeight", "overCapacityRule", "matchDevice", "largerText"] as const) {
		if (fields[key] === undefined) continue;
		sets.push(`${key} = ?`);
		params.push(fields[key] ? 1 : 0);
	}
	if (fields.rulesVersion !== undefined) {
		sets.push("rulesVersion = ?");
		params.push(fields.rulesVersion);
	}
	if (fields.contentSources !== undefined) {
		sets.push("contentSources = ?");
		params.push(JSON.stringify(fields.contentSources));
	}
	if (fields.compendiumBookmarks !== undefined) {
		sets.push("compendiumBookmarks = ?");
		params.push(JSON.stringify(fields.compendiumBookmarks));
	}
	if (fields.compendiumRecent !== undefined) {
		sets.push("compendiumRecent = ?");
		params.push(JSON.stringify(fields.compendiumRecent));
	}
	if (fields.proTrialStart !== undefined) {
		sets.push("proTrialStart = ?");
		params.push(fields.proTrialStart);
	}

	if (sets.length === 0) return;
	await queuedWriter.runAsync(`UPDATE appSettings SET ${sets.join(", ")}`, params);
}
