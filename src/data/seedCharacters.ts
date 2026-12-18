import * as charDb from "../db/characterDb";
import type { AbilityScores, CharacterState, InventoryEntry, KnownSpellEntry } from "../types/character";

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
	skillAbilityOverrides: {},
	quickAccessPins: [],
};

interface SeedDef {
	name: string;
	raceId: string;
	backgroundId: string;
	scores: AbilityScores;
	classes: { classId: string; level: number }[];
	hp: number;
	inventory: InventoryEntry[];
	knownSpells: KnownSpellEntry[];
	spellSlots: Record<string, { current: number; max: number }>;
	classResources: Record<string, { current: number; max: number }>;
}

const SEEDS: SeedDef[] = [
	{
		name: "Elara Brightleaf",
		raceId: "srd_elf",
		backgroundId: "srd_sage",
		scores: { STR: 8, DEX: 14, CON: 13, INT: 16, WIS: 12, CHA: 10 },
		classes: [{ classId: "srd_wizard", level: 2 }],
		hp: 14,
		inventory: [
			{ id: "seed-inv-1", itemContentId: "srd_quarterstaff", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-2", itemContentId: "srd_component-pouch", quantity: 1, equipped: true, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd_fire-bolt", isPrepared: true, source: "class", sourceClassId: "srd_wizard", usesSlot: false },
			{ contentId: "srd_mage-hand", isPrepared: true, source: "class", sourceClassId: "srd_wizard", usesSlot: false },
			{ contentId: "srd_shield", isPrepared: true, source: "class", sourceClassId: "srd_wizard", usesSlot: true },
			{ contentId: "srd_magic-missile", isPrepared: true, source: "class", sourceClassId: "srd_wizard", usesSlot: true },
			{ contentId: "srd_detect-magic", isPrepared: true, source: "class", sourceClassId: "srd_wizard", usesSlot: true },
		],
		spellSlots: { "1": { current: 3, max: 3 } },
		classResources: { arcaneRecovery: { current: 1, max: 1 } },
	},
	{
		name: "Borin Stonehammer",
		raceId: "srd_dwarf",
		backgroundId: "srd_soldier",
		scores: { STR: 16, DEX: 12, CON: 16, INT: 8, WIS: 13, CHA: 10 },
		classes: [{ classId: "srd_fighter", level: 8 }],
		hp: 76,
		inventory: [
			{ id: "seed-inv-3", itemContentId: "srd_longsword", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-4", itemContentId: "srd_chain-mail", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-5", itemContentId: "srd_shield", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-6", itemContentId: "srd_handaxe", quantity: 2, equipped: false, attuned: false },
		],
		knownSpells: [],
		spellSlots: {},
		classResources: {
			actionSurge: { current: 1, max: 1 },
			secondWind: { current: 1, max: 1 },
		},
	},
	{
		name: "Lyra Shadowmere",
		raceId: "srd_half-elf",
		backgroundId: "srd_criminal",
		scores: { STR: 10, DEX: 16, CON: 12, INT: 13, WIS: 8, CHA: 16 },
		classes: [
			{ classId: "srd_rogue", level: 5 },
			{ classId: "srd_warlock", level: 3 },
		],
		hp: 52,
		inventory: [
			{ id: "seed-inv-7", itemContentId: "srd_rapier", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-8", itemContentId: "srd_leather-armor", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-9", itemContentId: "srd_dagger", quantity: 2, equipped: true, attuned: false },
			{ id: "seed-inv-10", itemContentId: "srd_thieves-tools", quantity: 1, equipped: false, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd_eldritch-blast", isPrepared: true, source: "class", sourceClassId: "srd_warlock", usesSlot: false },
			{ contentId: "srd_hex", isPrepared: true, source: "class", sourceClassId: "srd_warlock", usesSlot: true },
			{ contentId: "srd_misty-step", isPrepared: true, source: "class", sourceClassId: "srd_warlock", usesSlot: true },
		],
		spellSlots: { pact: { current: 2, max: 2 } },
		classResources: { sneakAttack: { current: 1, max: 1 } },
	},
	{
		name: "Theron Dawnforge",
		raceId: "srd_human",
		backgroundId: "srd_acolyte",
		scores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 15, CHA: 13 },
		classes: [{ classId: "srd_paladin", level: 17 }],
		hp: 148,
		inventory: [
			{ id: "seed-inv-11", itemContentId: "srd_greatsword", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-12", itemContentId: "srd_plate-armor", quantity: 1, equipped: true, attuned: false },
			{ id: "seed-inv-13", itemContentId: "srd_holy-symbol", quantity: 1, equipped: true, attuned: false },
		],
		knownSpells: [
			{ contentId: "srd_cure-wounds", isPrepared: true, source: "class", sourceClassId: "srd_paladin", usesSlot: true },
			{ contentId: "srd_bless", isPrepared: true, source: "class", sourceClassId: "srd_paladin", usesSlot: true },
			{ contentId: "srd_revivify", isPrepared: true, source: "class", sourceClassId: "srd_paladin", usesSlot: true },
			{ contentId: "srd_banishment", isPrepared: true, source: "class", sourceClassId: "srd_paladin", usesSlot: true },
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
	},
];

export async function seedCharactersIfEmpty(): Promise<void> {
	const existing = await charDb.getAllCharacters();
	if (existing.length > 0) return;

	for (const seed of SEEDS) {
		const character = await charDb.createCharacter({
			name: seed.name,
			baseAbilityScores: seed.scores,
			raceId: seed.raceId,
			backgroundId: seed.backgroundId,
		});

		for (let i = 0; i < seed.classes.length; i++) {
			const cls = seed.classes[i];
			await charDb.upsertCharacterClass(character.id, cls.classId, cls.level, i);
		}

		const state: CharacterState = {
			...DEFAULT_STATE,
			currentHp: seed.hp,
			inventory: seed.inventory,
			knownSpells: seed.knownSpells,
			spellSlots: seed.spellSlots,
			classResources: seed.classResources,
		};
		await charDb.saveCharacterState(character.id, state);
	}
}
