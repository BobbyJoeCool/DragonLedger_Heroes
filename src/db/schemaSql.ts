/**
 * Raw CREATE TABLE SQL for the heroes.db schema.
 * Kept in a separate file with no native dependencies so it can be imported
 * in Node-based tests (Jest + better-sqlite3) without mocking expo-sqlite.
 *
 * Design authority: DevNotes/DesignSessions/00-Consolidated-Design-Reference.md
 */

export const CREATE_TABLES_SQL = `

-- ─────────────────────────────────────────────────────────────────────────────
-- CHARACTER IDENTITY
-- Who the character is. Set at creation, changes rarely.
-- Level = SUM(characterClasses.level), computed not stored.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS characters (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  raceId            TEXT,
  subraceId         TEXT,
  backgroundId      TEXT,
  baseAbilityScores TEXT NOT NULL,   -- JSON: {STR,DEX,CON,INT,WIS,CHA}
  portraitUri       TEXT,            -- local file URI from OS picker
  isDraft           INTEGER NOT NULL DEFAULT 0,
  details           TEXT NOT NULL DEFAULT '{}',  -- v10, JSON: CharacterDetails (alignment, age…, personality cards, card color, tagline)
  sortOrder         INTEGER NOT NULL DEFAULT 0,  -- v11: position on Home (My order)
  draftState        TEXT,                        -- v13, JSON: the Character Builder's picks while isDraft = 1
  createdAt         INTEGER NOT NULL,
  updatedAt         INTEGER NOT NULL,
  FOREIGN KEY (raceId)       REFERENCES contentRaces(id),
  FOREIGN KEY (subraceId)    REFERENCES contentRaces(id),
  FOREIGN KEY (backgroundId) REFERENCES contentBackgrounds(id)
);

-- One row per class the character has taken.
-- Character level = SUM(level) across all rows for this character.
CREATE TABLE IF NOT EXISTS characterClasses (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  classId     TEXT NOT NULL,
  subclassId  TEXT,
  level       INTEGER NOT NULL DEFAULT 1,
  "order"     INTEGER NOT NULL DEFAULT 0,  -- 0 = original class
  UNIQUE (characterId, classId),
  FOREIGN KEY (characterId) REFERENCES characters(id),
  FOREIGN KEY (classId)     REFERENCES contentClasses(id),
  FOREIGN KEY (subclassId)  REFERENCES contentSubclasses(id)
);

-- Every feature this character has been granted.
-- Feats use grantSource = 'feat'. No separate feats table.
CREATE TABLE IF NOT EXISTS characterFeatures (
  id                       TEXT PRIMARY KEY,
  characterId              TEXT NOT NULL,
  grantSource              TEXT NOT NULL,  -- 'race'|'class'|'background'|'feat'|'manual'
  sourceContentId          TEXT,           -- content row that granted it
  grantedById              TEXT,           -- specific feature/trait id within that row
  grantedAtLevel           INTEGER,
  isAutomatic              INTEGER NOT NULL DEFAULT 1,
  chosenOptions            TEXT,           -- JSON: player choices for effects with options
  mechanicalEffectsOverride TEXT,          -- JSON: replaces content-derived effects for this instance
  snapshot                 TEXT,           -- JSON: {name, text, mechanicalEffects} captured at grant time (DDR item 8)
  name                     TEXT NOT NULL,  -- denormalized for display
  description              TEXT,           -- denormalized for display
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- HP roll for each class level taken.
-- Max HP = SUM(MAX(1, rollValue + current CON modifier)), computed not stored. conModifierSnapshot is kept as a record only.
CREATE TABLE IF NOT EXISTS characterHpRolls (
  id                  TEXT PRIMARY KEY,
  characterId         TEXT NOT NULL,
  classId             TEXT NOT NULL,
  characterLevel      INTEGER NOT NULL,  -- chronological ordering across multiclass
  method              TEXT NOT NULL,      -- 'max'|'rolled'|'average'|'reroll'
  rollValue           INTEGER NOT NULL,   -- before CON mod
  conModifierSnapshot INTEGER NOT NULL,   -- CON mod at time of roll
  FOREIGN KEY (characterId) REFERENCES characters(id),
  FOREIGN KEY (classId)     REFERENCES contentClasses(id)
);

-- Companions owned by this character (familiars, animal companions, etc.).
CREATE TABLE IF NOT EXISTS characterCompanions (
  id               TEXT PRIMARY KEY,
  characterId      TEXT NOT NULL,
  contentMonsterId TEXT NOT NULL,
  customName       TEXT,
  source           TEXT NOT NULL,     -- e.g. 'Find Familiar'
  currentHp        INTEGER NOT NULL,
  maxHpOverride    INTEGER,           -- null = use stat block HP
  conditions       TEXT NOT NULL,     -- JSON: ConditionEntry[]
  isActive         INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (characterId)      REFERENCES characters(id),
  FOREIGN KEY (contentMonsterId) REFERENCES contentMonsters(id)
);

-- Catalog of available transform forms (Wild Shape, Polymorph, etc.).
-- Uses-remaining tracked via characterState.classResources, not here.
CREATE TABLE IF NOT EXISTS characterTransforms (
  id               TEXT PRIMARY KEY,
  characterId      TEXT NOT NULL,
  contentMonsterId TEXT NOT NULL,
  source           TEXT NOT NULL,     -- 'wildShape'|'polymorph'|'other'
  FOREIGN KEY (characterId)      REFERENCES characters(id),
  FOREIGN KEY (contentMonsterId) REFERENCES contentMonsters(id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CHARACTER STATE
-- Mutable play state. Changes constantly during play.
-- Derived stats (max HP, AC, effective scores) are computed at runtime.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS characterState (
  characterId          TEXT PRIMARY KEY,
  currentHp            INTEGER NOT NULL,
  tempHp               INTEGER NOT NULL DEFAULT 0,
  exhaustionLevel      INTEGER NOT NULL DEFAULT 0,
  inventory            TEXT NOT NULL,  -- JSON: InventoryEntry[]
  spellSlots           TEXT NOT NULL,  -- JSON: {"1":{"current":2,"max":4},...}
  knownSpells          TEXT NOT NULL,  -- JSON: KnownSpellEntry[]
  classResources       TEXT NOT NULL,  -- JSON: keyed by resourceKey, {current,max}
  conditions           TEXT NOT NULL,  -- JSON: ConditionEntry[]
  loadouts             TEXT NOT NULL,  -- JSON: [{id,name,equippedItemIds[]}]
  deathSaveSuccesses   INTEGER NOT NULL DEFAULT 0,
  deathSaveFailures    INTEGER NOT NULL DEFAULT 0,
  inCombat             INTEGER NOT NULL DEFAULT 0,
  activeTransformId    TEXT,
  transformTempHp      INTEGER,
  skillAbilityOverrides TEXT,          -- JSON: {[skillKey]:AbilityKey}; unused since v7 (moved to skillEntries)
  quickAccessPins      TEXT NOT NULL DEFAULT '[]',  -- JSON: QuickAccessPin[]
  hitDiceUsed          TEXT NOT NULL DEFAULT '{}',  -- v6, JSON: {"d10":2} spent per die
  inspiration          INTEGER NOT NULL DEFAULT 0,  -- v6, Heroic Inspiration 0/1
  maxHpOverride        INTEGER,                     -- v6, replaces computed max HP when set
  skillEntries         TEXT NOT NULL DEFAULT '[]',  -- v7, JSON: SkillEntry[] (changed, copied, custom and tool rows)
  money                TEXT NOT NULL DEFAULT '{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}',  -- v8, JSON: Purse
  combat               TEXT NOT NULL DEFAULT '{"concentration":null,"round":1,"initiative":null,"actionUsed":false,"bonusUsed":false,"reactionUsed":false,"movementUsed":0}',  -- v9, JSON: CombatState
  numberOverrides      TEXT NOT NULL DEFAULT '{}',  -- v15, JSON: numbers set by hand, {"armorClass":18,"speed":40}
  activeSpells         TEXT NOT NULL DEFAULT '[]',  -- v16, JSON: ActiveSpell[], spells active on the character
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Per-character preferences (pane layout, quick access, card tint).
CREATE TABLE IF NOT EXISTS characterSettings (
  characterId TEXT PRIMARY KEY,
  preferences TEXT NOT NULL,  -- JSON: CharacterSettings (types/character.ts)
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Journal notes (Notes pane).
CREATE TABLE IF NOT EXISTS characterNotes (
  id            TEXT PRIMARY KEY,
  characterId   TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  sortOrder     INTEGER NOT NULL,
  updatedAt     INTEGER NOT NULL,
  tags          TEXT NOT NULL DEFAULT '[]',  -- v10, JSON: string[]
  pinned        INTEGER NOT NULL DEFAULT 0,  -- v10
  noteDate      INTEGER,                     -- v10, ms timestamp of the note's day
  sessionNumber INTEGER,                     -- v10
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- The file an imported character came from, kept so the import can be redone (v14).
-- Holds the whole text, so lists read characterId only.
CREATE TABLE IF NOT EXISTS characterImports (
  characterId TEXT PRIMARY KEY,
  source      TEXT NOT NULL,     -- 'dragonLedger'|'fightClub'|'characterCraft'
  fileName    TEXT,
  original    TEXT NOT NULL,
  importedAt  INTEGER NOT NULL,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Roll history feed. Display-only, never replayed to derive state.
CREATE TABLE IF NOT EXISTS rollHistory (
  id              TEXT PRIMARY KEY,
  characterId     TEXT NOT NULL,
  createdAt       INTEGER NOT NULL,
  rollType        TEXT NOT NULL,  -- 'abilityCheck'|'savingThrow'|'attack'|'damage'|'deathSave'|'hitDie'|'custom'
  label           TEXT NOT NULL,  -- e.g. "Longsword Attack"
  components      TEXT NOT NULL,  -- JSON: [{label,formula,rolls:number[],subtotal}]
  grandTotal      INTEGER,        -- shown only when one combined total is meaningful
  advantageState   TEXT,           -- 'advantage'|'disadvantage'|null
  rawD20Rolls     TEXT,           -- JSON: both d20 values
  modifiers       TEXT,           -- JSON: [{label,amount}]
  context         TEXT,           -- JSON
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Money log: every add, spend, buy and sell (v8).
CREATE TABLE IF NOT EXISTS moneyLog (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  createdAt   INTEGER NOT NULL,
  kind        TEXT NOT NULL,  -- 'add'|'spend'|'buy'|'sell'
  coins       TEXT NOT NULL,  -- JSON: Purse, the coins added or paid
  after       TEXT NOT NULL,  -- JSON: Purse, the purse afterwards
  note        TEXT,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);
CREATE INDEX IF NOT EXISTS moneyLogByCharacter ON moneyLog (characterId, createdAt);

-- ─────────────────────────────────────────────────────────────────────────────
-- APP-WIDE SETTINGS (singleton row)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS appSettings (
  id                        TEXT PRIMARY KEY,
  hasPremiumUnlock          INTEGER NOT NULL DEFAULT 0,
  syncEnabled               INTEGER NOT NULL DEFAULT 0,
  syncAccountIdentifier     TEXT,
  characterCapOverride      INTEGER,
  theme                     TEXT DEFAULT 'parchment',
  diceRollAnimationsEnabled INTEGER NOT NULL DEFAULT 1,
  hapticsOnLongPress        INTEGER NOT NULL DEFAULT 1,  -- v4
  rememberPaneLayout        INTEGER NOT NULL DEFAULT 1,  -- v5
  critRule                  TEXT NOT NULL DEFAULT 'rollTwice',  -- v6: rollTwice|maxPlusRoll|double
  fastRollAutoAdvantage     INTEGER NOT NULL DEFAULT 1,  -- v6
  skillOrder                TEXT NOT NULL DEFAULT 'alphabetical',  -- v7: alphabetical|byAbility
  coinHandling              TEXT NOT NULL DEFAULT 'lowest',  -- v8: lowest|keep
  usePlatinum               INTEGER NOT NULL DEFAULT 1,  -- v8
  useElectrum               INTEGER NOT NULL DEFAULT 0,  -- v8
  trackCoinWeight           INTEGER NOT NULL DEFAULT 0,  -- v8
  overCapacityRule          INTEGER NOT NULL DEFAULT 1,  -- v8
  matchDevice               INTEGER NOT NULL DEFAULT 0,  -- v11: Parchment by day, Grimoire by night
  largerText                INTEGER NOT NULL DEFAULT 0,  -- v11
  rulesVersion              TEXT NOT NULL DEFAULT '2024',  -- v11: 2024|2014
  contentSources            TEXT NOT NULL DEFAULT '{}',  -- v11, JSON: {srd, open5e, homebrew, legacy2014} on/off; missing keys use defaults
  compendiumBookmarks       TEXT NOT NULL DEFAULT '[]',  -- v12, JSON: [{category, id}], newest first
  compendiumRecent          TEXT NOT NULL DEFAULT '[]',  -- v12, JSON: [{category, id}], newest first, at most 10
  proTrialStart             INTEGER
);

CREATE TABLE IF NOT EXISTS customThemes (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  basedOn     TEXT NOT NULL,
  tokens      TEXT NOT NULL,
  createdAt   INTEGER NOT NULL
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT SOURCES
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contentSources (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  importedAt  INTEGER NOT NULL,
  isDeletable INTEGER NOT NULL DEFAULT 1
);

-- The player's own entries (v18). Their content is in the tables below, under the source 'homebrew'.
-- A row stays after its entry is deleted, so a sync can tell other devices.
CREATE TABLE IF NOT EXISTS customEntries (
  id        TEXT PRIMARY KEY,   -- the same id as its content row
  kind      TEXT NOT NULL,      -- 'condition' (engine/customEntries CustomKind)
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,   -- last created, edited, deleted or put back
  deletedAt INTEGER             -- null while it's in the Compendium
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT TABLES
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contentFeatures (
  id                TEXT PRIMARY KEY,
  sourceId          TEXT NOT NULL,
  name              TEXT NOT NULL,
  featureType       TEXT NOT NULL,
  prerequisite      TEXT,
  mechanicalEffects TEXT,  -- JSON: MechanicalEffect[]
  description       TEXT,
  extraData         TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentActions (
  id            TEXT PRIMARY KEY,
  sourceId      TEXT NOT NULL,
  name          TEXT NOT NULL,
  actionEconomy TEXT NOT NULL,
  attackBonus   INTEGER,
  saveDc        INTEGER,
  saveAbility   TEXT,
  damageDice    TEXT,
  damageType    TEXT,
  range         TEXT,
  areaOfEffect  TEXT,
  description   TEXT,
  extraData     TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentClasses (
  id                       TEXT PRIMARY KEY,
  sourceId                 TEXT NOT NULL,
  name                     TEXT NOT NULL,
  hitDie                   INTEGER NOT NULL,
  primaryAbility           TEXT NOT NULL,
  savingThrowProficiencies TEXT NOT NULL,
  casterType               TEXT,  -- 'FULL'|'HALF'|'THIRD'|'NONE'
  spellcastingAbility      TEXT,  -- 'INT'|'WIS'|'CHA'|null
  progression              TEXT NOT NULL,
  description              TEXT,
  extraData                TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentSubclasses (
  id          TEXT PRIMARY KEY,
  sourceId    TEXT NOT NULL,
  classId     TEXT NOT NULL,
  name        TEXT NOT NULL,
  progression TEXT NOT NULL,
  description TEXT,
  extraData   TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id),
  FOREIGN KEY (classId)  REFERENCES contentClasses(id)
);

CREATE TABLE IF NOT EXISTS contentRaces (
  id          TEXT PRIMARY KEY,
  sourceId    TEXT NOT NULL,
  name        TEXT NOT NULL,
  size        TEXT NOT NULL,
  speed       INTEGER NOT NULL,
  featureIds  TEXT NOT NULL,
  traits      TEXT,  -- JSON: trait objects, may contain mechanicalEffects
  progression TEXT NOT NULL,
  description TEXT,
  extraData   TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentBackgrounds (
  id                 TEXT PRIMARY KEY,
  sourceId           TEXT NOT NULL,
  name               TEXT NOT NULL,
  skillProficiencies TEXT NOT NULL,
  toolProficiencies  TEXT NOT NULL,
  languages          INTEGER NOT NULL DEFAULT 0,
  equipment          TEXT NOT NULL,
  featureIds         TEXT NOT NULL,
  description        TEXT,
  extraData          TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentSpells (
  id            TEXT PRIMARY KEY,
  sourceId      TEXT NOT NULL,
  name          TEXT NOT NULL,
  level         INTEGER NOT NULL,
  school        TEXT NOT NULL,
  castingTime   TEXT NOT NULL,
  range         TEXT NOT NULL,
  duration      TEXT NOT NULL,
  concentration INTEGER NOT NULL DEFAULT 0,
  ritual        INTEGER NOT NULL DEFAULT 0,
  components    TEXT NOT NULL,
  classes       TEXT NOT NULL,
  description   TEXT,
  extraData     TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentItems (
  id                  TEXT PRIMARY KEY,
  sourceId            TEXT NOT NULL,
  name                TEXT NOT NULL,
  type                TEXT NOT NULL,
  weight              REAL NOT NULL DEFAULT 0,
  cost                TEXT NOT NULL,
  featureIds          TEXT,
  actionIds           TEXT,
  damageDice          TEXT,
  damageType          TEXT,
  weaponProperties    TEXT,
  weaponRange         TEXT,
  baseAc              INTEGER,
  armorType           TEXT,
  stealthDisadvantage INTEGER,
  maxDexBonus         INTEGER,
  requiresAttunement  INTEGER,
  charges             INTEGER,
  rechargeOn          TEXT,
  rarity              TEXT,
  description         TEXT,
  extraData           TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentMonsters (
  id                  TEXT PRIMARY KEY,
  sourceId            TEXT NOT NULL,
  name                TEXT NOT NULL,
  cr                  REAL NOT NULL,
  size                TEXT NOT NULL,
  type                TEXT NOT NULL,
  ac                  INTEGER NOT NULL,
  acType              TEXT,
  hitDice             TEXT NOT NULL,
  proficiencyBonus    INTEGER NOT NULL,
  speeds              TEXT NOT NULL,
  abilityScores       TEXT NOT NULL,
  savingThrows        TEXT,
  skillProficiencies  TEXT,
  resistances         TEXT,
  immunities          TEXT,
  vulnerabilities     TEXT,
  conditionImmunities TEXT,
  senses              TEXT NOT NULL,
  languages           TEXT NOT NULL,
  legendaryResistances INTEGER NOT NULL DEFAULT 0,
  featureIds          TEXT,
  actionIds           TEXT,
  bonusActionIds      TEXT,
  reactionIds         TEXT,
  legendaryActionIds  TEXT,
  description         TEXT,
  extraData           TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

-- v7: standard skills and what they are used for (Open5e /v2/skills/).
CREATE TABLE IF NOT EXISTS contentSkills (
  id          TEXT PRIMARY KEY,
  sourceId    TEXT NOT NULL,
  name        TEXT NOT NULL,
  ability     TEXT NOT NULL,
  description TEXT,
  extraData   TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

CREATE TABLE IF NOT EXISTS contentConditions (
  id          TEXT PRIMARY KEY,
  sourceId    TEXT NOT NULL,
  name        TEXT NOT NULL,
  featureIds  TEXT NOT NULL,
  description TEXT,
  extraData   TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

`;
