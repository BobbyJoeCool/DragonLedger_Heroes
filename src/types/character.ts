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
	/** The inventory entry id of the container this item is in; unset when it's loose. */
	containerId?: string;
	/** A custom item's details (its itemContentId is "custom" and its name is customName). */
	custom?: CustomItem;
}

/** A custom item made in the Add item picker or + Add container. */
export interface CustomItem {
	/** Type line, e.g. "Gear" or "Container". */
	type: string;
	/** Weight of one, in pounds. */
	weight: number;
	/** Value of one, in copper pieces. */
	costCp: number;
	description: string | null;
	/** Pounds it holds when it's a container; unset for other items. */
	capacity?: number;
	/** A container whose contents don't count toward the load (like a Bag of Holding). */
	contentsWeightless?: boolean;
}

/** A coin: platinum, gold, electrum, silver or copper. */
export type CoinKey = "pp" | "gp" | "ep" | "sp" | "cp";

/** Coins held, by kind. */
export type Purse = Record<CoinKey, number>;

/** How the purse makes change (Settings → Money). */
export type CoinHandling = "lowest" | "keep";

/** One add or spend in a character's money log. */
export interface MoneyLogEntry {
	id: string;
	characterId: string;
	createdAt: number;
	/** add and spend from the Money box; buy and sell from items. */
	kind: "add" | "spend" | "buy" | "sell";
	/** Coins added or paid. */
	coins: Purse;
	/** The purse afterwards. */
	after: Purse;
	note: string | null;
}

/** Casts of a spell without a slot, from one feature. They come back on a long rest. */
export interface FreeCasts {
	/** What gives them ("Favored Enemy", "Fey Touched"); unset on older characters and spells added by hand. */
	name?: string;
	used: number;
	max: number;
}

export interface KnownSpellEntry {
	contentId: string;
	isPrepared: boolean;
	/** "racial" is every source that isn't a class: the species, or the feat in `sourceName`. */
	source: "class" | "racial";
	sourceClassId?: string;
	/** The feat that gives the spell ("Fey Touched"). Unset for a class's spells and the species' own. */
	sourceName?: string;
	usesSlot: boolean;
	/** Starred by hand (long press): always prepared, not counted toward the limit. */
	alwaysPrepared?: boolean;
	/**
	 * The class or subclass feature the player picked the spell for (Magical Discoveries). It keeps the spell prepared,
	 * and the sheet offers to swap it. Unset for spells picked before the app kept track of this. The name still shows when the feature isn't in the content.
	 */
	pickedFor?: {
		featureId: string;
		name: string;
		/** The spell first picked, once it was swapped for this one: what the level-up or choice that gave it wrote down, so undoing that finds it. */
		first?: string;
	};
	/** Free casts, each feature's counted on its own. Saved data can have an older form: see engine/freeCasts. */
	freeCasts?: FreeCasts[];
	/** Casting ability for a species' or feat's spell (chosen with it); unset uses the best of INT, WIS and CHA. */
	castingAbility?: AbilityKey;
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

/** Time a spell has left. */
export interface SpellTime {
	amount: number;
	unit: "rounds" | "minutes" | "hours";
}

/** A spell that is active on the character, whoever cast it (engine/activeSpells). */
export interface ActiveSpell {
	/** The entry's own id: the same spell can be on the character twice, from two casters. */
	id: string;
	/** The spell's content id. */
	spellId: string;
	/** The spell's name, for when the content isn't there. */
	name: string;
	castBy: "self" | "other";
	/** The slot level it was cast with, when a higher one does more; unset for the spell's own level. */
	castLevel?: number;
	/** What was picked when it started: a damage type, skill, ability or one of the character's weapons (its inventory entry id). */
	choice?: { value: string; label: string };
	/** The character concentrates on it, so it ends with their concentration. */
	concentration?: boolean;
	/** Time left, or null when only the player or the GM knows when it ends. */
	timeLeft: SpellTime | null;
}

export interface SpellSlotLevel {
	current: number;
	max: number;
	/** Used slots that don't fit in a maximum that was lowered by hand, so they still count as used when it goes up again. A long rest clears it. */
	over?: number;
	/** For a pool set by hand: its maximum before that (null when there was no pool). Clearing the number goes back to it, also when an imported character's slots aren't what the class table gives. */
	own?: number | null;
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
	/** Character details and personality cards (Notes pane). */
	details: CharacterDetails;
	/** Position on Home in My order (lower first). */
	sortOrder: number;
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
	/** Spells active on the character, cast by them or someone else (schema v16). */
	activeSpells: ActiveSpell[];
	loadouts: Loadout[];
	deathSaveSuccesses: number;
	deathSaveFailures: number;
	inCombat: boolean;
	activeTransformId: string | null;
	transformTempHp: number | null;
	/** Changed, copied, custom and tool skill rows (Stats pane); a skill with no entry uses its defaults. */
	skillEntries: SkillEntry[];
	quickAccessPins: QuickAccessPin[];
	/** Hit dice spent since they were last regained, keyed by die ("d10" → 2). */
	hitDiceUsed: Record<string, number>;
	/** Heroic Inspiration is held. */
	inspiration: boolean;
	/** A maximum HP set by hand, replacing the computed one; null when unset. */
	maxHpOverride: number | null;
	/** Every other number set by hand, replacing the one worked out (schema v15). */
	numberOverrides: NumberOverrides;
	/** Coins held. */
	money: Purse;
	/** Concentration and turn-by-turn combat tracking. */
	combat: CombatState;
}

/** Numbers set by hand, by key (engine/byHand numberKeys): `{"armorClass": 18, "speed": 40}`. */
export type NumberOverrides = Record<string, number>;

/** The spell a character is concentrating on. */
export interface Concentration {
	/** The spell's content id. */
	spellId: string;
	/** The spell's name, for the chip. */
	name: string;
}

/**
 * Concentration and the combat bar's turn tracking (schema v9, one JSON
 * column). The turn fields are used by the combat bar.
 */
export interface CombatState {
	/** The spell held, or null. */
	concentration: Concentration | null;
	/** The combat round (1 at the start of combat). */
	round: number;
	/** The character's initiative roll, or null before it's rolled. */
	initiative: number | null;
	actionUsed: boolean;
	bonusUsed: boolean;
	reactionUsed: boolean;
	/** Feet of movement used this turn. */
	movementUsed: number;
}

/** A proficiency set by hand on a skill or tool row. */
export type ProficiencyChoice = "none" | "half" | "full" | "expertise";

/**
 * One changed, copied, custom or tool skill row on the Stats pane.
 *
 * - A standard skill changed in place has `id` equal to its skill key ("intimidation") and `baseKey` the same.
 * - A copy that uses another ability ("(STR) Intimidation") has its own `id` and the original's `baseKey`.
 * - A tool row has `id` equal to the tool's item content id.
 * - A custom skill has `baseKey` null and its own `name` and `description`.
 */
export interface SkillEntry {
	id: string;
	kind: "skill" | "tool" | "custom";
	/** The standard skill key or tool item id this row is based on; null for a custom skill. */
	baseKey: string | null;
	/** Display name for a custom skill; null for skills and tools, which use the content name. */
	name: string | null;
	ability: AbilityKey;
	/** Proficiency set by hand; null uses what the character's features give. */
	proficiency: ProficiencyChoice | null;
	/** What a custom skill is used for (shown on tap); null otherwise. */
	description: string | null;
}

/** How the Skills list is ordered (Settings → Sheet, and the Skills header switch). */
export type SkillOrder = "alphabetical" | "byAbility";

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

/** A journal note. */
export interface CharacterNote {
	id: string;
	characterId: string;
	title: string;
	body: string;
	sortOrder: number;
	updatedAt: number;
	/** Free-form tags ("Session", "NPC", …). */
	tags: string[];
	/** Pinned notes list first. */
	pinned: boolean;
	/** The note's date (ms), or null for notes from before v10. */
	noteDate: number | null;
	/** The session it belongs to, or null. */
	sessionNumber: number | null;
}

/** The Notes pane's Character section: details edited inline and the six cards. */
export interface CharacterDetails {
	alignment?: string;
	age?: string;
	height?: string;
	weight?: string;
	eyes?: string;
	hair?: string;
	skin?: string;
	faith?: string;
	personality?: string;
	ideals?: string;
	bonds?: string;
	flaws?: string;
	appearance?: string;
	backstory?: string;
	/** Home card frame color, a #rrggbb hex (Crimson when unset). */
	cardColor?: string;
	/** Home card frame has the marble texture (on when unset). */
	cardMarble?: boolean;
	/** One line shown in italics at the bottom of the Home card. */
	tagline?: string;
}

/** What a player changed about one feature in the Notes pane. */
export interface FeatureOverride {
	/** Listed in the Pinned group at the top of Features & Traits. */
	pinned?: boolean;
	/** Hidden from the list (shown again with "Show hidden"). */
	hidden?: boolean;
	/** The player's own wording, replacing the rules text. */
	text?: string;
	/** Tracked uses: a pool in Resources named after the feature. */
	uses?: { name: string; max: number; resetOn: "shortRest" | "longRest" };
	/** None of the feature's effects count for this character. */
	switchedOff?: boolean;
	/** Effects switched off one by one, by effect key (see characterEffectList in engine/featureText). */
	effectsOff?: string[];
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
	/** Saved dice roller presets (read through `toPresets` in engine/freeRoll). */
	dicePresets?: unknown[];
	/** Notes pane changes per feature, keyed by feature key (see engine/features). */
	featureOverrides?: Record<string, FeatureOverride>;
	/** Level up's hit point choice last time: the fixed value or a roll. */
	levelUpHp?: "fixed" | "roll";
	/** The spell list picked for each class, by class id: another class's id, or "all" (see engine/spellLists). */
	spellLists?: Record<string, string>;
	/** Level-based choices left for later (read through `readOpenChoices` in engine/openChoices). */
	openChoices?: unknown[];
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
	/** Skills list order (Settings → Sheet, and the Skills header switch). */
	skillOrder: SkillOrder;
	/** Lowest coins (fewest coins after every change) or Keep coins (Settings → Money). */
	coinHandling: CoinHandling;
	/** Platinum is used (Settings → Money). */
	usePlatinum: boolean;
	/** Electrum is used (Settings → Money). */
	useElectrum: boolean;
	/** Coins weigh 1 lb per 50 (Settings → Money). */
	trackCoinWeight: boolean;
	/** A load over capacity counts as dragging: Speed 5 ft, and adding past the drag limit is blocked (Settings → Carrying). */
	overCapacityRule: boolean;
	/** Theme follows the device: Parchment by day, Grimoire by night (Settings → Appearance). */
	matchDevice: boolean;
	/** Bigger type everywhere (Settings → Appearance). */
	largerText: boolean;
	/** Rules the app follows (Settings → Rules). Only 2024 is built so far. */
	rulesVersion: RulesVersion;
	/** Which content sources pickers and the Compendium show (Settings → Content sources). */
	contentSources: ContentSourceToggles;
	/** Compendium entries Bob bookmarked, newest first. */
	compendiumBookmarks: CompendiumRef[];
	/** Compendium entries opened lately, newest first (at most 10). */
	compendiumRecent: CompendiumRef[];
	proTrialStart: number | null;
}

/** The Compendium's categories. */
export type CompendiumCategory =
	| "spells"
	| "classes"
	| "species"
	| "backgrounds"
	| "feats"
	| "equipment"
	| "magicItems"
	| "monsters"
	| "conditions"
	| "rules";

/** Points at one Compendium entry (for bookmarks and recently viewed). */
export interface CompendiumRef {
	category: CompendiumCategory;
	id: string;
}

/** The rules edition the app follows. */
export type RulesVersion = "2024" | "2014";

/** A content source that can be switched on or off in Settings. */
export type ContentSourceKey = "srd" | "open5e" | "homebrew" | "legacy2014";

/** On/off for each content source. */
export type ContentSourceToggles = Record<ContentSourceKey, boolean>;

export interface NewCharacterInput {
	name: string;
	baseAbilityScores: AbilityScores;
	raceId?: string;
	subraceId?: string;
	backgroundId?: string;
}
