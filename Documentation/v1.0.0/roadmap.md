# DragonLedger Heroes — Roadmap to v1.0.0

> Derived from the *DragonLedger Consolidated Design Decision Record v2* and
> the current codebase state as of September 2, 2026. Item numbers (e.g.
> "DDR item 8") reference the 23 resolution items in that document.

**Progress:** 38 done · 0 in progress · 2 to do

---

## Phase 0 — Foundation ✅ (7 / 7)

- [x] Expo project scaffolding + TypeScript config
- [x] SQLite schema — all character + content tables (characters, characterClasses, characterFeatures, characterHpRolls, characterCompanions, characterTransform, characterState, characterSettings, rollHistory, appSettings, 10 content tables)
- [x] Content DB service layer (upsert, read, delete by source)
- [x] Character DB service layer (CRUD, state persistence)
- [x] SRD import pipeline — Open5e v2 API seeding (importManager.ts + srdTransforms.ts — fetches spells, classes, races, backgrounds, items, monsters, conditions, feats)
- [x] Core TypeScript types (character, content, purchases, sync)
- [x] Zustand store shells (character, entitlement, session, settings, sync)

---

## Phase 1 — Schema Completion ✅ (6 / 6)

- [x] Content schema adopted from DatabaseApp (Source + 10 content tables already in schemaSql.ts)
- [x] mechanicalEffects type union — 9-type block in `src/types/mechanicalEffects.ts`: AbilityScoreEffect, ProficiencyGrantEffect (with proficiencyLevel), DamageResistanceEffect, SpeedEffect, ACEffect, HPEffect, ResourceGrantEffect, SpellcastingEffect, SavingThrowEffect
- [x] CharacterFeature.snapshot Json field — `FeatureSnapshot` type + `snapshot TEXT` column in characterFeatures, migration v2→v3 adds column, characterDb parser/insert updated (DDR item 8)
- [x] exhaustionLevel in characterState — integer 0–6 column in schemaSql.ts, field in CharacterState type, handled by conditions engine (2024 rules: -1 per level to d20)
- [x] Run initial migration & verify FKs (schema v3 migration in place, foreign keys enforced via PRAGMA)
- [x] resolveMechanicalEffects(character, features) — full 9-type resolver in `src/engine/mechanicalEffects.ts` per design §3 resolution rules, reads chosenOptions for choice-based effects

---

## Phase 2 — Engine ✅ (8 / 8)

All 8 engines fully implemented (1328 lines total).

- [x] Dice roller engine — d20 with advantage/disadvantage, dice pools, formula parsing, multi-component rolls (`src/engine/dice.ts`)
- [x] Ability score engine — modifiers, proficiency bonus, skill/save bonuses, passive scores, initiative, all d20 roll functions (`src/engine/abilities.ts`)
- [x] HP engine — max HP from rolls + CON, damage/healing/temp HP, HP status, hit dice math (`src/engine/hp.ts`)
- [x] Combat engine — action economy state machine, attack rolls, death saves, AC computation (`src/engine/combat.ts`)
- [x] Spell slot & spellcasting engine — multiclass spell slot table (5e 2024), pact magic, slot usage/recovery (`src/engine/spells.ts`)
- [x] Inventory & equipment engine — equip/attune/charges, weight, encumbrance, add/remove items (`src/engine/inventory.ts`)
- [x] Resource & rest engine — use/recover class resources, 3-tier rest recovery (Short/Long/Full) (`src/engine/resources.ts`)
- [x] Conditions engine — apply/remove/tick conditions, exhaustion (2024 rules: -1 per level to d20) (`src/engine/conditions.ts`)

---

## Phase 3 — Wizards ✅ (3 / 3)

- [x] Character Creation Wizard — 7-step flow: Race → Class → Ability Scores (standard array / point buy / roll 4d6dl) → Background → Equipment → Spells → Review. Creates character + class + HP roll + initial state with inventory/spells (`src/screens/wizard/CreateWizardScreen.tsx` + 7 step components)
- [x] Level Up Wizard — 6-step flow: Choose Class → HP Roll (average or roll) → Features → ASI/Feat → Spells → Confirm. Updates class level and adds HP roll (`src/screens/wizard/LevelUpWizardScreen.tsx`)
- [x] Seed characters (4) — Elara (Lv2 Elf Wizard), Borin (Lv8 Dwarf Fighter), Lyra (Lv5 Rogue / Lv3 Warlock multiclass), Theron (Lv17 Human Paladin). Full inventory, spells, and class resources (`src/data/seedCharacters.ts`)

---

## Phase 4 — Pages ✅ (9 / 9)

Built directly from DDR v1 §3.4 decisions using DatabaseApp's existing design tokens/components as the starting point (DDR item 21 — no separate spec document).

- [x] Character Summary — header, stats, HP bar with tap-to-modify, conditions, rest buttons, multiclass header with +N collapse, Quick Access panel (`src/screens/sheet/SummaryScreen.tsx`)
- [x] Attributes — six ability cards in 2-column grid, rollable saves and skills (`src/screens/sheet/AttributesScreen.tsx`)
- [x] Resources — class resource pools with pip display, per-rest tracking (`src/screens/sheet/more/ResourcesScreen.tsx`)
- [x] Inventory — equipped/unequipped sections, equip/attune/charge/drop actions (`src/screens/sheet/InventoryScreen.tsx`)
- [x] Spellbook — spell slot tracker with use buttons, known spells with prepared toggle (`src/screens/sheet/SpellbookScreen.tsx`)
- [x] Features & Traits — all CharacterFeatures grouped by source (`src/screens/sheet/more/FeaturesScreen.tsx`)
- [x] Combat — AC, initiative roller, death saves, action economy tracker (action/bonus/reaction/surge) (`src/screens/sheet/CombatScreen.tsx`)
- [x] Notes — full CRUD with inline editor (`src/screens/sheet/more/NotesScreen.tsx`)
- [x] Companion stat sheet — monster stat block with context-aware ability roll badges, HP tracking, defenses, conditions. List + detail screens in More stack (`src/screens/sheet/more/CompanionsScreen.tsx`, `CompanionDetailScreen.tsx`)

---

## Phase 5 — Navigation & Quick Access ✅ (4 / 4)

- [x] react-navigation installed & configured — `@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs`. RootStackNavigator (CharacterList → CharacterSheet → CreateWizard → LevelUpWizard → ThemeEditor), SheetTabNavigator (5+More tabs), MoreStackNavigator (with Companions)
- [x] Bottom tab bar (5 pages + More) — themed, with icon system wired
- [x] Dual-pane page picker — custom `PagePicker` tab bar component with horizontal scroll (snap-to-tab), long-press dropdown modal showing all pages (`src/components/navigation/PagePicker.tsx`)
- [x] Quick Access — `QuickAccessPin` type, `quickAccessPins` in CharacterState, panel on Summary screen, pin/unpin via store, long-press to remove. Empty by default, player-pinned, no type restriction (`src/components/shared/QuickAccess.tsx`)

---

## Phase 6 — Theming & Polish ✅ (5 / 5)

- [x] Parchment & Grimoire locked theme presets (two presets from DatabaseApp — DDR correction 1: only two, not three)
- [x] CustomTheme model in schema — `customThemes` table (id, name, basedOn, tokens JSON, createdAt)
- [x] Duplicate-and-edit theme creation UX — ThemeEditorScreen modal: clone Parchment or Grimoire, rename, edit all 20 color tokens with hex input, live preview, save/update. Custom themes stored in DB, resolved by ThemeContext (`src/screens/ThemeEditorScreen.tsx`)
- [x] Multiclass header — "+N more" collapse in SummaryScreen: caps at 2 visible class lines, tap "+N more" to expand, tap "collapse" to collapse (DDR item 19)
- [x] **Icon system — 84 icons across 5 categories** — DDR item 18 resolved. Bard icon designed (harp). Race icons scrapped by decision. Icon component (`src/components/icons/Icon.tsx`) with `react-native-svg`, tab bar wired. Categories: spell-schools (9), monster-types (15), classes (14), menu (29), inventory-types (17)

---

## Phase 7 — Stores & Integration ✅ (5 / 5)

- [x] Zustand characterStore shell
- [x] characterStore wired to DB layer + engine — parallel data load, computed resolvedEffects/effectiveScores/maxHp via engine functions (`src/store/characterStore.ts`)
- [x] IAP / entitlement store shell (RevenueCat)
- [x] Settings store shell — hydrates from DB (`src/store/settingsStore.ts`)
- [x] Roll history — ActionRecord logging + DB-level auto-prune on insert (default 1000 rows per character), ring buffer in sessionStore (`src/store/sessionStore.ts`)

---

## Phase 8 — Review & Ship (1 / 4)

- [ ] Page-by-page review against seed characters — use DDR as reference, not a separate spec. Iterate visually per DDR item 21
- [ ] Character Summary layout pass — DDR item (a): now scrollable, dropped the no-scroll constraint. Confirm dual-pane half-width still holds. Layout the new widget set once a first build exists to react to
- [x] ~~**⚠️ Resolve icon audit (DDR item 18)**~~ — Resolved: Bard class icon designed (harp), Dragon monster-type icon designed (dragon head). Race icons scrapped (decision: race will not have icons). Full icon system implemented with 84 icons across 5 categories
- [ ] App Store / Play Store submission prep — screenshots, metadata, privacy policy, EAS build config

---

## Future Features (Beyond v1.0.0)

Scoped out of the initial release. Decisions are recorded but implementation is deferred.

| Feature | Description | Ref |
|---------|-------------|-----|
| **Cross-Device Sync** | AppSettings.syncEnabled and syncAccountIdentifier are in the schema but unused. Personal sync managers (iCloud, Google Drive) are stubbed. IAP "cloud sync" benefit doesn't apply yet | DDR item 6 |
| **Shared Campaign Server** | Phase A: LAN-hosted on DM's device (requires DM Mode). Phase B: hosted backend with subscription if the app gains traction. Sync client stubs already exist | DDR item 7 |
| **Monster Spell-Matching** | Monster cards show raw spell-name lists as plain text. Linking to compendium spell entries is deferred | DDR item 3 |
| **DatabaseApp Custom Theme Builder** | Full theme builder UI for DatabaseApp (beyond Heroes' duplicate-and-edit pattern) | DDR item 5 |
| **Source-Priority Dedupe UI** | No UI for source priority in v1. Hardcoded: Open5e > Compendium, homebrew exempt | DDR item 1 |
| **Homebrew & XML Import** | importManager handles only SRD seeding. User-uploaded homebrew JSON and XML compendium import are deferred | importManager.ts |
| **DM Mode** | Encounter engine, initiative tracker, monster management. Stubs exist (encounter.ts) but no implementation. Prerequisite for LAN campaign server | DDR v1 Phase 15 |

---

**Legend:** ✅ phase complete · 🔄 in progress · ⚠️ blocked / needs design session
