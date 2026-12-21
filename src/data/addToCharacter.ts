/**
 * Adds a Compendium entry to any character, open or not (docs/UI_DESIGN.md,
 * "Compendium tab": Add to [character] ▾): a spell to one of their spell
 * sources, an item to their inventory (loose), or a feat to their features.
 *
 * The open character is changed through its store, so its sheet updates;
 * any other character is read from and written to the database directly.
 * Additions to one character run one at a time, so a quick second tap reads
 * what the first saved instead of overwriting it.
 */

import * as charDb from "../db/characterDb";
import { getAll, getByIds, getById } from "../db/contentDb";
import { effectiveScoresFor, useCharacterStore } from "../store/characterStore";
import { useSettingsStore } from "../store/settingsStore";
import { addSpell, isKnownIn, SPELLCASTING_ABILITY } from "../engine/spellbook";
import { addItem, canCarry, carriedWeight, carryingLimits, isPack, unpackPack } from "../engine/inventory";
import { jsonList } from "../engine/compendium";
import type { CharacterState, InventoryEntry } from "../types/character";
import type { ContentClass, ContentFeature, ContentItem, ContentRace, ContentSpell } from "../types/content";

/** The last addition queued for each character, by id. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Runs a read-change-save for a character after any addition already
 * running for them.
 *
 * @param characterId - The character.
 * @param work - The addition.
 * @returns What `work` returns.
 * @throws What `work` throws (later additions still run).
 */
export function oneAtATime<T>(characterId: string, work: () => Promise<T>): Promise<T> {
	const before = queues.get(characterId) ?? Promise.resolve();
	const run = before.catch(() => undefined).then(work);
	const settled = run.catch(() => undefined);
	queues.set(characterId, settled);
	void settled.then(() => {
		if (queues.get(characterId) === settled) queues.delete(characterId);
	});
	return run;
}

/** Somewhere a spell can be added: a spellcasting class, or the species (free casts). */
export interface SpellTarget {
	/** The class id, or "species". */
	id: string;
	kind: "class" | "species";
	/** "Wizard", or the species name. */
	name: string;
}

/**
 * The part of a class id after its source prefix, lower case ("srd-2024_wizard" → "wizard").
 *
 * @param classId - Class content id.
 * @returns The key.
 */
function classKey(classId: string): string {
	return classId.replace(/^.*?_/, "").toLowerCase();
}

/**
 * Where a character can add a spell: each spellcasting class, in class order,
 * then the species (spells cast with free casts).
 *
 * Side effect: reads the database.
 *
 * @param characterId - The character.
 * @returns The targets (the species always comes last).
 */
export async function spellTargetsFor(characterId: string): Promise<SpellTarget[]> {
	const [character, classes] = await Promise.all([charDb.getCharacter(characterId), charDb.getCharacterClasses(characterId)]);
	const rows = await getByIds<ContentClass>(
		"contentClasses",
		classes.map((c) => c.classId),
	);
	const byId = new Map(rows.map((r) => [r.id, r]));
	const out: SpellTarget[] = [];
	for (const c of [...classes].sort((a, b) => a.order - b.order)) {
		const row = byId.get(c.classId);
		if (!row) continue;
		const casts = !!SPELLCASTING_ABILITY[classKey(c.classId)] || (!!row.casterType && row.casterType !== "NONE");
		if (casts) out.push({ id: c.classId, kind: "class", name: row.name });
	}
	const race = character.raceId ? await getById<ContentRace>("contentRaces", character.raceId).catch(() => null) : null;
	out.push({ id: "species", kind: "species", name: race?.name ?? "Species" });
	return out;
}

/**
 * Reads a character's state: the store's copy for the open character, else the database's.
 *
 * Side effect: reads the database for a character that isn't open.
 *
 * @param characterId - The character.
 * @returns The state.
 * @throws When the character has no state row.
 */
async function stateOf(characterId: string): Promise<CharacterState> {
	const store = useCharacterStore.getState();
	if (store.activeCharacterId === characterId && store.activeState) return store.activeState;
	return charDb.getCharacterState(characterId);
}

/**
 * Saves a character's state, through the store for the open character, and
 * refreshes Home's list (its Last updated time). A failed refresh doesn't fail
 * the save, so a saved addition isn't reported as failed and retried.
 *
 * Side effects: writes characterState and characters.updatedAt; reloads the character list.
 *
 * @param characterId - The character.
 * @param state - The new state.
 * @returns Resolves when saved.
 */
async function saveStateOf(characterId: string, state: CharacterState): Promise<void> {
	const store = useCharacterStore.getState();
	if (store.activeCharacterId === characterId) await store.saveState(state);
	else await charDb.saveCharacterState(characterId, state);
	await refreshHome();
}

/**
 * Reloads Home's character list, ignoring a failure: what was saved is saved,
 * and Home reloads again the next time it's shown.
 *
 * Side effect: reads the character list into the store.
 *
 * @returns Resolves when done, whether or not the reload worked.
 */
async function refreshHome(): Promise<void> {
	try {
		await useCharacterStore.getState().loadCharacterList();
	} catch {
		// Not fatal.
	}
}

/**
 * Adds a spell to one of a character's spell sources.
 *
 * Side effects: writes the character's known spells (unless it's already there).
 *
 * @param characterId - The character.
 * @param characterName - Their name, for the message.
 * @param spell - The spell.
 * @param target - The class or species to add it to.
 * @returns A message saying what happened.
 * @throws When reading or saving fails.
 */
export function addSpellTo(characterId: string, characterName: string, spell: ContentSpell, target: SpellTarget): Promise<string> {
	return oneAtATime(characterId, async () => {
		const state = await stateOf(characterId);
		const where = target.kind === "species" ? `${characterName}'s species spells` : `${characterName}'s ${target.name} spells`;
		if (isKnownIn(state.knownSpells, spell.id, target)) return `${spell.name} is already in ${where}.`;
		await saveStateOf(characterId, {
			...state,
			knownSpells: addSpell(state.knownSpells, spell, target),
		});
		return `Added ${spell.name} to ${where}.`;
	});
}

/**
 * Why adding to a character's inventory would break the over-capacity rule:
 * the new load past their drag limit, from their effective Strength and size.
 *
 * Side effects: reads the character, their classes, features, settings and species.
 *
 * @param characterId - The character.
 * @param characterName - Their name, for the message.
 * @param before - Their state before the addition.
 * @param inventory - Their inventory after it.
 * @param items - Every item by id.
 * @returns The message, or null when it's fine (or the rule is off).
 */
async function dragLimitBlockFor(
	characterId: string,
	characterName: string,
	before: CharacterState,
	inventory: InventoryEntry[],
	items: Record<string, ContentItem>,
): Promise<string | null> {
	const settings = useSettingsStore.getState().settings;
	if (settings && settings.overCapacityRule === false) return null;
	const store = useCharacterStore.getState();
	const [character, classes, features, charSettings] = await Promise.all([
		charDb.getCharacter(characterId),
		charDb.getCharacterClasses(characterId),
		charDb.getCharacterFeatures(characterId),
		charDb.getCharacterSettings(characterId),
	]);
	const scores =
		store.activeCharacterId === characterId && store.effectiveScores
			? store.effectiveScores
			: effectiveScoresFor(character, classes, features, charSettings);
	const race = character.raceId ? await getById<ContentRace>("contentRaces", character.raceId).catch(() => null) : null;
	const purse = settings?.trackCoinWeight ? before.money : undefined;
	const limits = carryingLimits(scores.STR, race?.size ?? null);
	const now = carriedWeight(before.inventory, items, purse);
	const adding = carriedWeight(inventory, items, purse) - now;
	if (canCarry(now, adding, limits, true)) return null;
	return `Too heavy: that would take ${characterName} past their ${limits.drag} lb drag limit.`;
}

/**
 * Adds one of an item to a character's inventory, loose. A pack is unpacked
 * into its items. With the over-capacity rule on, an addition past the drag
 * limit is refused. Everything is read before the character's state, so the
 * state is saved straight after it's read.
 *
 * Side effects: reads contentItems and the character; writes the character's inventory.
 *
 * @param characterId - The character.
 * @param characterName - Their name, for the message.
 * @param item - The item.
 * @returns A message saying what happened.
 * @throws When reading or saving fails.
 */
export function addItemTo(characterId: string, characterName: string, item: ContentItem): Promise<string> {
	return oneAtATime(characterId, async () => {
		const all = await getAll<ContentItem>("contentItems");
		const byId: Record<string, ContentItem> = {};
		for (const i of all) byId[i.id] = i;
		const state = await stateOf(characterId);
		let note = "";
		let inventory = state.inventory;
		if (isPack(item)) {
			const r = unpackPack(inventory, item, all, null);
			inventory = r.inventory;
			if (r.missing.length) note = ` Not found: ${[...new Set(r.missing)].join(", ")}.`;
		} else {
			inventory = addItem(inventory, item.id, 1, null);
		}
		const heavy = await dragLimitBlockFor(characterId, characterName, state, inventory, byId);
		if (heavy) return heavy;
		// Save onto the latest state: the drag check above awaited reads.
		const latest = await stateOf(characterId);
		if (latest.inventory !== state.inventory && JSON.stringify(latest.inventory) !== JSON.stringify(state.inventory)) {
			return `${characterName}'s inventory changed while adding ${item.name}. Try again.`;
		}
		await saveStateOf(characterId, { ...latest, inventory });
		return `Added ${item.name} to ${characterName}'s inventory.${note}`;
	});
}

/**
 * The text saved with a feat: its description, then each benefit.
 *
 * @param feat - The feat row.
 * @returns The text, or null when there is none.
 */
export function featText(feat: Pick<ContentFeature, "description"> & { mechanicalEffects: unknown }): string | null {
	const benefits = typeof feat.mechanicalEffects === "string" ? jsonList(feat.mechanicalEffects) : [];
	const text = [feat.description?.trim(), ...benefits.map((b) => b.trim())].filter(Boolean).join("\n\n");
	return text || null;
}

/**
 * Adds a feat to a character's features (Notes → Background & feats).
 *
 * Side effects: inserts a characterFeatures row; reloads the open character; refreshes Home's list.
 *
 * @param characterId - The character.
 * @param characterName - Their name, for the message.
 * @param feat - The feat row (raw: its benefits are JSON text).
 * @returns A message saying what happened.
 * @throws When reading or saving fails.
 */
export function addFeatTo(characterId: string, characterName: string, feat: ContentFeature): Promise<string> {
	return oneAtATime(characterId, async () => {
		const [features, classes] = await Promise.all([charDb.getCharacterFeatures(characterId), charDb.getCharacterClasses(characterId)]);
		if (features.some((f) => f.sourceContentId === feat.id)) return `${characterName} already has ${feat.name}.`;
		const text = featText(feat);
		const level = classes.reduce((sum, c) => sum + c.level, 0);
		const row = {
			characterId,
			grantSource: "feat" as const,
			sourceContentId: feat.id,
			grantedById: null,
			grantedAtLevel: level || null,
			isAutomatic: false,
			chosenOptions: null,
			mechanicalEffectsOverride: null,
			snapshot: { name: feat.name, text, mechanicalEffects: null },
			name: feat.name,
			description: text,
		};
		const store = useCharacterStore.getState();
		if (store.activeCharacterId === characterId) await store.addFeature(row);
		else await charDb.addCharacterFeature(row);
		await refreshHome();
		return `Added ${feat.name} to ${characterName}'s feats.`;
	});
}
