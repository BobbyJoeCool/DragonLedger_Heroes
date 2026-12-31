/**
 * Sample characters added to a new install, so Home is not empty and the app
 * can be tried straight away. Their race, background and class ids refer to
 * the imported 2024 SRD content (keys like "srd-2024_elf"), so they are seeded
 * after that content is imported.
 */

import * as charDb from "../db/characterDb";
import type { AbilityScores, CharacterHpRoll, CharacterState, InventoryEntry, KnownSpellEntry, Purse } from "../types/character";
import { newId } from "../utils/uuid";
import { EMPTY_COMBAT } from "../engine/vitals";
import { EMPTY_PURSE } from "../engine/money";
import { abilityModifier } from "../engine/abilities";

const DEFAULT_STATE: CharacterState = {
	currentHp: 0,
	tempHp: 0,
	exhaustionLevel: 0,
	inventory: [],
	spellSlots: {},
	knownSpells: [],
	classResources: {},
	conditions: [],
	loadouts: [],
	deathSaveSuccesses: 0,
	deathSaveFailures: 0,
	inCombat: false,
	activeTransformId: null,
	transformTempHp: null,
	skillEntries: [],
	quickAccessPins: [],
	hitDiceUsed: {},
	inspiration: false,
	maxHpOverride: null,
	numberOverrides: {},
	activeSpells: [],
	money: EMPTY_PURSE,
	combat: EMPTY_COMBAT,
};

/** One sample character's definition. */
export interface SeedDef {
	name: string;
	raceId: string;
	backgroundId: string;
	scores: AbilityScores;
	classes: { classId: string; level: number }[];
	inventory: InventoryEntry[];
	knownSpells: KnownSpellEntry[];
	spellSlots: Record<string, { current: number; max: number }>;
	classResources: Record<string, { current: number; max: number }>;
	/** Starting coins. */
	money: Purse;
}

/** Hit die size of each class the samples use. */
const SAMPLE_HIT_DIE: Record<string, number> = {
	"srd-2024_wizard": 6,
	"srd-2024_rogue": 8,
	"srd-2024_warlock": 8,
	"srd-2024_fighter": 10,
	"srd-2024_paladin": 10,
};

/**
 * Builds a sample character's hit point rolls, class by class in order: the
 * maximum of the hit die at character level 1, the fixed average
 * (half the die + 1) after that, each with the CON modifier. Maximum HP is
 * derived from these rolls, so a sample without them would have 1 max HP.
 *
 * @param seed - The sample character.
 * @returns One roll per character level, without the character id.
 * @throws Error when a class has no known hit die.
 */
export function sampleHpRolls(seed: SeedDef): Omit<CharacterHpRoll, "id" | "characterId">[] {
	const con = abilityModifier(seed.scores.CON);
	const rolls: Omit<CharacterHpRoll, "id" | "characterId">[] = [];
	for (const cls of seed.classes) {
		const die = SAMPLE_HIT_DIE[cls.classId];
		if (!die) throw new Error(`No hit die for sample class ${cls.classId}`);
		for (let i = 0; i < cls.level; i++) {
			const characterLevel = rolls.length + 1;
			const first = characterLevel === 1;
			rolls.push({
				classId: cls.classId,
				characterLevel,
				method: first ? "max" : "average",
				rollValue: first ? die : die / 2 + 1,
				conModifierSnapshot: con,
			});
		}
	}
	return rolls;
}

/**
 * The samples to add to a new install: all of them in development builds,
 * only the first (Elara) in release builds, so a free install still has room
 * for the player's own characters under the free-tier limit.
 *
 * @param dev - Whether this is a development build.
 * @returns The samples to seed.
 */
export function samplesFor(dev: boolean): SeedDef[] {
	return dev ? SEEDS : SEEDS.slice(0, 1);
}

/** The sample characters. Exported for tests. */
export const SEEDS: SeedDef[] = [
	{
		name: "Elara Brightleaf",
		raceId: "srd-2024_elf",
		backgroundId: "srd-2024_sage",
		scores: { STR: 8, DEX: 14, CON: 13, INT: 16, WIS: 12, CHA: 10 },
		classes: [{ classId: "srd-2024_wizard", level: 2 }],
		inventory: [
			{ id: "seed-inv-1", itemContentId: "srd-2024_quarterstaff", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-2", itemContentId: "srd-2024_component-pouch", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-14", itemContentId: "srd-2024_backpack", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-15", itemContentId: "srd-2024_rations", quantity: 5, equipped: false, attuned: false, containerId: "seed-inv-14" },
			{ id: "seed-inv-16", itemContentId: "srd-2024_bedroll", quantity: 1, equipped: false, attuned: false, containerId: "seed-inv-14" },
			{ id: "seed-inv-17", itemContentId: "srd-2024_potion-of-healing", quantity: 2, equipped: false, attuned: false },
			{ id: "seed-inv-18", itemContentId: "srd-2024_torch", quantity: 5, equipped: false, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd-2024_fire-bolt", isPrepared: true, source: "class", sourceClassId: "srd-2024_wizard", usesSlot: false },
			{ contentId: "srd-2024_mage-hand", isPrepared: true, source: "class", sourceClassId: "srd-2024_wizard", usesSlot: false },
			{ contentId: "srd-2024_shield", isPrepared: true, source: "class", sourceClassId: "srd-2024_wizard", usesSlot: true },
			{ contentId: "srd-2024_magic-missile", isPrepared: true, source: "class", sourceClassId: "srd-2024_wizard", usesSlot: true },
			{ contentId: "srd-2024_detect-magic", isPrepared: true, source: "class", sourceClassId: "srd-2024_wizard", usesSlot: true },
		],
		spellSlots: { "1": { current: 3, max: 3 } },
		classResources: { arcaneRecovery: { current: 1, max: 1 } },
		money: { pp: 1, gp: 15, ep: 0, sp: 3, cp: 8 },
	},
	{
		name: "Borin Stonehammer",
		raceId: "srd-2024_dwarf",
		backgroundId: "srd-2024_soldier",
		scores: { STR: 16, DEX: 12, CON: 16, INT: 8, WIS: 13, CHA: 10 },
		classes: [{ classId: "srd-2024_fighter", level: 8 }],
		inventory: [
			{ id: "seed-inv-3", itemContentId: "srd-2024_longsword", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-4", itemContentId: "srd-2024_chain-mail", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-5", itemContentId: "srd-2024_shield", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-6", itemContentId: "srd-2024_handaxe", quantity: 2, equipped: false, attuned: false },
		],
		knownSpells: [],
		spellSlots: {},
		classResources: {
			actionSurge: { current: 1, max: 1 },
			secondWind: { current: 1, max: 1 },
		},
		money: { pp: 0, gp: 42, ep: 0, sp: 6, cp: 0 },
	},
	{
		name: "Lyra Shadowmere",
		raceId: "srd-2024_tiefling",
		backgroundId: "srd-2024_criminal",
		scores: { STR: 10, DEX: 16, CON: 12, INT: 13, WIS: 8, CHA: 16 },
		classes: [
			{ classId: "srd-2024_rogue", level: 5 },
			{ classId: "srd-2024_warlock", level: 3 },
		],
		inventory: [
			{ id: "seed-inv-7", itemContentId: "srd-2024_rapier", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-8", itemContentId: "srd-2024_leather-armor", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-9", itemContentId: "srd-2024_dagger", quantity: 2, equipped: true, attuned: false },
			{ id: "seed-inv-10", itemContentId: "srd-2024_thieves-tools", quantity: 1, equipped: false, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd-2024_eldritch-blast", isPrepared: true, source: "class", sourceClassId: "srd-2024_warlock", usesSlot: false },
			{ contentId: "srd-2024_hex", isPrepared: true, source: "class", sourceClassId: "srd-2024_warlock", usesSlot: true },
			{ contentId: "srd-2024_misty-step", isPrepared: true, source: "class", sourceClassId: "srd-2024_warlock", usesSlot: true },
		],
		spellSlots: { pact: { current: 2, max: 2 } },
		classResources: { sneakAttack: { current: 1, max: 1 } },
		money: { pp: 0, gp: 23, ep: 0, sp: 14, cp: 31 },
	},
	{
		name: "Theron Dawnforge",
		raceId: "srd-2024_human",
		backgroundId: "srd-2024_acolyte",
		scores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 15, CHA: 13 },
		classes: [{ classId: "srd-2024_paladin", level: 17 }],
		inventory: [
			{ id: "seed-inv-11", itemContentId: "srd-2024_greatsword", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-12", itemContentId: "srd-2024_plate-armor", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-13", itemContentId: "srd-2024_holy-symbol-emblem", quantity: 1, equipped: true, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd-2024_cure-wounds", isPrepared: true, source: "class", sourceClassId: "srd-2024_paladin", usesSlot: true },
			{ contentId: "srd-2024_bless", isPrepared: true, source: "class", sourceClassId: "srd-2024_paladin", usesSlot: true },
			{ contentId: "srd-2024_revivify", isPrepared: true, source: "class", sourceClassId: "srd-2024_paladin", usesSlot: true },
			{ contentId: "srd-2024_banishment", isPrepared: true, source: "class", sourceClassId: "srd-2024_paladin", usesSlot: true },
		],
		spellSlots: {
			"1": { current: 4, max: 4 },
			"2": { current: 3, max: 3 },
			"3": { current: 3, max: 3 },
			"4": { current: 3, max: 3 },
			"5": { current: 1, max: 1 },
		},
		classResources: {
			layOnHands: { current: 85, max: 85 },
			divineSense: { current: 4, max: 4 },
			channelDivinity: { current: 1, max: 1 },
		},
		money: { pp: 6, gp: 7, ep: 0, sp: 3, cp: 8 },
	},
];

/**
 * Adds the sample characters when there are no characters at all: all four
 * in development builds, only Elara in release builds (see samplesFor), each
 * with HP rolls for its levels, at full health, and marked complete.
 *
 * Side effect: writes characters, their classes, HP rolls and state to the database,
 * and marks each one complete (not a draft).
 *
 * @param onIds - Called with the samples' ids before any of them is saved.
 * @returns True when it added them, false when there were characters already.
 * @throws When a write fails, e.g. a foreign key to content not yet imported.
 */
export async function seedCharactersIfEmpty(onIds: (ids: string[]) => void = () => {}): Promise<boolean> {
	const existing = await charDb.getAllCharacters();
	if (existing.length > 0) return false;

	const samples = samplesFor(__DEV__).map((seed) => ({ seed, id: newId() }));
	onIds(samples.map((s) => s.id));
	for (const { seed, id } of samples) {
		const character = await charDb.createCharacter(
			{
				name: seed.name,
				baseAbilityScores: seed.scores,
				raceId: seed.raceId,
				backgroundId: seed.backgroundId,
			},
			null,
			id,
		);

		for (let i = 0; i < seed.classes.length; i++) {
			const cls = seed.classes[i];
			await charDb.upsertCharacterClass(character.id, cls.classId, cls.level, i);
		}

		const hpRolls = sampleHpRolls(seed);
		for (const roll of hpRolls) {
			await charDb.addHpRoll({ ...roll, characterId: character.id });
		}

		const state: CharacterState = {
			...DEFAULT_STATE,
			// Start at full health: the maximum the rolls give (no sample has max HP features).
			currentHp: hpRolls.reduce((sum, r) => sum + r.rollValue + r.conModifierSnapshot, 0),
			inventory: seed.inventory,
			knownSpells: seed.knownSpells,
			spellSlots: seed.spellSlots,
			classResources: seed.classResources,
			money: seed.money,
		};
		await charDb.saveCharacterState(character.id, state);
		// Characters start as drafts (for the wizard); samples are complete, so Home opens their sheet.
		await charDb.updateCharacterIdentity(character.id, { isDraft: false });
	}
	return true;
}
