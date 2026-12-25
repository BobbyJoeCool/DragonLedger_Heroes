# DragonLedger_Heroes

For the Dragon Ledger App

## Custom content

[Writing your own content](docs/CUSTOM_CONTENT.md) explains how to write a class's or background's starting equipment so the Character Builder can read it.

## Tests and CI

Every change passes all of these locally before its pull request is opened, whatever CI runs afterwards. Run them from the repo root:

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

A pull request that **completes a phase** or **changes the version** must have the `full-ci` label, so the end-to-end flows have to pass before it merges. Other pull requests skip that job on GitHub. CI comes on top of the local run and never replaces it.

Both jobs are required to merge into `main`; GitHub counts a skipped job as passed. Adding the label to an open pull request starts the flows.
