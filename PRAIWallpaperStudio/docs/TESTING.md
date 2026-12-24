# Testing

## Running

In Xcode, press ⌘U. From the command line:

```sh
xcodebuild test \
  -project PRAIWallpaperStudio.xcodeproj -scheme PRAIWallpaperStudio \
  -destination 'platform=iOS Simulator,name=iPhone 16'
```

Add `-only-testing:PRAIWallpaperStudioTests` for unit tests alone, or
`-only-testing:PRAIWallpaperStudioUITests` for UI tests alone.

The `ios` GitHub Actions workflow does the same on a macOS runner for every
pull request that touches the app, and uploads logs, result bundles and UI
test screenshots as the `ios-results` artifact.

## Unit tests (`PRAIWallpaperStudioTests`)

| File | What it checks |
|---|---|
| `WallpaperCatalogTests` | Category filtering, search (case, accents, multiple words, partial words), recently added, collections, wallpaper of the day, JSON decoding and its failure cases |
| `BundledCatalogTests` | The shipped catalogue: 30–50 wallpapers, every category populated, unique IDs, every image and thumbnail present, portrait, declared resolution matches the pixels, collections reference real wallpapers |
| `WallpaperImageServiceTests` | Thumbnails load and are cached, full images decode no larger than asked, missing images return nothing |
| `FavouritesStoreTests` | Add, remove, toggle, ordering, and survival across a relaunch using an on-disk store |
| `PreferencesStoreTests` | Defaults, persistence across a relaunch, a single settings row, reset, colour-scheme mapping |
| `WallpaperSaverTests` | Photos permission: already allowed, first-time prompt, declined, previously denied, restricted, missing image, library failure |
| `ViewModelTests` | Discover filtering, search and featured selection; detail save success, denial and retry |
| `AppModelTests` | A missing catalogue leaves an empty app rather than a crash; favourites resolve against the catalogue |

Photos is never touched in unit tests: `WallpaperSaver` talks to a
`PhotoLibraryClient`, and tests supply their own.

## UI tests (`PRAIWallpaperStudioUITests`)

Each test launches the app with favourites and settings cleared.

- Launch shows Discover with the wallpaper of the day
- Every tab opens its screen
- All ten categories are listed, and one opens
- A category chip filters the gallery
- Search finds a wallpaper by name
- Detail shows name, resolution, actions, and both previews
- The apply guide opens and explains the steps
- Favourites starts empty and links back to Discover
- A favourite survives quitting and relaunching, and can be removed
- Settings: appearance, haptics, privacy, about, version

## Not automated — check by hand before a release

Run these on a real iPhone where possible.

**Saving to Photos**
- [ ] First save shows the system prompt, and it asks only to *add* photos
- [ ] Allow: the image appears in Photos at 1290 × 2796
- [ ] Don't Allow: the app shows its explanation with an Open Settings button
- [ ] After enabling access in Settings, saving works without restarting
- [ ] Following the in-app steps really does set the wallpaper

**Sharing**
- [ ] The share sheet opens with a preview and can send the full image

**Appearance**
- [ ] System, Light and Dark each apply at once and survive a relaunch
- [ ] Every screen is legible in both light and dark

**Screen sizes**
- [ ] Smallest supported iPhone (for example iPhone SE): nothing clipped
- [ ] Largest iPhone: grids and the detail panel look balanced
- [ ] Lock Screen and Home Screen previews line up on both

**Accessibility**
- [ ] Largest Dynamic Type size: no truncated controls
- [ ] VoiceOver reads every card, button and step sensibly
- [ ] Reduce Motion replaces slides and zooms with fades

**Offline**
- [ ] In Airplane Mode, every screen and action works

**Performance** (Instruments, on a device)
- [ ] Scrolling the gallery stays smooth
- [ ] Memory stays flat when opening and closing many wallpapers
- [ ] No leaks reported after a few minutes of use

**Haptics**
- [ ] Present when favouriting, saving and changing selection
- [ ] Absent when switched off in Settings

## Verification status of this first version

The project was written in a Linux environment without Xcode. Its checks
were:

- every Swift file syntax-checked with the Swift 6.1 compiler on Linux;
- the platform-independent logic and its unit tests compiled and run on
  Linux;
- the full build, unit tests and UI tests run by the `ios` workflow on a
  macOS runner.

Everything in the "by hand" list above is still to do.
