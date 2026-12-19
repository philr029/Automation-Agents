# Changelog

## 0.1.0 — unreleased

First drop. Not yet built in Xcode.

### Added
- 62 original procedurally generated wallpapers across 20 categories, with generator and catalogue.
- HorizonKit Swift package: 13 modules, 56 unit tests.
- SwiftUI iPhone app sources: splash, onboarding, Discover, Explore, viewer, Preview Studio, AI Studio (demo mode), editor, library, settings.
- "Wallpaper of the Day" widget and two App Shortcuts.
- XcodeGen project definition, asset catalogue, temporary icon and wordmark.
- Figma file: variables (primitives, semantic Light/Dark, nine themes, layout), text and effect styles, 12 components, 28 icons, 10 iPhone screens, light examples, iPad and Mac concepts, App Store frames, 26-interaction prototype, documentation pages.
- Project documentation.

- AI backend source (`Backend/`): Supabase Edge Function with daily and per-caller limits, 14 handler tests and database tests. Deployed to Supabase without a provider key.

### Removed
- The earlier `PRAIWallpaperStudio/` app and its workflow, replaced by Horizon. Both remain in the git history.

### Changed during development
- Arctic and Lavender theme accents darkened to pass 4.5:1 contrast.
- Search no longer ranks the "Seasonal" category for the query "sea".

### Verified on macOS
- App, widget and App Intents compile with Xcode 26.6; 8 simulator UI tests pass in CI.
- Fixed from simulator screenshots: preview clock wrapping, cut-off device picker labels, search results hidden while typing, low-contrast viewer title.

### Known limitations
See TESTING.md ("Not executed") and FEATURES.md.
