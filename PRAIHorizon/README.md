# PR AI — Horizon

*A new perspective. Every day.*

Horizon is a wallpaper and personalisation app for iPhone (iPad and Mac are planned). This folder holds the design source, the artwork, a tested Swift package and the SwiftUI app sources.

> **Status, plainly.** The Swift package builds and its 56 unit tests pass on Linux (Swift 6.1). The SwiftUI app, widget and App Intents have been syntax-checked only: they have **not** been compiled or run in Xcode, because no Mac was available. Expect to fix compile errors on first build. See [TESTING.md](TESTING.md).

## What is here

| Path | Contents |
| --- | --- |
| `Resources/Wallpapers/` | 62 original wallpapers (1290 × 2796 JPEG), thumbnails and `catalogue.json` |
| `Tools/wallpaper-generator/` | The Python program that renders every wallpaper |
| `Packages/HorizonKit/` | Swift package: 13 modules of app logic, with tests |
| `App/Horizon/` | SwiftUI iPhone app |
| `App/HorizonWidget/` | "Wallpaper of the Day" widget |
| `project.yml` | XcodeGen project definition |
| Figma | [PR AI — Horizon](https://www.figma.com/design/1i5A3coxxDbzHIH7jEnYzm) — tokens, components, 10 iPhone screens, prototype |

## Build

Requires a Mac with Xcode 16 or later.

```sh
brew install xcodegen
cd PRAIHorizon
xcodegen generate
open Horizon.xcodeproj      # set your signing team, then run the Horizon scheme
```

Run the package tests anywhere Swift is installed:

```sh
cd PRAIHorizon/Packages/HorizonKit && swift test
```

Regenerate the artwork (Python 3 with numpy and Pillow):

```sh
python3 Tools/wallpaper-generator/generate.py --out Resources/Wallpapers
```

## Brand assets

No PR AI logo files could be reached from the build environment, so the app and the Figma file use a **temporary text wordmark** ("PR AI" over "Horizon" with a horizon line) and a temporary app icon. To install the real identity: add the logo to `App/Horizon/Assets.xcassets`, replace `AppIcon-temporary.png`, and swap the `Wordmark` view and the Figma Brand page. Keep the supplied colours and proportions.

## Things Horizon deliberately does not do

- It does not set your wallpaper. iOS gives apps no way to do that. Horizon saves the image and shows you where to choose it; a Shortcuts action is provided for people who want to automate it themselves.
- It does not generate AI images out of the box. AI Studio runs in a labelled demo mode until you connect your own backend ([API_SETUP.md](API_SETUP.md)).
- It does not sync. The iCloud switch is disabled and says so.
- It collects no analytics and has no account.

## Documents

[ARCHITECTURE](ARCHITECTURE.md) · [DESIGN_SYSTEM](DESIGN_SYSTEM.md) · [FIGMA_HANDOFF](FIGMA_HANDOFF.md) · [FEATURES](FEATURES.md) · [ROADMAP](ROADMAP.md) · [SECURITY](SECURITY.md) · [PRIVACY](PRIVACY.md) · [API_SETUP](API_SETUP.md) · [ASSET_LICENSES](ASSET_LICENSES.md) · [TESTING](TESTING.md) · [PROGRESS](PROGRESS.md) · [CHANGELOG](CHANGELOG.md) · [APP_STORE_CHECKLIST](APP_STORE_CHECKLIST.md) · [SKILLS_INVENTORY](SKILLS_INVENTORY.md) · [CLAUDE](CLAUDE.md)
