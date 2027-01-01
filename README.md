# DragonLedger_Heroes

For the Dragon Ledger App

## Custom content

[Writing your own content](docs/CUSTOM_CONTENT.md) explains how to write a class's or background's starting equipment so the Character Builder can read it.

## Building the app

The app uses Expo SDK 58 and React Native 0.88. It needs Node 22.13 or later on the 22 line, or 24.3 or later on the 24 line.

| Platform | Oldest version the app runs on | Needed to build |
|---|---|---|
| iPhone, iPad and Macs with Apple silicon | iOS and iPadOS 16.4 | Xcode 26.4 or later (checked with 27.3) and CocoaPods |
| Android | Android 7 | Android SDK 37 |

```bash
npm ci
npx expo prebuild --platform ios
npx expo run:ios --no-install
```

`expo prebuild` makes the whole `ios/` folder from `app.json` and installs its libraries. Git ignores the folder and the next prebuild replaces it, so native settings belong in `app.json`. Prebuild also changes the `ios` and `android` scripts in `package.json`; leave that change out of commits, because the end-to-end flows open the app in Expo Go.

RevenueCat (`react-native-purchases`) stays on version 11. Version 12 needs Swift Package Manager, which Expo SDK 58 only supports as a preview.

## Tests and CI

Every change passes the first three of these locally before its pull request is opened, whatever CI runs afterwards. The full set of end-to-end flows takes about 50 minutes, so it runs locally only at the end of a phase and for the v1.0.0 release. Every other change that touches a screen still runs the flows for that screen locally, because GitHub skips them. Run everything from the repo root:

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Types |
| `npm test` | Unit and screen tests (Jest) |
| `npm run test:node` | Database schema and migrations |
| `maestro test .maestro/settings.yaml` | One end-to-end flow, for the screen that changed (here Settings) |
| `maestro test .maestro` | All end-to-end flows on an iOS simulator, with [Maestro](https://maestro.mobile.dev) and the app open in Expo Go (`npx expo start --ios`) |

GitHub Actions ([ci.yml](.github/workflows/ci.yml)) has two jobs:

| Job | When it runs |
|---|---|
| **Type check and tests** (about 2 minutes) | Every pull request and every push to `main` |
| **E2E (Maestro, iOS simulator)** (over an hour) | Only pull requests with the `full-ci` label |

A pull request that **completes a phase** or **changes the version** must have the `full-ci` label, so the end-to-end flows have to pass before it merges. Other pull requests skip that job on GitHub. CI comes on top of the local checks and never replaces them.

Both jobs are required to merge into `main`; GitHub counts a skipped job as passed. Adding the label to an open pull request starts the flows.
