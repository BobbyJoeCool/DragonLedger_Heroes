/**
 * SQLite service layer for all character reads and writes.
 *
 * Rules:
 *  - Every function is async — expo-sqlite's API is async.
 *  - This file never computes derived stats. It only stores and retrieves raw data.
 *  - saveCharacterState always increments stateVersion via the DB expression
 *    `stateVersion = stateVersion + 1`. Never write characterState directly
 *    from outside this file.
 */

import { getDb } from "./schema";
import {
	Character,
	CharacterClass,
	CharacterState,
	NewCharacterInput,
	TrackingSettings,
} from "../types/character";

// ─── Private helpers ──────────────────────────────────────────────────────────

function generateId(): string {
	return crypto.randomUUID();
}

function parseCharacterRow(
	row: Record<string, unknown>,
	classes: CharacterClass[],
): Character {
	return {
		id: row.id as string,
		name: row.name as string,
		raceId: (row.raceId as string | null) ?? null,
		backgroundId: (row.backgroundId as string | null) ?? null,
		baseAbilityScores: JSON.parse(row.baseAbilityScores as string),
		classes,
		createdAt: row.createdAt as number,
		lastPlayed: row.lastPlayed as number,
		lastSynced: (row.lastSynced as number | null) ?? null,
		syncId: row.syncId as string,
	};
}

function parseStateRow(row: Record<string, unknown>): CharacterState {
	return {
		currentHp: row.currentHp as number,
		tempHp: row.tempHp as number,
		inventory: JSON.parse(row.inventory as string),
		spellSlots: JSON.parse(row.spellSlots as string),
		knownSpells: JSON.parse(row.knownSpells as string),
		classResources: JSON.parse(row.classResources as string),
		conditions: JSON.parse(row.conditions as string),
		loadouts: JSON.parse(row.loadouts as string),
		stateVersion: row.stateVersion as number,
	};
}

const DEFAULT_TRACKING_SETTINGS: TrackingSettings = {
	encumbrance: true,
	coinWeight: true,
	itemQuantities: true,
	rationConsumption: false,
	spellComponents: false,
};

// ─── Queries ─────────────────────────────────────────────────────────────────

/**
 * Returns every character with their classes attached.
 * Sorted by lastPlayed descending so the most recently used character is first.
 */
export async function getAllCharacters(): Promise<Character[]> {
	const db = getDb();
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM characters ORDER BY lastPlayed DESC`,
	);
	return Promise.all(
		rows.map(async (row) => {
			const classes = await db.getAllAsync<CharacterClass>(
				`SELECT id, classId, subclassId, level
         FROM characterClasses WHERE characterId = ?`,
				[row.id as string],
			);
			return parseCharacterRow(row, classes);
		}),
	);
}

/**
 * Returns a single character by id. Throws if not found.
 */
export async function getCharacter(id: string): Promise<Character> {
	const db = getDb();
	const row = await db.getFirstAsync<Record<string, unknown>>(
		`SELECT * FROM characters WHERE id = ?`,
		[id],
	);
	if (!row) throw new Error(`Character ${id} not found`);
	const classes = await db.getAllAsync<CharacterClass>(
		`SELECT id, classId, subclassId, level
     FROM characterClasses WHERE characterId = ?`,
		[id],
	);
	return parseCharacterRow(row, classes);
}

/**
 * Returns the mutable play state for a character. Throws if not found.
 */
export async function getCharacterState(id: string): Promise<CharacterState> {
	const db = getDb();
	const row = await db.getFirstAsync<Record<string, unknown>>(
		`SELECT * FROM characterState WHERE characterId = ?`,
		[id],
	);
	if (!row) throw new Error(`CharacterState for ${id} not found`);
	return parseStateRow(row);
}

/**
 * Persists the character's current play state.
 * Always increments stateVersion — used by sync to determine which device has newer data.
 */
export async function saveCharacterState(
	id: string,
	state: Omit<CharacterState, "stateVersion">,
): Promise<void> {
	const db = getDb();
	await db.runAsync(
		`UPDATE characterState SET
       currentHp      = ?,
       tempHp         = ?,
       inventory      = ?,
       spellSlots     = ?,
       knownSpells    = ?,
       classResources = ?,
       conditions     = ?,
       loadouts       = ?,
       stateVersion   = stateVersion + 1
     WHERE characterId = ?`,
		[
			state.currentHp,
			state.tempHp,
			JSON.stringify(state.inventory),
			JSON.stringify(state.spellSlots),
			JSON.stringify(state.knownSpells),
			JSON.stringify(state.classResources),
			JSON.stringify(state.conditions),
			JSON.stringify(state.loadouts),
			id,
		],
	);
}

/**
 * Creates a new character with a default empty state.
 * Generates both a local `id` and a stable `syncId` used for cross-device matching.
 * Inserts characters, characterState, and characterSettings atomically.
 */
export async function createCharacter(
	input: NewCharacterInput,
): Promise<Character> {
	const db = getDb();
	const id = generateId();
	const syncId = generateId();
	const now = Date.now();

	await db.withTransactionAsync(async () => {
		await db.runAsync(
			`INSERT INTO characters
         (id, name, raceId, backgroundId, baseAbilityScores, createdAt, lastPlayed, syncId)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			[
				id,
				input.name,
				input.raceId ?? null,
				input.backgroundId ?? null,
				JSON.stringify(input.baseAbilityScores),
				now,
				now,
				syncId,
			],
		);

		await db.runAsync(
			`INSERT INTO characterState
         (characterId, currentHp, tempHp,
          inventory, spellSlots, knownSpells, classResources, conditions, loadouts)
       VALUES (?, 0, 0, '[]', '{}', '[]', '[]', '[]', '[]')`,
			[id],
		);

		await db.runAsync(
			`INSERT INTO characterSettings (characterId, settings) VALUES (?, ?)`,
			[id, JSON.stringify(DEFAULT_TRACKING_SETTINGS)],
		);
	});

	return getCharacter(id);
}

/**
 * Permanently deletes a character and every row that references it.
 * Child rows are deleted first because we have no ON DELETE CASCADE.
 */
export async function deleteCharacter(id: string): Promise<void> {
	const db = getDb();
	await db.withTransactionAsync(async () => {
		await db.runAsync(`DELETE FROM rollHistory        WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterSettings  WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterState     WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterTransform WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterCompanions WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterHpRolls   WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterFeatures  WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characterClasses   WHERE characterId = ?`, [
			id,
		]);
		await db.runAsync(`DELETE FROM characters         WHERE id = ?`, [id]);
	});
}

/**
 * Stamps lastPlayed to now. Call whenever the user opens a character sheet.
 */
export async function updateLastPlayed(id: string): Promise<void> {
	const db = getDb();
	await db.runAsync(`UPDATE characters SET lastPlayed = ? WHERE id = ?`, [
		Date.now(),
		id,
	]);
}

/**
 * Records the timestamp of the most recent successful personal sync.
 * Called by personalSyncManager after a push or pull completes.
 */
export async function updateLastSynced(
	id: string,
	timestamp: number,
): Promise<void> {
	const db = getDb();
	await db.runAsync(`UPDATE characters SET lastSynced = ? WHERE id = ?`, [
		timestamp,
		id,
	]);
}
