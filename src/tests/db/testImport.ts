/**
 * Integration test: fetches the full SRD from the Open5e API, runs every
 * transform function, and writes the results to test-seed.db at the project
 * root. Open that file in TablePlus, DB Browser for SQLite, or DBeaver to
 * browse the imported data.
 *
 * Usage:  npm run seed:test
 *
 * The database is recreated from scratch on every run (existing file deleted).
 * Expect ~2–4 minutes the first time — magic items and monsters are large.
 */

import Database from "better-sqlite3";
import { existsSync, unlinkSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { CREATE_TABLES_SQL } from "../../db/schemaSql";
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
} from "../../data/srdTransforms";

// ─── Setup ────────────────────────────────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, "..", "test-seed.db");
const API_ROOT = "https://api.open5e.com/v2/";

if (existsSync(DB_PATH)) unlinkSync(DB_PATH);
const db = new Database(DB_PATH);
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.exec(CREATE_TABLES_SQL);

// Seed the source row (isDeletable = 0 so it's protected).
db.prepare(
	`INSERT OR REPLACE INTO contentSources (id, name, importedAt, isDeletable)
   VALUES (?, ?, ?, ?)`,
).run(SRD_SOURCE_ID, "SRD 2024 (Open5e)", Date.now(), 0);

console.log(`\nDatabase: ${DB_PATH}`);
console.log("Open in TablePlus or DB Browser for SQLite to browse results.\n");

// ─── DB helpers ───────────────────────────────────────────────────────────────

function insertMany(table: string, rows: Row[]): void {
	if (rows.length === 0) return;
	const cols = Object.keys(rows[0]);
	const placeholders = cols.map(() => "?").join(", ");
	const stmt = db.prepare(
		`INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`,
	);
	const insertAll = db.transaction((records: Row[]) => {
		for (const row of records) stmt.run(Object.values(row));
	});
	insertAll(rows);
}

function rowCount(table: string): number {
	return (
		db.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }
	).n;
}

// ─── Fetch helpers ────────────────────────────────────────────────────────────

async function fetchAllPages(endpoint: string): Promise<unknown[]> {
	const all: unknown[] = [];
	let next: string | null = `${API_ROOT}${endpoint}/`;
	let page = 0;
	while (next) {
		const res = await fetch(next);
		if (!res.ok) throw new Error(`HTTP ${res.status} — ${next}`);
		const data = (await res.json()) as {
			results: unknown[];
			next: string | null;
		};
		all.push(...(data.results ?? []));
		next = data.next ?? null;
		process.stdout.write(`\r  page ${++page} — ${all.length} records`);
	}
	process.stdout.write("\n");
	return all;
}

// ─── Seed steps ───────────────────────────────────────────────────────────────

async function seedFeats(): Promise<void> {
	console.log("Feats...");
	const all = await fetchAllPages("feats");
	const rows = (all.filter(isSrd) as Record<string, unknown>[]).map(
		transformFeat,
	);
	insertMany("contentFeatures", rows);
}

async function seedSpells(): Promise<void> {
	console.log("Spells...");
	const all = await fetchAllPages("spells");
	const rows = (all.filter(isSrd) as Record<string, unknown>[]).map(
		transformSpell,
	);
	insertMany("contentSpells", rows);
}

async function seedClasses(): Promise<void> {
	console.log("Classes & Subclasses...");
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

	// Order matters: features → classes → subclasses (FK dependency).
	insertMany("contentFeatures", featureRows);
	insertMany("contentClasses", classRows);
	insertMany("contentSubclasses", subclassRows);
}

async function seedRaces(): Promise<void> {
	console.log("Races / Species...");
	const all = await fetchAllPages("species");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const raceRows: Row[] = [];
	const featureRows: Row[] = [];
	for (const r of srd) {
		const { race, features } = transformRace(r);
		raceRows.push(race);
		featureRows.push(...features);
	}

	insertMany("contentFeatures", featureRows);
	insertMany("contentRaces", raceRows);
}

async function seedBackgrounds(): Promise<void> {
	console.log("Backgrounds...");
	const all = await fetchAllPages("backgrounds");
	const srd = all.filter(isSrd) as Record<string, unknown>[];

	const bgRows: Row[] = [];
	const featureRows: Row[] = [];
	for (const r of srd) {
		const { background, features } = transformBackground(r);
		bgRows.push(background);
		featureRows.push(...features);
	}

	insertMany("contentFeatures", featureRows);
	insertMany("contentBackgrounds", bgRows);
}

async function seedItems(): Promise<void> {
	console.log("Items (regular)...");
	const allItems = await fetchAllPages("items");
	console.log("Items (magic)...");
	const allMagic = await fetchAllPages("magicitems");

	const rows: Row[] = [
		...(allItems.filter(isSrd) as Record<string, unknown>[]).map((r) =>
			transformItem(r),
		),
		...(allMagic.filter(isSrd) as Record<string, unknown>[]).map((r) =>
			transformItem(r, true),
		),
	];
	insertMany("contentItems", rows);
}

async function seedMonsters(): Promise<void> {
	console.log("Monsters...");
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

	insertMany("contentFeatures", featureRows);
	insertMany("contentActions", actionRows);
	insertMany("contentMonsters", monsterRows);
}

async function seedConditions(): Promise<void> {
	console.log("Conditions...");
	const all = await fetchAllPages("conditions");
	const rows = (all as Record<string, unknown>[])
		.map(transformCondition)
		.filter((r): r is Row => r !== null);
	insertMany("contentConditions", rows);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
	const start = Date.now();

	await seedFeats();
	await seedSpells();
	await seedConditions();
	await seedItems();
	await seedRaces();
	await seedBackgrounds();
	await seedClasses();
	await seedMonsters();

	const elapsed = ((Date.now() - start) / 1000).toFixed(1);

	const tables = [
		"contentSources",
		"contentSpells",
		"contentClasses",
		"contentSubclasses",
		"contentRaces",
		"contentBackgrounds",
		"contentItems",
		"contentMonsters",
		"contentConditions",
		"contentFeatures",
		"contentActions",
	];

	console.log(`\n${"─".repeat(42)}`);
	console.log(`${"Table".padEnd(28)} ${"Rows".padStart(6)}`);
	console.log("─".repeat(42));
	for (const t of tables) {
		console.log(`${t.padEnd(28)} ${String(rowCount(t)).padStart(6)}`);
	}
	console.log("─".repeat(42));
	console.log(`\nDone in ${elapsed}s.  Open test-seed.db to browse.\n`);

	db.close();
}

main().catch((err) => {
	console.error("\nFATAL:", err);
	db.close();
	process.exit(1);
});
