# PR AI — Wallpaper Studio

*Make your screen yours.*

A native iOS wallpaper app: 40 original wallpapers in ten categories, with
Lock Screen and Home Screen previews, favourites, and one-tap saving to
Photos. It works fully offline and collects no data.

| | |
|---|---|
| Platform | iPhone, iOS 17.0 or later |
| Language | Swift 5 language mode, SwiftUI |
| Persistence | SwiftData (favourites and settings) |
| Dependencies | None. Apple frameworks only |
| Network | None. Everything ships in the app |

## What it does

- **Discover** — wallpaper of the day, recently added, curated collections,
  a category bar, a two-column gallery, and search by name, category or tag.
- **Categories** — Abstract, AMOLED, Nature, Space, Technology,
  Architecture, Minimalist, Luxury, Landscapes and Gradients.
- **Wallpaper detail** — edge-to-edge preview, name, category and
  resolution, simulated Lock Screen and Home Screen, favourite, save to
  Photos, share, and instructions for setting the wallpaper.
- **Favourites** — saved between launches; remove with the heart on a card.
- **Settings** — system, light or dark appearance, haptics on or off, how to
  set a wallpaper, about, privacy, and version.

iOS does not let apps change the system wallpaper. The app saves the image
to Photos and shows the steps to apply it; it never claims to set it.

## Build and run

You need a Mac with **Xcode 16 or later** (the project uses file-system
synchronised groups, which older versions cannot open). Xcode 26 also
compiles the iOS 26 Liquid Glass path; earlier versions fall back to
materials.

1. Open `PRAIWallpaperStudio.xcodeproj`.
2. Select the `PRAIWallpaperStudio` scheme and an iPhone simulator.
3. Press **Run** (⌘R).

To run on a device, select the `PRAIWallpaperStudio` target, open
**Signing & Capabilities**, and choose your team. Change the bundle
identifier (`com.prai.WallpaperStudio`) to one you own.

From the command line:

```sh
xcodebuild build \
  -project PRAIWallpaperStudio.xcodeproj -scheme PRAIWallpaperStudio \
  -destination 'platform=iOS Simulator,name=iPhone 16'
```

## Test

```sh
xcodebuild test \
  -project PRAIWallpaperStudio.xcodeproj -scheme PRAIWallpaperStudio \
  -destination 'platform=iOS Simulator,name=iPhone 16'
```

Or press ⌘U in Xcode. See [docs/TESTING.md](docs/TESTING.md) for what the
tests cover and the manual checks to do before a release. The `ios`
GitHub Actions workflow runs the same build and tests on every pull request
that touches this folder.

## Project layout

```
PRAIWallpaperStudio/
├── PRAIWallpaperStudio.xcodeproj
├── PRAIWallpaperStudio/            app target
│   ├── App/                        entry point, shared AppModel, tab bar
│   ├── Models/                     Wallpaper, categories, catalogue, SwiftData models
│   ├── Services/                   catalogue loading, images, favourites, settings, Photos, haptics
│   ├── ViewModels/                 Discover and detail screen state
│   ├── DesignSystem/               spacing, radii, motion, glass, zoom transition
│   ├── Components/                 cards, grid, chips, Lock/Home Screen overlays
│   ├── Views/                      one folder per screen
│   └── Resources/                  asset catalogue, catalog.json, wallpapers, privacy manifest
├── PRAIWallpaperStudioTests/       unit tests
├── PRAIWallpaperStudioUITests/     UI tests
├── Tools/                          asset generators and CI helper
└── docs/                           testing notes and App Store checklist
```

Any file added inside the three target folders joins that target
automatically; the project file lists no individual files.

### How the pieces fit

- `AppModel` is created once at launch and passed through the SwiftUI
  environment. It owns the catalogue and every service.
- `WallpaperCatalog` is a plain value with all the queries (filter, search,
  recently added, wallpaper of the day). It does no I/O, so it is easy to
  test.
- `WallpaperProviding` is the seam for wallpaper sources. Version one has
  one implementation, `BundledWallpaperProvider`.
- `WallpaperImageService` decodes images off the main thread, directly to
  the size needed, and caches them. Grids use pre-rendered thumbnails.
- `FavouritesStore` and `PreferencesStore` are the only code that touches
  SwiftData.
- `WallpaperSaver` holds the saving rules behind the `PhotoLibraryClient`
  protocol, so permission handling is tested without the Photos framework.

## Wallpapers

All 40 wallpapers are original. Each one is drawn by code in
`Tools/generate_wallpapers.py`; no photographs, stock images or third-party
artwork are involved, so there is nothing to license.

| | |
|---|---|
| Full images | 1290 × 2796 JPEG, `Resources/Wallpapers/Full/<id>.jpg` |
| Thumbnails | 430 × 932 JPEG, `Resources/Wallpapers/Thumbnails/<id>_thumb.jpg` |
| Metadata | `Resources/catalog.json` |
| Total size | about 12 MB |

To regenerate them, or after editing a design:

```sh
pip install -r Tools/requirements.txt
python3 Tools/generate_wallpapers.py                  # everything, about 2.5 minutes
python3 Tools/generate_wallpapers.py --only eclipse   # one wallpaper
```

### Adding a wallpaper from another source

1. Add a 1290 × 2796 JPEG as `Resources/Wallpapers/Full/<id>.jpg` and a
   430 × 932 thumbnail as `Resources/Wallpapers/Thumbnails/<id>_thumb.jpg`.
   File names must be unique across the app.
2. Add an entry to `Resources/catalog.json`.
3. Run the tests. `BundledCatalogTests` checks that every entry has both
   files and that the declared resolution matches the pixels.

If the wallpaper should survive regeneration, add it to the `WALLPAPERS`
list in the generator instead, because the generator rewrites `catalog.json`.

## App icon

`Tools/generate_app_icon.py` draws the 1024 × 1024 icon: two stacked
wallpaper cards on a dark field. It contains no PR AI logo, because no
brand artwork was supplied. Replace
`Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png` with official
artwork when it is available.

## Privacy and security

- No analytics, tracking, adverts, accounts or network requests.
- No API keys or credentials anywhere in the project.
- One permission: **add-only** Photos access, requested the first time the
  user taps Save. The app cannot read the photo library.
- If permission is refused, the app explains why it is needed and offers a
  button to Settings. Nothing else in the app depends on it.
- Favourites and settings are stored on the device with SwiftData.
- `PrivacyInfo.xcprivacy` declares no tracking, no collected data and no
  required-reason API use. The in-app Privacy screen says the same.

## Assumptions made

No brand assets, design guidelines, `SKILL.md` or `CLAUDE.md` existed in the
repository, so these choices were made and are easy to change:

| Choice | Value | Where to change it |
|---|---|---|
| Bundle identifier | `com.prai.WallpaperStudio` | Target build settings |
| Name under the icon | "Wallpaper Studio" | `INFOPLIST_KEY_CFBundleDisplayName` |
| Accent colour | System default | Add an `AccentColor` colour set |
| App icon | Wordless placeholder mark | `AppIcon.appiconset` |
| Devices | iPhone, portrait | `TARGETED_DEVICE_FAMILY`, orientations |
| Minimum iOS | 17.0 (needed for SwiftData) | `IPHONEOS_DEPLOYMENT_TARGET` |
| App Store category | Lifestyle | `INFOPLIST_KEY_LSApplicationCategoryType` |
| Spelling | British ("Favourites") | UI strings |

## Known limitations

- **English only.** Strings are not yet in a string catalogue.
- **iPhone only**, portrait only. Layouts adapt to width, but iPad is not a
  supported destination yet.
- **The name under the icon may be shortened** by iOS: "Wallpaper Studio" is
  longer than the Home Screen usually shows in full.
- **Previews are simulations.** The Lock Screen and Home Screen overlays
  imitate iOS; they do not reproduce depth effects, the user's own widgets,
  or their icon layout.
- **One resolution.** Every wallpaper is 1290 × 2796. iOS scales and crops
  it for other iPhone sizes.
- **Saving has no automated end-to-end test.** The saving rules are unit
  tested with a stand-in photo library; the real permission prompt needs a
  manual check (see the testing notes).
- **Favourites do not sync** between devices.
- **The app icon is a placeholder** until official PR AI artwork exists.
- **Swift 5 language mode.** The code uses `@MainActor` and `Sendable`
  throughout but has not been migrated to Swift 6 strict concurrency.

## Roadmap

None of this is built. The structure leaves room for it:

| Planned | Where it would plug in |
|---|---|
| AI-generated personalised wallpapers | A new `WallpaperProviding` source; generated files in the app's documents folder |
| Premium collections | A flag on `Wallpaper` or `WallpaperCollection`, checked with StoreKit |
| iCloud favourites sync | CloudKit-backed `ModelConfiguration` in `Persistence`; `FavouritesStore` is unchanged |
| Apple Watch companion | Share `Models/` and the catalogue through a Swift package |
| iPad support | Add iPad to the device family; grids already adapt to width |
| Seasonal collections | Date ranges on `WallpaperCollection`, filtered in `DiscoverViewModel` |
| Editing and colour customisation | A new screen pushed from the detail view; Core Image on the full-size file |

## More

- [docs/TESTING.md](docs/TESTING.md) — automated tests and manual checks
- [docs/APP_STORE_CHECKLIST.md](docs/APP_STORE_CHECKLIST.md) — what is left before submission
- [CLAUDE.md](CLAUDE.md) — working notes for AI coding assistants
