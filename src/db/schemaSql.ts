/**
 * Raw CREATE TABLE SQL for the heroes.db schema.
 * Kept in a separate file with no native dependencies so it can be imported
 * in Node-based tests (Jest + better-sqlite3) without mocking expo-sqlite.
 */

export const CREATE_TABLES_SQL = `

-- ─────────────────────────────────────────────────────────────────────────────
-- CHARACTER IDENTITY
-- Who the character is. Set at creation, changes rarely.
-- baseAbilityScores lives here because it is a creation value — all effective
-- scores are computed at runtime by the resolution layer from features.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS characters (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  raceId            TEXT,
  backgroundId      TEXT,
  baseAbilityScores TEXT NOT NULL,  -- JSON: { str, dex, con, int, wis, cha }
  createdAt         INTEGER NOT NULL,
  lastPlayed        INTEGER NOT NULL,
  lastSynced        INTEGER,         -- Unix ms timestamp of last personal sync
  syncId            TEXT             -- stable ID used across devices for matching
);

-- One row per class the character has taken.
-- Character level = SUM(level) across all rows for this character.
CREATE TABLE IF NOT EXISTS characterClasses (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  classId     TEXT NOT NULL,
  subclassId  TEXT,
  level       INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Master list of every feature this character has.
-- Both automatic features (from progression) and player-selected features
-- (feat choices, fighting style, expertise) live here.
-- Non-selected options are never written. Delete a row to remove a feature.
-- Feats are features with featureType = 'feat' — no separate feats table.
CREATE TABLE IF NOT EXISTS characterFeatures (
  id             TEXT PRIMARY KEY,
  characterId    TEXT NOT NULL,
  featureId      TEXT NOT NULL,
  isAutomatic    INTEGER NOT NULL DEFAULT 1,  -- 1 = auto-granted, 0 = player-selected
  grantSource    TEXT NOT NULL,               -- 'class'|'subclass'|'race'|'background'|'feat'|'item'
  grantedById    TEXT,                        -- ID of the class/race/feat/etc. that granted this
  grantedAtLevel INTEGER,
  FOREIGN KEY (characterId) REFERENCES characters(id),
  FOREIGN KEY (featureId)   REFERENCES contentFeatures(id)
);

-- Stores the actual rolled HP value for each class level taken.
-- All other max HP contributions are computed by the resolution layer.
-- Max HP = SUM(rolledValue) + (characterLevel x conModifier) + flat feature bonuses.
-- UNIQUE constraint prevents duplicates; re-rolling updates the existing row.
CREATE TABLE IF NOT EXISTS characterHpRolls (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  classId     TEXT NOT NULL,
  classLevel  INTEGER NOT NULL,
  hitDie      INTEGER NOT NULL,   -- die type: 6, 8, 10, or 12
  rolledValue INTEGER NOT NULL,
  description TEXT NOT NULL,      -- e.g. "Fighter Level 2: 1d10 rolled 7"
  UNIQUE (characterId, classId, classLevel),
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Companions owned by this character (animal companions, familiars, etc.).
-- References a base monster stat block; customStats overrides level-scaled fields.
CREATE TABLE IF NOT EXISTS characterCompanions (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  monsterId   TEXT,
  name        TEXT NOT NULL,
  currentHp   INTEGER NOT NULL,
  tempHp      INTEGER NOT NULL DEFAULT 0,
  conditions  TEXT NOT NULL,  -- JSON: ActiveCondition[]
  customStats TEXT,           -- JSON: partial stat overrides on top of base monster
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Active transform state for Wild Shape, Polymorph, and similar effects.
-- One row while transformed; no row when not transformed.
-- The character's original state is NEVER modified during a transform —
-- this is a temporary overlay. Deleting the row reverts the character instantly.
CREATE TABLE IF NOT EXISTS characterTransform (
  characterId       TEXT PRIMARY KEY,
  transformType     TEXT NOT NULL,    -- 'wildShape'|'polymorph'|'truePolymorph'
  monsterId         TEXT,
  formName          TEXT NOT NULL,
  formMaxHp         INTEGER NOT NULL,
  formCurrentHp     INTEGER NOT NULL,
  formTempHp        INTEGER NOT NULL DEFAULT 0,
  formConditions    TEXT NOT NULL,    -- JSON: ActiveCondition[]
  retainMentalStats INTEGER NOT NULL, -- 1 = keep Int/Wis/Cha (Wild Shape), 0 = use form's (Polymorph)
  retainFeatures    INTEGER NOT NULL, -- 1 = class features active (Wild Shape), 0 = suppressed (Polymorph)
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CHARACTER STATE
-- The character's current situation. Changes constantly during play.
-- Effective ability scores, max HP, AC, and all derived stats are computed
-- at runtime by the resolution layer — they are never stored here.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS characterState (
  characterId    TEXT PRIMARY KEY,
  currentHp      INTEGER NOT NULL,
  tempHp         INTEGER NOT NULL DEFAULT 0,
  inventory      TEXT NOT NULL,  -- JSON: Inventory
  spellSlots     TEXT NOT NULL,  -- JSON: SpellSlots
  knownSpells    TEXT NOT NULL,  -- JSON: KnownSpell[]
  classResources TEXT NOT NULL,  -- JSON: ClassResource[] (current usage counts only)
  conditions     TEXT NOT NULL,  -- JSON: ActiveCondition[]
  loadouts       TEXT NOT NULL,  -- JSON: Loadout[] (saved equipment configurations)
  stateVersion   INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Per-character tracking toggles: trackCoinWeight, trackEncumbrance, etc.
-- JSON object matching the TrackingSettings interface.
CREATE TABLE IF NOT EXISTS characterSettings (
  characterId TEXT PRIMARY KEY,
  settings    TEXT NOT NULL,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- Significant events during play: damage taken, rolls made, resources used, etc.
-- Capped per character by 'rollHistoryLimit' in appSettings (default 1000).
-- Oldest rows are pruned automatically on insert when the limit is exceeded.
CREATE TABLE IF NOT EXISTS rollHistory (
  id          TEXT PRIMARY KEY,
  characterId TEXT NOT NULL,
  eventType   TEXT NOT NULL,
  data        TEXT NOT NULL,  -- JSON: ActionRecord
  timestamp   INTEGER NOT NULL,
  FOREIGN KEY (characterId) REFERENCES characters(id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- APP-WIDE SETTINGS
-- Global preferences: colorTheme, role, sync config, rollHistoryLimit, etc.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS appSettings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT SOURCES
-- Every compendium imported into the app.
-- Name is confirmed or entered by the user on import.
-- isDeletable = 0 protects the base SRD from accidental removal.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contentSources (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  importedAt  INTEGER NOT NULL,
  isDeletable INTEGER NOT NULL DEFAULT 1
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT: FEATURES
-- The atomic unit of mechanical effect. Feats ARE features — featureType
-- is the discriminator. The resolution layer reads mechanicalEffects to
-- compute all derived stats. Characters never store bonus values directly.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contentFeatures (
  id                TEXT PRIMARY KEY,
  sourceId          TEXT NOT NULL,
  name              TEXT NOT NULL,
  featureType       TEXT NOT NULL,
  prerequisite      TEXT,
  mechanicalEffects TEXT NOT NULL,
  description       TEXT,
  extraData         TEXT,
  FOREIGN KEY (sourceId) REFERENCES contentSources(id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT: ACTIONS
-- ─────────────────────────────────────────────────────────────────────────────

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

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTENT TABLES
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contentClasses (
  id                       TEXT PRIMARY KEY,
  sourceId                 TEXT NOT NULL,
  name                     TEXT NOT NULL,
  hitDie                   INTEGER NOT NULL,
  primaryAbility           TEXT NOT NULL,
  savingThrowProficiencies TEXT NOT NULL,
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
