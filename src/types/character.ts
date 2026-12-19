/**
 * Core character types shared across the engine, store, and DB layers.
 *
 * Design authority: Consolidated Design Reference §2
 */

import type { AbilityKey, MechanicalEffect } from "./mechanicalEffects";

export { AbilityKey };

/** All 13 damage types in D&D 5e 2024. Design session confirmed no 14th. */
export enum DamageType {
	Acid = "acid",
	Bludgeoning = "bludgeoning",
	Cold = "cold",
	Fire = "fire",
	Force = "force",
	Lightning = "lightning",
	Necrotic = "necrotic",
	Piercing = "piercing",
	Poison = "poison",
	Psychic = "psychic",
	Radiant = "radiant",
	Slashing = "slashing",
	Thunder = "thunder",
}

export const ABILITY_KEYS: AbilityKey[] = [
	"STR",
	"DEX",
	"CON",
	"INT",
	"WIS",
	"CHA",
];

/** Developer decided to add Full rest type for the 3-tier recovery system. */
export enum RestType {
	Short = "short",
	Long = "long",
	Full = "full",
}

export enum ActionEconomy {
	Action = "action",
	Bonus = "bonus",
	Reaction = "reaction",
	Free = "free",
}

export enum MovementType {
	Walk = "walk",
	Swim = "swim",
	Climb = "climb",
	Fly = "fly",
	Burrow = "burrow",
}

// ─── JSON field shapes (stored in characterState columns) ───────────────────

export interface InventoryEntry {
	id: string;
	itemContentId: string;
	quantity: number;
	equipped: boolean;
	attuned: boolean;
	customName?: string;
	charges?: { current: number; max: number };
	isTrackedResource?: boolean;
	containerId?: string;
}

export interface KnownSpellEntry {
	contentId: string;
	isPrepared: boolean;
	source: "class" | "racial";
	sourceClassId?: string;
	usesSlot: boolean;
}

export interface ConditionEntry {
	conditionContentId: string;
	source?: string;
	notes?: string;
	duration?: {
		amount: number;
		unit: "rounds" | "minutes" | "hours" | "until_removed";
	};
}

export interface SpellSlotLevel {
	current: number;
	max: number;
}

export interface ClassResourcePool {
	current: number;
	max: number;
}

export interface Loadout {
	id: string;
	name: string;
	equippedItemIds: string[];
}

export interface RollComponent {
	label: string;
	formula: string;
	rolls: number[];
	subtotal: number;
}

export interface RollModifier {
	label: string;
	amount: number;
}

// ─── DB-layer types ─────────────────────────────────────────────────────────

export type AbilityScores = Record<AbilityKey, number>;

export interface CharacterClass {
	id: string;
	characterId: string;
	classId: string;
	subclassId: string | null;
	level: number;
	order: number;
}

export interface Character {
	id: string;
	name: string;
	raceId: string | null;
	subraceId: string | null;
	backgroundId: string | null;
	baseAbilityScores: AbilityScores;
	portraitUri: string | null;
	isDraft: boolean;
	classes: CharacterClass[];
	createdAt: number;
	updatedAt: number;
}

export interface CharacterState {
	currentHp: number;
	tempHp: number;
	exhaustionLevel: number;
	inventory: InventoryEntry[];
	spellSlots: Record<string, SpellSlotLevel>;
	knownSpells: KnownSpellEntry[];
	classResources: Record<string, ClassResourcePool>;
	conditions: ConditionEntry[];
	loadouts: Loadout[];
	deathSaveSuccesses: number;
	deathSaveFailures: number;
	inCombat: boolean;
	activeTransformId: string | null;
	transformTempHp: number | null;
	skillAbilityOverrides: Record<string, AbilityKey>;
	quickAccessPins: QuickAccessPin[];
	/** Hit dice spent since they were last regained, keyed by die ("d10" → 2). */
	hitDiceUsed: Record<string, number>;
	/** Heroic Inspiration is held. */
	inspiration: boolean;
	/** A maximum HP set by hand, replacing the computed one; null when unset. */
	maxHpOverride: number | null;
}

export interface QuickAccessPin {
	id: string;
	pinType: "spell" | "item" | "feature" | "action" | "custom";
	referenceId: string;
	label: string;
	subtitle: string | null;
}

export interface CharacterFeature {
	id: string;
	characterId: string;
	grantSource: "race" | "class" | "background" | "feat" | "manual";
	sourceContentId: string | null;
	grantedById: string | null;
	grantedAtLevel: number | null;
	isAutomatic: boolean;
	chosenOptions: unknown | null;
	mechanicalEffectsOverride: MechanicalEffect[] | null;
	snapshot: FeatureSnapshot | null;
	name: string;
	description: string | null;
}

export interface FeatureSnapshot {
	name: string;
	text: string | null;
	mechanicalEffects: MechanicalEffect[] | null;
}

export interface CharacterHpRoll {
	id: string;
	characterId: string;
	classId: string;
	characterLevel: number;
	method: "max" | "rolled" | "average" | "reroll";
	rollValue: number;
	conModifierSnapshot: number;
}

export interface CharacterCompanion {
	id: string;
	characterId: string;
	contentMonsterId: string;
	customName: string | null;
	source: string;
	currentHp: number;
	maxHpOverride: number | null;
	conditions: ConditionEntry[];
	isActive: boolean;
}

export interface CharacterTransform {
	id: string;
	characterId: string;
	contentMonsterId: string;
	source: string;
}

export interface CharacterNote {
	id: string;
	characterId: string;
	title: string;
	body: string;
	sortOrder: number;
	updatedAt: number;
}

/** Per-character preferences, stored as JSON in characterSettings.preferences. */
export interface CharacterSettings {
	cardTint?: string | null;
	quickAccessItems?: string[];
	/**
	 * The tab shown in each pane, left to right, saved separately for each
	 * layout ("tabletLandscape", "tabletPortrait", "phone"). Read through
	 * normalizePaneTabs, which falls back to the defaults for anything invalid
	 * (including the old {left, right} shape).
	 */
	paneLayout?: Record<string, unknown>;
}

export interface RollHistoryEntry {
	id: string;
	characterId: string;
	createdAt: number;
	rollType: string;
	label: string;
	components: RollComponent[];
	grandTotal: number | null;
	advantageState: "advantage" | "disadvantage" | null;
	rawD20Rolls: number[] | null;
	modifiers: RollModifier[] | null;
	context: unknown | null;
}

/**
 * How critical-hit damage is rolled: roll the damage dice twice (2024 rules),
 * the dice's maximum plus a normal roll, or one roll doubled.
 */
export type CritRule = "rollTwice" | "maxPlusRoll" | "double";

export interface AppSettings {
	id: string;
	hasPremiumUnlock: boolean;
	syncEnabled: boolean;
	syncAccountIdentifier: string | null;
	characterCapOverride: number | null;
	theme: string;
	diceRollAnimationsEnabled: boolean;
	/** Vibrate briefly when a long press is recognized (Settings → Sheet). */
	hapticsOnLongPress: boolean;
	/** Each character keeps its own pane layout (Settings → Sheet). */
	rememberPaneLayout: boolean;
	/** How critical-hit damage is rolled (Settings → Rolling). */
	critRule: CritRule;
	/** Fast rolls apply advantage and disadvantage from conditions (Settings → Rolling). */
	fastRollAutoAdvantage: boolean;
	proTrialStart: number | null;
}

export interface NewCharacterInput {
	name: string;
	baseAbilityScores: AbilityScores;
	raceId?: string;
	subraceId?: string;
	backgroundId?: string;
}
