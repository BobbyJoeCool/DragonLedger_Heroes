# DragonLedger_Heroes

For the Dragon Ledger App

## Tests and CI

Run these from the repo root:

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Types |
| `npm test` | Unit and screen tests (Jest) |
| `npm run test:node` | Database schema and migrations |
| `maestro test .maestro` | End-to-end flows on an iOS simulator, with [Maestro](https://maestro.mobile.dev) and the app open in Expo Go (`npx expo start --ios`) |

GitHub Actions ([ci.yml](.github/workflows/ci.yml)) has two jobs:

| Job | When it runs |
|---|---|
| **Type check and tests** (about 2 minutes) | Every pull request and every push to `main` |
| **E2E (Maestro, iOS simulator)** (over an hour) | Only pull requests with the `full-ci` label |

A pull request that **completes a phase** or **changes the version** must have the `full-ci` label, so the end-to-end flows have to pass before it merges. Other pull requests skip that job, and their flows are run locally instead.

Both jobs are required to merge into `main`; GitHub counts a skipped job as passed. Adding the label to an open pull request starts the flows.
