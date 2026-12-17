# Roadmap

## Next: make it run (needs a Mac)
1. `xcodegen generate`, fix compile errors in the app and widget targets.
2. Run on iPhone simulators (SE, 16, Pro Max) and a device; fix layout.
3. Accessibility pass: VoiceOver, Dynamic Type at AX5, Reduce Motion, Reduce Transparency, Increase Contrast.
4. Add XCUITest smoke tests: onboarding, favourite, save, editor export.
5. Install the real PR AI logo and app icon.

## Then
- Upload real renders into the Figma Artwork components.
- Landscape and desktop renders from the generator (it is resolution-independent), so format filters become meaningful.
- Free-form crop in the editor.
- SwiftData store behind `LibraryPersistence`; CloudKit `SyncEngine` with user-controlled sync.
- Reference AI backend (small serverless function) and an end-to-end test against one provider — only after cost approval.
- Localisation (strings are plain literals today; move to a String Catalog).

## Later
- iPad layout with sidebar; Mac app; these exist only as Figma concepts.
- Lock Screen widgets; interactive widget to shuffle.
- watchOS face companion, if Apple's APIs allow anything useful.

## Out of scope unless Apple changes the platform
- Setting the wallpaper from the app, or changing it automatically without a user-built Shortcut.
