/**
 * SRD seeding pipeline. On first launch, seedAllIfEmpty() fetches every content
 * type from the Open5e v2 API, transforms the response to our DB schema, and
 * stores it via contentDb. After seeding, all reads come from local SQLite and
 * the app works fully offline.
 *
 * Pure transform functions live in srdTransforms.ts so they can be shared with
 * Node scripts and tests without pulling in expo-sqlite.
 *
 * Deferred: homebrew JSON import, XML compendium import.
 */

import {
	deleteBySource,
	deleteFeaturesByType,
	isCached,
	isFeatureTypeCached,
	upsertMany,
	upsertSource,
	type ContentTableName,
} from "../db/contentDb";
import {
	isSrd,
	SRD_SOURCE_ID,
	SRD_DOC_KEY,
	transformSpell,
	transformClass,
	transformRace,
	transformBackground,
	transformItem,
	transformMonster,
	transformCondition,
	transformFeat,
	type Row,
} from "./srdTransforms";

// ─── Constants ────────────────────────────────────────────────────────────────

const API_ROOT = "https://api.open5e.com/v2/";

// ─── Public types ─────────────────────────────────────────────────────────────

export type ContentType =
	| "spells"
	| "classes"
	| "races"
	| "backgrounds"
	| "items"
	| "monsters"
	| "conditions"
	| "feats";

const PRIMARY_TABLE: Record<ContentType, ContentTableName> = {
	spells: "contentSpells",
	classes: "contentClasses",
	races: "contentRaces",
	backgrounds: "contentBackgrounds",
	items: "contentItems",
	monsters: "contentMonsters",
	conditions: "contentConditions",
	feats: "contentFeatures",
};

/**
 * The contentFeatures rows each content type owns, by featureType. Several
 * types write to contentFeatures, so caching and clearing go by these.
 */
const FEATURE_TYPES: Record<ContentType, string[]> = {
	classes: ["CLASS", "SUBCLASS"],
	races: ["RACE_TRAIT"],
	backgrounds: ["BACKGROUND", "BACKGROUND_ASI"],
	monsters: ["MONSTER_TRAIT"],
	feats: ["FEAT", "FEAT_ORIGIN", "FEAT_FIGHTING_STYLE", "FEAT_EPIC_BOON", "FEAT_CLASS"],
	spells: [],
	items: [],
	conditions: [],
};

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Content the sample characters refer to by foreign key (race, background,
 * class). Imported first so the samples can be seeded without waiting for
 * the large types such as monsters.
 */
export const CHARACTER_CONTENT_TYPES: readonly ContentType[] = ["races", "backgrounds", "classes"];

/** Every other content type, imported after the sample characters are seeded. */
export const REMAINING_CONTENT_TYPES: readonly ContentType[] = [
	"spells",
	"items",
	"feats",
	"conditions",
	"monsters",
];

/**
 * Imports the given content types that have no cached rows, in order. A type
 * that fails is logged and skipped, so one bad type does not stop the rest.
 *
 * Side effects: network calls to Open5e and writes to the content tables.
 *
 * @param types - Content types to import, in order.
 * @returns True when every type imported (or was already cached).
 */
export async function seedTypesIfEmpty(types: readonly ContentType[]): Promise<boolean> {
	let ok = true;
	for (const type of types) {
		try {
			await fetchAndCache(type);
		} catch (e) {
			ok = false;
			console.warn(`Content import failed for ${type}:`, e instanceof Error ? e.message : e);
		}
	}
	return ok;
}

/**
 * Seeds all content types that have no cached rows.
 * Safe to call on every app launch — no-ops if already seeded.
 *
 * Side effects: network calls to Open5e and writes to the content tables.
 *
 * @returns Resolves when every type has been tried.
 */
export async function seedAllIfEmpty(): Promise<void> {
	await seedTypesIfEmpty([...CHARACTER_CONTENT_TYPES, ...REMAINING_CONTENT_TYPES]);
}

/**
 * Fetches one content type from Open5e and stores it. Does nothing when the
 * type's rows from the SRD source are already cached (for feats, rows with a
 * feat featureType; for other types, rows in the type's primary table).
 *
 * Side effects: network calls to Open5e and writes to the content tables.
 *
 * @param type - The content type.
 * @returns Resolves when stored or skipped.
 * @throws When the network request or a database write fails.
 */
export async function fetchAndCache(type: ContentType): Promise<void> {
	// Feats share contentFeatures with other types' features, so check their own rows.
	const cached =
		type === "feats"
			? await isFeatureTypeCached(SRD_SOURCE_ID, FEATURE_TYPES.feats)
			: await isCached(PRIMARY_TABLE[type], SRD_SOURCE_ID);
	if (cached) return;
	await ensureSource();
	await seedType(type);
}

/**
 * Force re-fetches a content type, replacing existing srd2024 rows.
 */
export async function refreshSrd(type: ContentType): Promise<void> {
	await clearType(type);
	await ensureSource();
	await seedType(type);
}

// ─── Source row ───────────────────────────────────────────────────────────────

async function ensureSource(): Promise<void> {
	await upsertSource(SRD_SOURCE_ID, "SRD 2024 (Open5e)", 0);
}

// ─── Seed dispatch ────────────────────────────────────────────────────────────

async function seedType(type: ContentType): Promise<void> {
	switch (type) {
		case "spells":
			return seedSpells();
		case "classes":
			return seedClasses();
		case "races":
			return seedRaces();
		case "backgrounds":
			return seedBackgrounds();
		case "items":
			return seedItems();
		case "monsters":
			return seedMonsters();
		case "conditions":
			return seedConditions();
		case "feats":
			return seedFeats();
	}
}

async function clearType(type: ContentType): Promise<void> {
	const tables: Record<ContentType, ContentTableName[]> = {
		spells: ["contentSpells"],
		classes: ["contentSubclasses", "contentClasses"],
		races: ["contentRaces"],
		backgrounds: ["contentBackgrounds"],
		items: ["contentItems"],
		monsters: ["contentMonsters", "contentActions"],
		conditions: ["contentConditions"],
		// Feats live in contentFeatures with other features; they are removed by featureType below.
		feats: [],
	};
	for (const table of tables[type]) {
		await deleteBySource(table, SRD_SOURCE_ID);
	}

	const featureTypesToClear = FEATURE_TYPES[type];
	if (featureTypesToClear.length > 0) {
		await deleteFeaturesByType(SRD_SOURCE_ID, featureTypesToClear);
	}
}

// ─── Fetch helpers ────────────────────────────────────────────────────────────

async function fetchAllPages(endpoint: string): Promise<unknown[]> {
	const all: unknown[] = [];
	let next: string | null = API_ROOT + endpoint + "/";
	while (next) {
		const res = await fetch(next);
		if (!res.ok) throw new Error(`Open5e HTTP ${res.status}: ${next}`);
		const data = (await res.json()) as {
			results: unknown[];
			next: string | null;
		};
		all.push(...(data.results ?? []));
		next = data.next ?? null;
	}
	return all;
}

// ─── Per-type seed functions ──────────────────────────────────────────────────

async function seedSpells(): Promise<void> {
	const all = await fetchAllPages("spells");
	const rows = (all.filter(isSrd) as Record<string, unknown>[]).map(
		transformSpell,
	);
	await upsertMany("contentSpells", rows);
}

async function seedClasses(): Promise<void> {
	const all = await fetchAllPages("classes");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const classRows: Row[] = [];
	const subclassRows: Row[] = [];
	const featureRows: Row[] = [];

	for (const r of srd.filter((r) => !r.subclass_of)) {
		const { classRow, features } = transformClass(r);
		if (classRow) classRows.push(classRow);
		featureRows.push(...features);
	}
	for (const r of srd.filter((r) => r.subclass_of)) {
		const { subclassRow, features } = transformClass(r);
		if (subclassRow) subclassRows.push(subclassRow);
		featureRows.push(...features);
	}

	await upsertMany("contentFeatures", featureRows);
	await upsertMany("contentClasses", classRows);
	await upsertMany("contentSubclasses", subclassRows);
}

async function seedRaces(): Promise<void> {
	const all = await fetchAllPages("species");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const raceRows: Row[] = [];
	const featureRows: Row[] = [];
	for (const r of srd) {
		const { race, features } = transformRace(r);
		raceRows.push(race);
		featureRows.push(...features);
	}

	await upsertMany("contentFeatures", featureRows);
	await upsertMany("contentRaces", raceRows);
}

async function seedBackgrounds(): Promise<void> {
	const all = await fetchAllPages("backgrounds");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const bgRows: Row[] = [];
	const featureRows: Row[] = [];
	for (const r of srd) {
		const { background, features } = transformBackground(r);
		bgRows.push(background);
		featureRows.push(...features);
	}

	await upsertMany("contentFeatures", featureRows);
	await upsertMany("contentBackgrounds", bgRows);
}

async function seedItems(): Promise<void> {
	const [allItems, allMagic] = await Promise.all([
		fetchAllPages("items"),
		fetchAllPages("magicitems"),
	]);

	const rows: Row[] = [
		...(allItems.filter(isSrd) as Record<string, unknown>[]).map((r) =>
			transformItem(r),
		),
		...(allMagic.filter(isSrd) as Record<string, unknown>[]).map((r) =>
			transformItem(r, true),
		),
	];
	await upsertMany("contentItems", rows);
}

async function seedMonsters(): Promise<void> {
	const all = await fetchAllPages("creatures");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const monsterRows: Row[] = [];
	const actionRows: Row[] = [];
	const featureRows: Row[] = [];
	for (const r of srd) {
		const { monster, actions, features } = transformMonster(r);
		monsterRows.push(monster);
		actionRows.push(...actions);
		featureRows.push(...features);
	}

	await upsertMany("contentFeatures", featureRows);
	await upsertMany("contentActions", actionRows);
	await upsertMany("contentMonsters", monsterRows);
}

async function seedConditions(): Promise<void> {
	const all = await fetchAllPages("conditions");
	const rows = (all as Record<string, unknown>[])
		.map(transformCondition)
		.filter((r): r is Row => r !== null);
	await upsertMany("contentConditions", rows);
}

async function seedFeats(): Promise<void> {
	const all = await fetchAllPages("feats");
	const rows = (all.filter(isSrd) as Record<string, unknown>[]).map(
		transformFeat,
	);
	await upsertMany("contentFeatures", rows);
}

// Re-export for consumers that need the doc key filter predicate.
export { isSrd, SRD_SOURCE_ID, SRD_DOC_KEY };
