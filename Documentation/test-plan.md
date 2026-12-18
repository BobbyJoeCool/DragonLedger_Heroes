# Test Plan — DragonLedger Heroes

**Issue:** #ISSUE · **Status:** planned · **Written:** 2026-11-18

## Where things stand

- **Unit tests:** one file, `src/tests/db/schema.test.ts`, run with `npm run test:node` (pure Node, validates the schema SQL). `npm test` uses the `jest-expo` preset with `passWithNoTests`, so it currently passes with nothing to run.
- **No tests:** the rules engine (`src/engine/`, about 1,300 lines of pure functions), SRD import and transforms (`src/data/`), the database layer (`src/db/characterDb.ts`, `contentDb.ts`), the Zustand stores, purchases, and every screen and wizard step.
- **End-to-end:** none.
- Several files are one-line stubs (`encounter.ts`, `movement.ts`, `campaignDb.ts`, `rollHistoryDb.ts`, the `sync/` folder, `paywalls.ts`, `syncStore.ts`). They get tests when they're implemented, not now.

## Goal

Unit tests for every implemented module and E2E tests for every user-facing flow, per `CLAUDE.md`.

## Tooling

| Layer | Tool | Location | Command |
|---|---|---|---|
| Pure logic (engine, transforms, schema) | Jest, Node config (`jest.node.config.js`) | `src/tests/**` | `npm run test:node` |
| Components, screens, stores | Jest with `jest-expo` + React Native Testing Library (both installed) | `src/**/__tests__/` | `npm test` |
| E2E | Maestro | `e2e/maestro/*.yaml` | `maestro test e2e/maestro` |

Widen `jest.node.config.js`'s `testMatch` to cover `src/tests/engine/**` and `src/tests/data/**`. Maestro is the usual E2E choice for Expo apps and needs no native code changes; it runs against a dev build in the iOS simulator or an Android emulator. Claude asks Bob before installing Maestro.

## Unit tests to write

### Rules engine (`src/engine/`): highest priority

1. `dice.ts`: notation parsing (`1d20+5`, `2d6`, `d%`, invalid input); results stay within range (seeded RNG); advantage/disadvantage.
2. `abilities.ts`: score → modifier for every score 1–30; saving throws and skills with and without proficiency; proficiency bonus by level.
3. `hp.ts`: damage, healing capped at max, temporary HP absorbs damage first, dropping to 0, massive-damage death.
4. `combat.ts`: attack bonus, AC calculation, initiative.
5. `conditions.ts`: applying, stacking and removing conditions and their effects.
6. `resources.ts`: spending and recovering on short and long rests.
7. `spells.ts`: slots by class and level, spending, upcasting, prepared vs. known spells.
8. `inventory.ts`: add, remove, equip, carrying weight, attunement limit.
9. `mechanicalEffects.ts` (313 lines): each effect type applied and removed; effects from several sources combine correctly.

### Data (`src/data/`)

1. `srdTransforms.ts` (777 lines): each transform, run on small Open5e fixture records (a race, class, background, spell, item, monster) → the app's types, including missing optional fields.
2. `importManager.ts`: import on an empty database, re-import is idempotent, a bad record is reported and doesn't abort the import.
3. `seedCharacters.ts`: the seed characters are valid against the character type and the engine.

### Database (`src/db/`)

`characterDb.ts` and `contentDb.ts`: run against an in-memory SQLite in Node (better-sqlite3 behind a small adapter matching the `expo-sqlite` calls they use), using the real `schemaSql.ts`: create, read, update and delete a character; content queries by type and name.

### Stores, purchases, theme

1. `characterStore`, `sessionStore`, `settingsStore`, `entitlementStore`: actions update state; persistence calls go to the (mocked) database.
2. `purchases/entitlements.ts` and `purchaseManager.ts`: which features each entitlement unlocks; purchase success, cancel and failure, with the store SDK mocked.
3. `theme/tokens.ts` and `ThemeContext`: the default theme; custom themes from the Theme Editor apply.

### Components and screens (React Native Testing Library)

1. Shared components: `HpBar` (percentages, 0 HP, temp HP), `StatBox`, `Badge`, `Card`, `SectionHeader`, `QuickAccess`, `PagePicker`, `Icon`.
2. Sheet screens: `Summary`, `Attributes`, `Combat` (apply damage and healing), `Inventory`, `Spellbook` (cast spends a slot), and the More screens (`Companions`, `CompanionDetail`, `Features`, `Notes`, `Resources`).
3. Wizards: `WizardState` reducer; each step of the Create wizard (race, class, background, ability scores including point-buy limits, equipment, spells, review); the Level Up wizard.

## E2E tests to write (Maestro)

1. `create-character.yaml`: run the Create wizard end to end; the character appears in the list.
2. `sheet-navigation.yaml`: open a character; visit every tab and the More menu.
3. `combat.yaml`: take damage, heal, add temp HP, drop to 0; the HP bar updates.
4. `spells.yaml`: cast a spell; the slot is spent; a long rest restores it.
5. `inventory.yaml`: add, equip and remove an item.
6. `level-up.yaml`: level up; HP and features update.
7. `theme.yaml`: change the theme in the Theme Editor; it persists after an app restart.
8. `delete-character.yaml`: delete a character with confirmation.

Each flow starts from a cleared app state (`clearState: true`) with SRD content imported from a fixture.

## Order of work

1. Claude widens the Node Jest config and writes the engine tests.
2. Claude writes the `srdTransforms` and `importManager` tests on fixtures.
3. Claude adds the SQLite adapter and writes the database tests.
4. Claude writes the store, purchase and theme tests.
5. Claude writes the component, screen and wizard tests.
6. Claude sets up Maestro (Bob installs the simulator/emulator if missing) and writes the E2E flows.
7. Claude updates `CLAUDE.md` with the E2E command.

## Done when

- `npm run test:node` and `npm test` pass with real tests (`passWithNoTests` removed).
- `maestro test e2e/maestro` passes on a dev build.
