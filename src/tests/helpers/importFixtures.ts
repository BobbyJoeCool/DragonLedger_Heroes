/** Characters, a compendium and export files for the Import tests. */

import { buildExportFile, type CharacterBundle } from "../../data/characterExport";
import type { Catalog } from "../../data/import/types";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { CharacterState } from "../../types/character";

/** Ids shaped like the app's own (UUIDs). */
export const OLD = {
	character: "11111111-1111-4111-8111-111111111111",
	feature: "22222222-2222-4222-8222-222222222222",
	form: "33333333-3333-4333-8333-333333333333",
	note: "44444444-4444-4444-8444-444444444444",
};

/** A small compendium. */
export const CATALOG: Catalog = {
	class: [{ id: "srd_paladin", name: "Paladin", hitDie: 10 }, { id: "srd_wizard", name: "Wizard", hitDie: 6 }],
	subclass: [{ id: "srd_devotion", name: "Oath of Devotion", classId: "srd_paladin" }, { id: "srd_evoker", name: "Evoker", classId: "srd_wizard" }],
	species: [{ id: "srd_dwarf", name: "Dwarf" }, { id: "srd_elf", name: "Elf" }],
	background: [{ id: "srd_soldier", name: "Soldier" }],
	spell: [{ id: "srd_bless", name: "Bless" }, { id: "srd_shield", name: "Shield" }],
	item: [{ id: "srd_explorers-pack", name: "Explorer’s Pack" }, { id: "srd_rope", name: "Rope" }, { id: "srd_backpack", name: "Backpack", container: true }, { id: "srd_lyre", name: "Lyre", tool: true }],
	condition: [{ id: "srd_prone", name: "Prone" }],
	creature: [{ id: "srd_owl", name: "Owl" }],
};

/**
 * Builds a play state.
 *
 * @param fields - Fields that differ from a fresh character's.
 * @returns The state.
 */
export function state(fields: Partial<CharacterState> = {}): CharacterState {
	return {
		currentHp: 12,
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
		money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
		combat: EMPTY_COMBAT,
		...fields,
	};
}

/**
 * Builds a level 1 Dwarf Soldier Paladin whose content all exists in {@link CATALOG}.
 *
 * @param fields - Parts that differ.
 * @param character - Identity fields that differ.
 * @returns The bundle.
 */
export function bundle(fields: Partial<CharacterBundle> = {}, character: Partial<CharacterBundle["character"]> = {}): CharacterBundle {
	return {
		character: {
			id: OLD.character,
			name: "Drake",
			raceId: "srd_dwarf",
			subraceId: null,
			backgroundId: "srd_soldier",
			baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 15 },
			portraitUri: null,
			isDraft: false,
			details: {},
			sortOrder: 0,
			classes: [{ id: "c", characterId: OLD.character, classId: "srd_paladin", subclassId: null, level: 1, order: 0 }],
			createdAt: 1,
			updatedAt: 2,
			...character,
		},
		state: state(),
		features: [],
		hpRolls: [{ id: "h", characterId: OLD.character, classId: "srd_paladin", characterLevel: 1, method: "max", rollValue: 10, conModifierSnapshot: 2 }],
		companions: [],
		transforms: [],
		notes: [],
		settings: {},
		...fields,
	};
}

/**
 * An export file's text.
 *
 * @param bundles - Its characters.
 * @returns The JSON.
 */
export function fileText(...bundles: CharacterBundle[]): string {
	return JSON.stringify(buildExportFile(bundles, 1000));
}
