import type { AbilityScores, AbilityKey, InventoryEntry, KnownSpellEntry } from "../../types/character";

export interface WizardState {
	name: string;
	raceId: string | null;
	subraceId: string | null;
	classId: string | null;
	subclassId: string | null;
	backgroundId: string | null;
	abilityMethod: "standard" | "pointBuy" | "roll";
	baseAbilityScores: AbilityScores;
	equipment: InventoryEntry[];
	knownSpells: KnownSpellEntry[];
	notes: { title: string; body: string }[];
}

export const DEFAULT_SCORES: AbilityScores = {
	STR: 10,
	DEX: 10,
	CON: 10,
	INT: 10,
	WIS: 10,
	CHA: 10,
};

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export function initialWizardState(): WizardState {
	return {
		name: "",
		raceId: null,
		subraceId: null,
		classId: null,
		subclassId: null,
		backgroundId: null,
		abilityMethod: "standard",
		baseAbilityScores: { ...DEFAULT_SCORES },
		equipment: [],
		knownSpells: [],
		notes: [],
	};
}

export const WIZARD_STEPS = [
	"Race",
	"Class",
	"Ability Scores",
	"Background",
	"Equipment",
	"Spells",
	"Review",
] as const;

export type WizardStepName = (typeof WIZARD_STEPS)[number];
