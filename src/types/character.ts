/**
 * Core character types shared across the engine, store, and DB layers.
 * These are the foundational building blocks every other system imports from.
 */

/** All damage types in D&D 5e 2024. Verify the 14th against the 2024 PHB — see Appendix B. */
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
	// TODO: verify 14th damage type from 2024 PHB
}

/** The six core ability scores. */
export enum AbilityScore {
	STR = "str",
	DEX = "dex",
	CON = "con",
	INT = "int",
	WIS = "wis",
	CHA = "cha",
}

/** A single typed chunk of damage, e.g. 8 fire from a Fireball. */
export interface DamageComponent {
	amount: number;
	type: DamageType;
}

/**
 * A full damage event, potentially mixing multiple damage types from a single
 * source (e.g. a paladin smite deals both piercing and radiant in one hit).
 */
export interface DamageEvent {
	actionId: string;
	components: DamageComponent[];
	source: "local" | "remote";
	timestamp: number;
}

/**
 * The atomic unit of state mutation used throughout the app.
 * Every store action wraps its change in one of these before applying it,
 * giving the sync layer a deduplicated, replay-safe event stream.
 */
export interface ActionRecord {
	/** UUID v4 — used for sync deduplication (replaying the same id twice is a no-op). */
	id: string;
	/** e.g. 'TAKE_DAMAGE' | 'HEAL' | 'USE_SPELL_SLOT' */
	type: string;
	payload: unknown;
	characterId: string;
	timestamp: number;
	source: "local" | "remote";
}

/** Whether a rest is short (1 hour) or long (8 hours). Determines what resources recover. */
export enum RestType {
	Short = "short",
	Long = "long",
}

/** The four action economy slots available on a combatant's turn. */
export enum ActionEconomy {
	Action = "action",
	Bonus = "bonus",
	Reaction = "reaction",
	Free = "free",
}

/** All movement modes a creature can have. Walk is always present; others require a speed > 0. */
export enum MovementType {
	Walk = "walk",
	Swim = "swim",
	Climb = "climb",
	Fly = "fly",
	Burrow = "burrow",
}

/** Physical slots a character can equip items into. */
export enum EquipmentSlot {
	Head = "head",
	Neck = "neck",
	Chest = "chest",
	Back = "back",
	Hands = "hands",
	Ring1 = "ring1",
	Ring2 = "ring2",
	Feet = "feet",
	MainHand = "mainHand",
	OffHand = "offHand",
	Ammo = "ammo",
}

/**
 * Runtime state for a single item instance in a character's inventory.
 * Tracks transient values (charges, quantity, equipped state) separately
 * from the static item definition in the data layer.
 */
export interface ItemState {
	instanceId: string;
	/** References the item definition id in the data layer. */
	definitionId: string;
	equipped: boolean;
	attuned: boolean;
	quantity: number;
	charges?: number;
	ammoCount?: number;
	slot?: EquipmentSlot;
}

/**
 * Per-character toggles controlling which optional tracking rules are active.
 * Stored in character_settings in SQLite. Defaults to all false (tracking off).
 */
export interface TrackingSettings {
	encumbrance: boolean;
	/** coinWeight has no effect when encumbrance is false. */
	coinWeight: boolean;
	itemQuantities: boolean;
	rationConsumption: boolean;
	spellComponents: boolean;
}
