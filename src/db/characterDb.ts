/**
 * Reads and writes the character tables: characters, their state, classes,
 * features, Hit Point rolls, companions, transforms, settings, notes, money
 * and Roll history. JSON columns are parsed and written here.
 */

import { getDb } from "./schema";
import { newId } from "../utils/uuid";
import type {
	AbilityScores,
	Character,
	CharacterClass,
	CharacterCompanion,
	CharacterFeature,
	CharacterHpRoll,
	CharacterDetails,
	CharacterNote,
	CharacterSettings,
	CharacterState,
	CharacterTransform,
	ConditionEntry,
	MoneyLogEntry,
	NewCharacterInput,
	RollHistoryEntry,
} from "../types/character";
import { toActiveSpells } from "../engine/activeSpells";
import { readNumberOverrides } from "../engine/byHand";
import { withFreeCastLists } from "../engine/freeCasts";
import { toPurse } from "../engine/money";
import { toCombatState } from "../engine/vitals";
import { inTransaction, queuedWriter, type Writer } from "./transaction";

// ─── Private helpers ──────────────────────────────────────────────────────────

/**
 * Makes the id of a new row.
 *
 * @returns The id.
 */
function generateId(): string {
	return newId();
}

/**
 * Reads a JSON column.
 *
 * @param raw - The column's value.
 * @param fallback - What an empty column means.
 * @returns The parsed value, or the fallback.
 * @throws SyntaxError when the column holds text that isn't JSON.
 */
function parseJson<T>(raw: unknown, fallback: T): T {
	if (typeof raw !== "string" || raw === "") return fallback;
	return JSON.parse(raw) as T;
}

/**
 * Reads the characters.details column.
 *
 * @param raw - The column's JSON text (missing on rows read before v10).
 * @returns The details; empty when the text is missing, not JSON or not an object.
 */
function parseDetails(raw: unknown): CharacterDetails {
	let parsed: unknown;
	try {
		parsed = parseJson<unknown>(raw, {});
	} catch {
		return {};
	}
	return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as CharacterDetails) : {};
}

/**
 * Turns a characters row and its class rows into a Character, parsing its JSON columns.
 *
 * @param row - The characters row.
 * @param classes - Its characterClasses rows.
 * @returns The character.
 * @throws When baseAbilityScores isn't valid JSON.
 */
function parseCharacterRow(
	row: Record<string, unknown>,
	classes: CharacterClass[],
): Character {
	return {
		id: row.id as string,
		name: row.name as string,
		raceId: (row.raceId as string | null) ?? null,
		subraceId: (row.subraceId as string | null) ?? null,
		backgroundId: (row.backgroundId as string | null) ?? null,
		baseAbilityScores: JSON.parse(
			row.baseAbilityScores as string,
		) as AbilityScores,
		portraitUri: (row.portraitUri as string | null) ?? null,
		isDraft: (row.isDraft as number) === 1,
		details: parseDetails(row.details),
		sortOrder: (row.sortOrder as number | undefined) ?? 0,
		classes,
		createdAt: row.createdAt as number,
		updatedAt: row.updatedAt as number,
	};
}

/**
 * Turns a characterState row into a CharacterState, parsing its JSON columns.
 *
 * @param row - The database row.
 * @returns The state; missing JSON columns fall back to empty values.
 */
function parseStateRow(row: Record<string, unknown>): CharacterState {
	return {
		currentHp: row.currentHp as number,
		tempHp: row.tempHp as number,
		exhaustionLevel: row.exhaustionLevel as number,
		inventory: parseJson(row.inventory, []),
		spellSlots: parseJson(row.spellSlots, {}),
		knownSpells: withFreeCastLists(parseJson(row.knownSpells, [])),
		classResources: parseJson(row.classResources, {}),
		conditions: parseJson(row.conditions, []),
		loadouts: parseJson(row.loadouts, []),
		deathSaveSuccesses: row.deathSaveSuccesses as number,
		deathSaveFailures: row.deathSaveFailures as number,
		inCombat: (row.inCombat as number) === 1,
		activeTransformId: (row.activeTransformId as string | null) ?? null,
		transformTempHp: (row.transformTempHp as number | null) ?? null,
		skillEntries: parseJson(row.skillEntries, []),
		quickAccessPins: parseJson(row.quickAccessPins, []),
		hitDiceUsed: parseJson(row.hitDiceUsed, {}),
		inspiration: (row.inspiration as number | undefined) === 1,
		maxHpOverride: (row.maxHpOverride as number | null | undefined) ?? null,
		numberOverrides: readNumberOverrides(parseJson(row.numberOverrides, {})),
		activeSpells: toActiveSpells(parseJson(row.activeSpells, [])),
		money: toPurse(parseJson(row.money, {})),
		combat: toCombatState(parseJson(row.combat, {})),
	};
}

// ─── Character CRUD ─────────────────────────────────────────────────────────

/**
 * Reads every character with its classes, in Home's My order (sortOrder, then creation time).
 *
 * Side effect: reads the database.
 *
 * @returns The characters.
 * @throws When a row's ability scores aren't valid JSON.
 */
export async function getAllCharacters(): Promise<Character[]> {
	const db = getDb();
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM characters ORDER BY sortOrder, createdAt`,
	);
	return Promise.all(
		rows.map(async (row) => {
			const classes = await db.getAllAsync<CharacterClass>(
				`SELECT id, characterId, classId, subclassId, level, "order"
         FROM characterClasses WHERE characterId = ? ORDER BY "order"`,
				[row.id as string],
			);
			return parseCharacterRow(row, classes);
		}),
	);
}

/**
 * Reads a character.
 *
 * @param id - The character's id.
 * @returns Resolves with the character.
 * @throws When there's no character with that id.
 */
export async function getCharacter(id: string): Promise<Character> {
	const db = getDb();
	const row = await db.getFirstAsync<Record<string, unknown>>(
		`SELECT * FROM characters WHERE id = ?`,
		[id],
	);
	if (!row) throw new Error(`Character ${id} not found`);
	const classes = await db.getAllAsync<CharacterClass>(
		`SELECT id, characterId, classId, subclassId, level, "order"
     FROM characterClasses WHERE characterId = ? ORDER BY "order"`,
		[id],
	);
	return parseCharacterRow(row, classes);
}

/**
 * Inserts a character with empty state and settings, placed last in Home's My order.
 *
 * Side effect: inserts the characters, characterState and characterSettings rows.
 *
 * @param id - The new character's id.
 * @param fields - Its identity.
 * @param tx - The open transaction's writer (the three rows belong together).
 * @param draftState - The Character Builder's picks as JSON text, or null.
 * @returns Resolves when written.
 * @throws When an insert fails.
 */
export async function insertCharacter(
	id: string,
	fields: Pick<Character, "name" | "raceId" | "subraceId" | "backgroundId" | "baseAbilityScores" | "isDraft" | "details"> & { portraitUri?: string | null },
	tx: Writer,
	draftState: string | null = null,
): Promise<void> {
	const now = Date.now();
	await tx.runAsync(
		`INSERT INTO characters
       (id, name, raceId, subraceId, backgroundId, baseAbilityScores,
        portraitUri, isDraft, details, sortOrder, createdAt, updatedAt, draftState)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,
             (SELECT COALESCE(MAX(sortOrder) + 1, 0) FROM characters), ?, ?, ?)`,
		[
			id,
			fields.name,
			fields.raceId,
			fields.subraceId,
			fields.backgroundId,
			JSON.stringify(fields.baseAbilityScores),
			fields.portraitUri ?? null,
			fields.isDraft ? 1 : 0,
			JSON.stringify(fields.details),
			now,
			now,
			draftState,
		],
	);
	await tx.runAsync(
		`INSERT INTO characterState
       (characterId, currentHp, tempHp, exhaustionLevel,
        inventory, spellSlots, knownSpells, classResources,
        conditions, loadouts,
        deathSaveSuccesses, deathSaveFailures, inCombat)
     VALUES (?, 0, 0, 0, '[]', '{}', '[]', '{}', '[]', '[]', 0, 0, 0)`,
		[id],
	);
	await tx.runAsync(`INSERT INTO characterSettings (characterId, preferences) VALUES (?, '{}')`, [id]);
}

/**
 * Creates a draft character with empty state and settings, placed last in Home's My order.
 *
 * Side effect: inserts the characters, characterState and characterSettings rows in one transaction.
 *
 * @param input - Name, ability scores, and optional species and background.
 * @param draftState - The Character Builder's first picks as JSON text, or null; saved with the row, so a draft is never left empty.
 * @param id - Its id; a new one unless the caller needs it before the character is saved.
 * @returns The new character.
 * @throws When an insert fails (nothing is written).
 */
export async function createCharacter(
	input: NewCharacterInput,
	draftState: string | null = null,
	id: string = generateId(),
): Promise<Character> {
	await inTransaction((tx) =>
		insertCharacter(
			id,
			{
				name: input.name,
				raceId: input.raceId ?? null,
				subraceId: input.subraceId ?? null,
				backgroundId: input.backgroundId ?? null,
				baseAbilityScores: input.baseAbilityScores,
				isDraft: true,
				details: {},
			},
			tx,
			draftState,
		),
	);

	return getCharacter(id);
}

/**
 * Updates a character's identity fields (name, species, background, scores,
 * portrait, draft flag, Notes pane details), stamping updatedAt. Fields left
 * undefined are kept.
 *
 * Side effect: writes the characters row.
 *
 * @param id - The character.
 * @param fields - The fields to change.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The updatedAt written (ms), or null when nothing changed (nothing is written).
 */
export async function updateCharacterIdentity(
	id: string,
	fields: Partial<
		Pick<
			Character,
			| "name"
			| "raceId"
			| "subraceId"
			| "backgroundId"
			| "baseAbilityScores"
			| "portraitUri"
			| "isDraft"
			| "details"
		>
	>,
	tx: Writer = queuedWriter,
): Promise<number | null> {
	const sets: string[] = [];
	const params: (string | number | null)[] = [];

	if (fields.name !== undefined) {
		sets.push("name = ?");
		params.push(fields.name);
	}
	if (fields.raceId !== undefined) {
		sets.push("raceId = ?");
		params.push(fields.raceId);
	}
	if (fields.subraceId !== undefined) {
		sets.push("subraceId = ?");
		params.push(fields.subraceId);
	}
	if (fields.backgroundId !== undefined) {
		sets.push("backgroundId = ?");
		params.push(fields.backgroundId);
	}
	if (fields.baseAbilityScores !== undefined) {
		sets.push("baseAbilityScores = ?");
		params.push(JSON.stringify(fields.baseAbilityScores));
	}
	if (fields.portraitUri !== undefined) {
		sets.push("portraitUri = ?");
		params.push(fields.portraitUri);
	}
	if (fields.isDraft !== undefined) {
		sets.push("isDraft = ?");
		params.push(fields.isDraft ? 1 : 0);
	}
	if (fields.details !== undefined) {
		sets.push("details = ?");
		params.push(JSON.stringify(fields.details));
	}

	if (sets.length === 0) return null;
	const updatedAt = Date.now();
	sets.push("updatedAt = ?");
	params.push(updatedAt);
	params.push(id);

	await tx.runAsync(
		`UPDATE characters SET ${sets.join(", ")} WHERE id = ?`,
		params,
	);
	return updatedAt;
}

/**
 * Reads the Character Builder's saved picks for a draft character.
 *
 * Side effect: reads the database.
 *
 * @param id - The character.
 * @returns The saved JSON text, or null when there is none (or no such character).
 * @throws When the read fails.
 */
export async function getDraftState(id: string): Promise<string | null> {
	const row = await getDb().getFirstAsync<{ draftState: string | null }>(`SELECT draftState FROM characters WHERE id = ?`, [id]);
	return row?.draftState ?? null;
}

/**
 * Saves the Character Builder's picks on a draft character, with the fields
 * Home shows on its card (name, species, background), stamping updatedAt.
 *
 * Side effect: writes the characters row.
 *
 * @param id - The character.
 * @param draftState - The picks as JSON text, or null to clear them.
 * @param card - Name, species and background to show on Home meanwhile.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function saveDraftState(
	id: string,
	draftState: string | null,
	card: { name: string; raceId: string | null; backgroundId: string | null },
	tx: Writer = queuedWriter,
): Promise<void> {
	await tx.runAsync(`UPDATE characters SET draftState = ?, name = ?, raceId = ?, backgroundId = ?, updatedAt = ? WHERE id = ?`, [
		draftState,
		card.name,
		card.raceId,
		card.backgroundId,
		Date.now(),
		id,
	]);
}

/**
 * Saves Home's My order: each character's sortOrder becomes its index in the list.
 * Characters left out keep their numbers. updatedAt isn't changed (reordering
 * isn't an edit to the character).
 *
 * Side effect: writes characters rows in one transaction.
 *
 * @param ids - Character ids, first to last.
 * @returns Resolves when saved.
 */
export async function saveCharacterOrder(ids: string[]): Promise<void> {
	await inTransaction(async (tx) => {
		for (let i = 0; i < ids.length; i++) {
			await tx.runAsync(`UPDATE characters SET sortOrder = ? WHERE id = ?`, [i, ids[i]]);
		}
	});
}

/**
 * Deletes a character and every row that belongs to it (rolls, money log, notes, settings, state, and the rest).
 *
 * Side effect: deletes rows in one transaction.
 * @param id - The character id.
 * @param options.onlyDraft - Delete it only while it's still a draft (Discard mustn't delete a character that was just created).
 * @returns Resolves when done.
 * @throws When a delete fails (nothing is deleted).
 */
export async function deleteCharacter(id: string, options: { onlyDraft?: boolean } = {}): Promise<void> {
	await inTransaction(async (tx) => {
		if (options.onlyDraft) {
			// Read inside the transaction, so nothing queued before it can finish the draft in between.
			const row = await getDb().getFirstAsync<{ isDraft: number }>(`SELECT isDraft FROM characters WHERE id = ?`, [id]);
			if (row?.isDraft !== 1) return;
		}
		await tx.runAsync(`DELETE FROM characterImports    WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM rollHistory         WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM moneyLog            WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterNotes      WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterSettings   WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterState      WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterTransforms WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterCompanions WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterHpRolls    WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterFeatures   WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characterClasses    WHERE characterId = ?`, [
			id,
		]);
		await tx.runAsync(`DELETE FROM characters          WHERE id = ?`, [id]);
	});
}

// ─── Character State ────────────────────────────────────────────────────────

/**
 * Reads a character's state (HP, inventory, conditions and everything else that changes in play).
 *
 * @param id - The character's id.
 * @returns Resolves with the state.
 * @throws When the character has no state row.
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
 * Saves a character's state (all its columns, the purse included) and bumps its updatedAt.
 *
 * Side effect: writes characterState and characters.
 * @param id - The character id.
 * @param state - The state to save.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when saved.
 */
export async function saveCharacterState(
	id: string,
	state: CharacterState,
	tx: Writer = queuedWriter,
): Promise<void> {
	await tx.runAsync(
		`UPDATE characterState SET
       currentHp             = ?,
       tempHp                = ?,
       exhaustionLevel       = ?,
       inventory             = ?,
       spellSlots            = ?,
       knownSpells           = ?,
       classResources        = ?,
       conditions            = ?,
       loadouts              = ?,
       deathSaveSuccesses    = ?,
       deathSaveFailures     = ?,
       inCombat              = ?,
       activeTransformId     = ?,
       transformTempHp       = ?,
       skillEntries          = ?,
       quickAccessPins       = ?,
       hitDiceUsed           = ?,
       inspiration           = ?,
       maxHpOverride         = ?,
       numberOverrides       = ?,
       activeSpells          = ?,
       money                 = ?,
       combat                = ?
     WHERE characterId = ?`,
		[
			state.currentHp,
			state.tempHp,
			state.exhaustionLevel,
			JSON.stringify(state.inventory),
			JSON.stringify(state.spellSlots),
			JSON.stringify(state.knownSpells),
			JSON.stringify(state.classResources),
			JSON.stringify(state.conditions),
			JSON.stringify(state.loadouts),
			state.deathSaveSuccesses,
			state.deathSaveFailures,
			state.inCombat ? 1 : 0,
			state.activeTransformId,
			state.transformTempHp,
			JSON.stringify(state.skillEntries ?? []),
			JSON.stringify(state.quickAccessPins),
			JSON.stringify(state.hitDiceUsed ?? {}),
			state.inspiration ? 1 : 0,
			state.maxHpOverride ?? null,
			JSON.stringify(state.numberOverrides ?? {}),
			JSON.stringify(state.activeSpells ?? []),
			JSON.stringify(toPurse(state.money)),
			JSON.stringify(toCombatState(state.combat)),
			id,
		],
	);
	await tx.runAsync(`UPDATE characters SET updatedAt = ? WHERE id = ?`, [
		Date.now(),
		id,
	]);
}

// ─── Character Classes ──────────────────────────────────────────────────────

/**
 * Reads a character's classes.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the classes, in the order they were taken.
 */
export async function getCharacterClasses(
	characterId: string,
): Promise<CharacterClass[]> {
	const db = getDb();
	return db.getAllAsync<CharacterClass>(
		`SELECT id, characterId, classId, subclassId, level, "order"
     FROM characterClasses WHERE characterId = ? ORDER BY "order"`,
		[characterId],
	);
}

/**
 * Sets a character's level, order and subclass in a class, adding the class when it's new.
 *
 * Side effect: inserts or updates a characterClasses row.
 *
 * @param characterId - The character.
 * @param classId - The class.
 * @param level - Its level.
 * @param order - Its multiclass order (0 first).
 * @param subclassId - Its subclass, or null.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The row's id.
 * @throws When the write fails.
 */
export async function upsertCharacterClass(
	characterId: string,
	classId: string,
	level: number,
	order: number,
	subclassId?: string | null,
	tx: Writer = queuedWriter,
): Promise<string> {
	const db = getDb();
	const existing = await db.getFirstAsync<{ id: string }>(
		`SELECT id FROM characterClasses WHERE characterId = ? AND classId = ?`,
		[characterId, classId],
	);
	if (existing) {
		await tx.runAsync(
			`UPDATE characterClasses SET level = ?, "order" = ?, subclassId = ? WHERE id = ?`,
			[level, order, subclassId ?? null, existing.id],
		);
		return existing.id;
	}
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO characterClasses (id, characterId, classId, subclassId, level, "order")
     VALUES (?, ?, ?, ?, ?, ?)`,
		[id, characterId, classId, subclassId ?? null, level, order],
	);
	return id;
}

/**
 * Removes a class from a character.
 *
 * Side effect: deletes a characterClasses row.
 *
 * @param characterId - The character.
 * @param classId - The class.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function removeCharacterClass(
	characterId: string,
	classId: string,
	tx: Writer = queuedWriter,
): Promise<void> {
	await tx.runAsync(
		`DELETE FROM characterClasses WHERE characterId = ? AND classId = ?`,
		[characterId, classId],
	);
}

// ─── Character Features ─────────────────────────────────────────────────────

/**
 * Reads a character's features.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the features.
 */
export async function getCharacterFeatures(
	characterId: string,
): Promise<CharacterFeature[]> {
	const db = getDb();
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM characterFeatures WHERE characterId = ?`,
		[characterId],
	);
	return rows.map((r) => ({
		id: r.id as string,
		characterId: r.characterId as string,
		grantSource: r.grantSource as CharacterFeature["grantSource"],
		sourceContentId: (r.sourceContentId as string | null) ?? null,
		grantedById: (r.grantedById as string | null) ?? null,
		grantedAtLevel: (r.grantedAtLevel as number | null) ?? null,
		isAutomatic: (r.isAutomatic as number) === 1,
		chosenOptions: parseJson(r.chosenOptions, null),
		mechanicalEffectsOverride: parseJson(r.mechanicalEffectsOverride, null),
		snapshot: parseJson(r.snapshot, null),
		name: r.name as string,
		description: (r.description as string | null) ?? null,
	}));
}

/**
 * Inserts a feature row for a character (custom features from the Notes pane).
 *
 * Side effect: inserts a characterFeatures row.
 *
 * @param feature - The feature, without an id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The new row's id.
 */
export async function addCharacterFeature(
	feature: Omit<CharacterFeature, "id">,
	tx: Writer = queuedWriter,
): Promise<string> {
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO characterFeatures
       (id, characterId, grantSource, sourceContentId, grantedById,
        grantedAtLevel, isAutomatic, chosenOptions, mechanicalEffectsOverride,
        snapshot, name, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			id,
			feature.characterId,
			feature.grantSource,
			feature.sourceContentId,
			feature.grantedById,
			feature.grantedAtLevel,
			feature.isAutomatic ? 1 : 0,
			feature.chosenOptions ? JSON.stringify(feature.chosenOptions) : null,
			feature.mechanicalEffectsOverride
				? JSON.stringify(feature.mechanicalEffectsOverride)
				: null,
			feature.snapshot ? JSON.stringify(feature.snapshot) : null,
			feature.name,
			feature.description,
		],
	);
	return id;
}

/**
 * Deletes one feature row.
 *
 * Side effect: deletes a characterFeatures row.
 *
 * @param id - The row id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when deleted.
 */
export async function removeCharacterFeature(id: string, tx: Writer = queuedWriter): Promise<void> {
	await tx.runAsync(`DELETE FROM characterFeatures WHERE id = ?`, [id]);
}

/**
 * Deletes a character's features from one kind of source.
 *
 * Side effect: deletes characterFeatures rows.
 *
 * @param characterId - The character.
 * @param grantSource - Where the features came from.
 * @param sourceContentId - Only the ones from this content row; all of them when left out.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function removeCharacterFeaturesBySource(
	characterId: string,
	grantSource: CharacterFeature["grantSource"],
	sourceContentId?: string,
): Promise<void> {
	if (sourceContentId) {
		await queuedWriter.runAsync(
			`DELETE FROM characterFeatures
       WHERE characterId = ? AND grantSource = ? AND sourceContentId = ?`,
			[characterId, grantSource, sourceContentId],
		);
	} else {
		await queuedWriter.runAsync(
			`DELETE FROM characterFeatures
       WHERE characterId = ? AND grantSource = ?`,
			[characterId, grantSource],
		);
	}
}

// ─── HP Rolls ───────────────────────────────────────────────────────────────

/**
 * Reads the Hit Points a character got at each level.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the rolls, by level.
 */
export async function getCharacterHpRolls(
	characterId: string,
): Promise<CharacterHpRoll[]> {
	const db = getDb();
	return db.getAllAsync<CharacterHpRoll>(
		`SELECT * FROM characterHpRolls WHERE characterId = ? ORDER BY characterLevel`,
		[characterId],
	);
}

/**
 * Adds one level's hit point record.
 *
 * Side effect: inserts a characterHpRolls row.
 *
 * @param roll - The record, without an id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The new row's id.
 * @throws When the insert fails.
 */
export async function addHpRoll(
	roll: Omit<CharacterHpRoll, "id">,
	tx: Writer = queuedWriter,
): Promise<string> {
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO characterHpRolls
       (id, characterId, classId, characterLevel, method, rollValue, conModifierSnapshot)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
		[
			id,
			roll.characterId,
			roll.classId,
			roll.characterLevel,
			roll.method,
			roll.rollValue,
			roll.conModifierSnapshot,
		],
	);
	return id;
}

/**
 * Deletes one hit point record (undoing a level-up).
 *
 * Side effect: deletes a characterHpRolls row.
 *
 * @param id - The row id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function deleteHpRoll(id: string, tx: Writer = queuedWriter): Promise<void> {
	await tx.runAsync(`DELETE FROM characterHpRolls WHERE id = ?`, [id]);
}

// ─── Companions ─────────────────────────────────────────────────────────────

/**
 * Reads a character's companions.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the companions.
 */
export async function getCharacterCompanions(
	characterId: string,
): Promise<CharacterCompanion[]> {
	const db = getDb();
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM characterCompanions WHERE characterId = ?`,
		[characterId],
	);
	return rows.map((r) => ({
		id: r.id as string,
		characterId: r.characterId as string,
		contentMonsterId: r.contentMonsterId as string,
		customName: (r.customName as string | null) ?? null,
		source: r.source as string,
		currentHp: r.currentHp as number,
		maxHpOverride: (r.maxHpOverride as number | null) ?? null,
		conditions: parseJson<ConditionEntry[]>(r.conditions, []),
		isActive: (r.isActive as number) === 1,
	}));
}

/**
 * Adds a companion to a character.
 *
 * Side effect: inserts a characterCompanions row.
 *
 * @param companion - The companion, without an id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The new row's id.
 * @throws When the insert fails.
 */
export async function addCompanion(
	companion: Omit<CharacterCompanion, "id">,
	tx: Writer = queuedWriter,
): Promise<string> {
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO characterCompanions
       (id, characterId, contentMonsterId, customName, source,
        currentHp, maxHpOverride, conditions, isActive)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			id,
			companion.characterId,
			companion.contentMonsterId,
			companion.customName,
			companion.source,
			companion.currentHp,
			companion.maxHpOverride,
			JSON.stringify(companion.conditions),
			companion.isActive ? 1 : 0,
		],
	);
	return id;
}

/**
 * Deletes a companion.
 *
 * Side effect: deletes a characterCompanions row.
 *
 * @param id - The row id.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function removeCompanion(id: string): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM characterCompanions WHERE id = ?`, [id]);
}

/**
 * Saves a companion's current HP.
 *
 * Side effect: updates a characterCompanions row.
 *
 * @param id - The row id.
 * @param currentHp - The new current HP.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function updateCompanionHp(
	id: string,
	currentHp: number,
): Promise<void> {
	await queuedWriter.runAsync(
		`UPDATE characterCompanions SET currentHp = ? WHERE id = ?`,
		[currentHp, id],
	);
}

// ─── Transforms ─────────────────────────────────────────────────────────────

/**
 * Reads the forms a character can change into.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the forms.
 */
export async function getCharacterTransforms(
	characterId: string,
): Promise<CharacterTransform[]> {
	const db = getDb();
	return db.getAllAsync<CharacterTransform>(
		`SELECT * FROM characterTransforms WHERE characterId = ?`,
		[characterId],
	);
}

/**
 * Adds a creature a character can transform into.
 *
 * Side effect: inserts a characterTransforms row.
 *
 * @param transform - The transform, without an id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The new row's id.
 * @throws When the insert fails.
 */
export async function addTransform(
	transform: Omit<CharacterTransform, "id">,
	tx: Writer = queuedWriter,
): Promise<string> {
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO characterTransforms (id, characterId, contentMonsterId, source)
     VALUES (?, ?, ?, ?)`,
		[id, transform.characterId, transform.contentMonsterId, transform.source],
	);
	return id;
}

/**
 * Deletes a saved transform.
 *
 * Side effect: deletes a characterTransforms row.
 *
 * @param id - The row id.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function removeTransform(id: string): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM characterTransforms WHERE id = ?`, [id]);
}

// ─── Notes ──────────────────────────────────────────────────────────────────

/**
 * Reads a character's journal notes, parsing their tags.
 *
 * Side effect: reads characterNotes.
 *
 * @param characterId - The character.
 * @returns The notes in sort order.
 */
export async function getCharacterNotes(
	characterId: string,
): Promise<CharacterNote[]> {
	const db = getDb();
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM characterNotes WHERE characterId = ? ORDER BY sortOrder`,
		[characterId],
	);
	return rows.map((r) => {
		const tags = parseJson<unknown>(r.tags, []);
		return {
			id: r.id as string,
			characterId: r.characterId as string,
			title: r.title as string,
			body: r.body as string,
			sortOrder: r.sortOrder as number,
			updatedAt: r.updatedAt as number,
			tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : [],
			pinned: (r.pinned as number | null) === 1,
			noteDate: (r.noteDate as number | null) ?? null,
			sessionNumber: (r.sessionNumber as number | null) ?? null,
		};
	});
}

/**
 * Inserts a journal note, or replaces every field of an existing one.
 *
 * Side effect: writes characterNotes.
 *
 * @param note - The note.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @param updatedAt - When it was last changed (ms); now, unless it's being imported.
 * @returns Resolves when saved.
 */
export async function upsertNote(
	note: Omit<CharacterNote, "updatedAt">,
	tx: Writer = queuedWriter,
	updatedAt: number = Date.now(),
): Promise<void> {
	await tx.runAsync(
		`INSERT INTO characterNotes (id, characterId, title, body, sortOrder, updatedAt, tags, pinned, noteDate, sessionNumber)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body, sortOrder = excluded.sortOrder,
       updatedAt = excluded.updatedAt, tags = excluded.tags, pinned = excluded.pinned,
       noteDate = excluded.noteDate, sessionNumber = excluded.sessionNumber`,
		[
			note.id,
			note.characterId,
			note.title,
			note.body,
			note.sortOrder,
			updatedAt,
			JSON.stringify(note.tags),
			note.pinned ? 1 : 0,
			note.noteDate,
			note.sessionNumber,
		],
	);
}

/**
 * Deletes a journal note.
 *
 * Side effect: deletes a characterNotes row.
 *
 * @param id - The note id.
 * @returns Resolves when deleted.
 */
export async function removeNote(id: string): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM characterNotes WHERE id = ?`, [id]);
}

// ─── Character Settings ─────────────────────────────────────────────────────

/**
 * Reads a character's settings.
 *
 * @param characterId - The character's id.
 * @returns Resolves with the settings.
 */
export async function getCharacterSettings(
	characterId: string,
): Promise<CharacterSettings> {
	const db = getDb();
	const row = await db.getFirstAsync<{ preferences: string }>(
		`SELECT preferences FROM characterSettings WHERE characterId = ?`,
		[characterId],
	);
	return row ? (JSON.parse(row.preferences) as CharacterSettings) : {};
}

/**
 * Saves a character's settings, replacing what was there.
 *
 * Side effect: writes the characterSettings row.
 *
 * @param characterId - The character.
 * @param settings - The settings.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function saveCharacterSettings(
	characterId: string,
	settings: CharacterSettings,
	tx: Writer = queuedWriter,
): Promise<void> {
	await tx.runAsync(
		`INSERT INTO characterSettings (characterId, preferences) VALUES (?, ?)
     ON CONFLICT(characterId) DO UPDATE SET preferences = ?`,
		[characterId, JSON.stringify(settings), JSON.stringify(settings)],
	);
}

// ─── Imports ────────────────────────────────────────────────────────────────

/** The file a character was imported from. */
export interface CharacterImport {
	/** The app that made it ("dragonLedger", "fightClub", "characterCraft"). */
	source: string;
	/** The file's name, or null when there was no file. */
	fileName: string | null;
	/** The original text, so the import can be redone. */
	original: string;
}

/**
 * Keeps the original text an imported character came from.
 *
 * Side effect: inserts a characterImports row.
 *
 * @param characterId - The imported character.
 * @param origin - Its file.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when saved.
 * @throws When the insert fails.
 */
export async function saveCharacterImport(characterId: string, origin: CharacterImport, tx: Writer = queuedWriter): Promise<void> {
	await tx.runAsync(`INSERT INTO characterImports (characterId, source, fileName, original, importedAt) VALUES (?, ?, ?, ?, ?)`, [
		characterId,
		origin.source,
		origin.fileName,
		origin.original,
		Date.now(),
	]);
}

/**
 * Reads the file a character was imported from.
 *
 * Side effect: reads the database.
 *
 * @param characterId - The character.
 * @returns Its file, or null when it wasn't imported.
 * @throws When the read fails.
 */
export async function getCharacterImport(characterId: string): Promise<CharacterImport | null> {
	return getDb().getFirstAsync<CharacterImport>(`SELECT source, fileName, original FROM characterImports WHERE characterId = ?`, [characterId]);
}

/**
 * Lists the characters that were imported (without their files, which can be large).
 *
 * Side effect: reads the database.
 *
 * @returns Their ids.
 * @throws When the read fails.
 */
export async function getImportedCharacterIds(): Promise<string[]> {
	const rows = await getDb().getAllAsync<{ characterId: string }>(`SELECT characterId FROM characterImports`);
	return rows.map((r) => r.characterId);
}

// ─── Money Log ──────────────────────────────────────────────────────────────

/**
 * Reads a character's money log, newest first.
 *
 * Side effect: reads the database.
 *
 * @param characterId - The character.
 * @param limit - Most entries to return.
 * @returns The entries.
 */
export async function getMoneyLog(characterId: string, limit = 100): Promise<MoneyLogEntry[]> {
	const rows = await getDb().getAllAsync<Record<string, unknown>>(
		`SELECT * FROM moneyLog WHERE characterId = ? ORDER BY createdAt DESC LIMIT ?`,
		[characterId, limit],
	);
	return rows.map((r) => ({
		id: r.id as string,
		characterId: r.characterId as string,
		createdAt: r.createdAt as number,
		kind: r.kind as MoneyLogEntry["kind"],
		coins: toPurse(parseJson(r.coins, {})),
		after: toPurse(parseJson(r.after, {})),
		note: (r.note as string | null) ?? null,
	}));
}

/**
 * Adds an entry to a character's money log.
 *
 * Side effect: writes to the database.
 *
 * @param entry - The entry, without id and time.
 * @returns The new entry's id.
 */
export async function addMoneyLogEntry(entry: Omit<MoneyLogEntry, "id" | "createdAt">): Promise<string> {
	const id = generateId();
	await queuedWriter.runAsync(
		`INSERT INTO moneyLog (id, characterId, createdAt, kind, coins, after, note) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		[id, entry.characterId, Date.now(), entry.kind, JSON.stringify(entry.coins), JSON.stringify(entry.after), entry.note],
	);
	return id;
}

// ─── Roll History ───────────────────────────────────────────────────────────

/**
 * Reads a character's latest rolls and changes.
 *
 * @param characterId - The character's id.
 * @param limit - How many at most.
 * @returns Resolves with them, the newest first.
 */
export async function getRollHistory(
	characterId: string,
	limit = 50,
): Promise<RollHistoryEntry[]> {
	const db = getDb();
	// Entries saved in the same millisecond share a createdAt; rowid (SQLite's own row number) puts the later one first.
	const rows = await db.getAllAsync<Record<string, unknown>>(
		`SELECT * FROM rollHistory
     WHERE characterId = ? ORDER BY createdAt DESC, rowid DESC LIMIT ?`,
		[characterId, limit],
	);
	return rows.map((r) => ({
		id: r.id as string,
		characterId: r.characterId as string,
		createdAt: r.createdAt as number,
		rollType: r.rollType as string,
		label: r.label as string,
		components: parseJson(r.components, []),
		grandTotal: (r.grandTotal as number | null) ?? null,
		advantageState: (r.advantageState as "advantage" | "disadvantage" | null) ??
			null,
		rawD20Rolls: parseJson(r.rawD20Rolls, null),
		modifiers: parseJson(r.modifiers, null),
		context: parseJson(r.context, null),
	}));
}

/**
 * Saves a character's state and the Roll history entry that can undo the change, both or neither.
 *
 * Side effects: writes characterState and inserts a rollHistory row, in one transaction.
 *
 * @param id - The character.
 * @param state - The state.
 * @param entry - The entry, without its character.
 * @returns Resolves when saved.
 * @throws When a write fails (nothing is saved).
 */
export async function saveStateWithHistory(id: string, state: CharacterState, entry: Omit<RollHistoryEntry, "id" | "createdAt" | "characterId">): Promise<void> {
	await inTransaction(async (tx) => {
		await saveCharacterState(id, state, tx);
		await addRollHistoryEntry({ ...entry, characterId: id }, tx);
	});
}

/**
 * Adds a Roll history entry, stamped now, and drops the oldest past the limit.
 *
 * Side effect: inserts a rollHistory row and may delete old ones.
 *
 * @param entry - The entry, without its id and time.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns The new row's id.
 * @throws When a write fails.
 */
export async function addRollHistoryEntry(
	entry: Omit<RollHistoryEntry, "id" | "createdAt">,
	tx: Writer = queuedWriter,
): Promise<string> {
	const id = generateId();
	await tx.runAsync(
		`INSERT INTO rollHistory
       (id, characterId, createdAt, rollType, label, components,
        grandTotal, advantageState, rawD20Rolls, modifiers, context)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			id,
			entry.characterId,
			Date.now(),
			entry.rollType,
			entry.label,
			JSON.stringify(entry.components),
			entry.grandTotal,
			entry.advantageState,
			entry.rawD20Rolls ? JSON.stringify(entry.rawD20Rolls) : null,
			// Only the label and amount are history; a breakdown part can also carry the feature it opens.
			entry.modifiers ? JSON.stringify(entry.modifiers.map(({ label, amount }) => ({ label, amount }))) : null,
			entry.context ? JSON.stringify(entry.context) : null,
		],
	);
	await pruneRollHistory(entry.characterId, undefined, tx);
	return id;
}

/**
 * Keeps only a character's newest Roll history entries.
 *
 * Side effect: deletes rollHistory rows.
 *
 * @param characterId - The character.
 * @param limit - How many to keep.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when done.
 * @throws When the delete fails.
 */
async function pruneRollHistory(
	characterId: string,
	limit: number = 1000,
	tx: Writer = queuedWriter,
): Promise<void> {
	await tx.runAsync(
		`DELETE FROM rollHistory
     WHERE characterId = ? AND id NOT IN (
       SELECT id FROM rollHistory WHERE characterId = ?
       ORDER BY createdAt DESC, rowid DESC LIMIT ?
     )`,
		[characterId, characterId, limit],
	);
}

/**
 * Changes what a Roll history entry says was rolled, when advantage is added to a roll or taken off it afterwards.
 *
 * Side effect: updates a rollHistory row.
 *
 * @param id - The row's id.
 * @param roll - The roll as it stands now.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function updateRollHistoryRoll(id: string, roll: Pick<RollHistoryEntry, "components" | "grandTotal" | "advantageState" | "rawD20Rolls" | "context">): Promise<void> {
	await queuedWriter.runAsync(`UPDATE rollHistory SET components = ?, grandTotal = ?, advantageState = ?, rawD20Rolls = ?, context = ? WHERE id = ?`, [
		JSON.stringify(roll.components),
		roll.grandTotal,
		roll.advantageState,
		roll.rawD20Rolls ? JSON.stringify(roll.rawD20Rolls) : null,
		roll.context ? JSON.stringify(roll.context) : null,
		id,
	]);
}

/**
 * Replaces one Roll history entry's context (undoing a level-up corrects what later entries saved).
 *
 * Side effect: updates a rollHistory row.
 *
 * @param id - The row's id.
 * @param context - The new context.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function updateRollHistoryContext(id: string, context: RollHistoryEntry["context"], tx: Writer = queuedWriter): Promise<void> {
	await tx.runAsync(`UPDATE rollHistory SET context = ? WHERE id = ?`, [context ? JSON.stringify(context) : null, id]);
}

/**
 * Deletes one Roll history row (an undone change).
 *
 * Side effect: deletes from rollHistory.
 *
 * @param id - The row's id.
 * @param tx - The open transaction's writer; leave out to write on its own.
 * @returns Resolves when deleted.
 */
export async function deleteRollHistoryEntry(id: string, tx: Writer = queuedWriter): Promise<void> {
	await tx.runAsync(`DELETE FROM rollHistory WHERE id = ?`, [id]);
}

/**
 * Deletes a character's whole Roll history.
 *
 * Side effect: deletes rollHistory rows.
 *
 * @param characterId - The character.
 * @returns Resolves when deleted.
 * @throws When the delete fails.
 */
export async function clearRollHistory(characterId: string): Promise<void> {
	await queuedWriter.runAsync(`DELETE FROM rollHistory WHERE characterId = ?`, [
		characterId,
	]);
}
