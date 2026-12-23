/**
 * A small Dragon Ledger export for development builds, so the end-to-end flow
 * can import a character without driving the system file picker. Its ids are
 * SRD 2024 ones, except the Lucky Coin, which no compendium has.
 */

import { buildExportFile, type CharacterBundle } from "../characterExport";
import { EMPTY_COMBAT } from "../../engine/vitals";
import { EMPTY_PURSE } from "../../engine/money";

/** The sample file's name. */
export const SAMPLE_FILE_NAME = "Maestro Import.dragonledger.json";

/**
 * Builds the sample file's text: Maestro Import, a level 2 Fighter carrying a longsword and a Lucky Coin.
 *
 * @returns The JSON text.
 */
export function sampleFileText(): string {
	const fighter = "srd-2024_fighter";
	const bundle: CharacterBundle = {
		character: {
			id: "sample",
			name: "Maestro Import",
			raceId: "srd-2024_dwarf",
			subraceId: null,
			backgroundId: "srd-2024_soldier",
			baseAbilityScores: { STR: 16, DEX: 12, CON: 14, INT: 10, WIS: 13, CHA: 8 },
			portraitUri: null,
			isDraft: false,
			details: {},
			sortOrder: 0,
			classes: [{ id: "sample-class", characterId: "sample", classId: fighter, subclassId: null, level: 2, order: 0 }],
			createdAt: 0,
			updatedAt: 0,
		},
		state: {
			currentHp: 20,
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: [
				{ id: "sample-sword", itemContentId: "srd-2024_longsword", quantity: 1, equipped: true, attuned: false },
				{ id: "sample-coin", itemContentId: "homebrew_lucky-coin", quantity: 1, equipped: false, attuned: false },
			],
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
			money: { ...EMPTY_PURSE, gp: 15 },
			combat: EMPTY_COMBAT,
		},
		features: [],
		hpRolls: [
			{ id: "h1", characterId: "sample", classId: fighter, characterLevel: 1, method: "max", rollValue: 10, conModifierSnapshot: 2 },
			{ id: "h2", characterId: "sample", classId: fighter, characterLevel: 2, method: "average", rollValue: 6, conModifierSnapshot: 2 },
		],
		companions: [],
		transforms: [],
		notes: [],
		settings: {},
	};
	return JSON.stringify(buildExportFile([bundle], 0));
}
