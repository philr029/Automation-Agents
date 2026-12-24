# Features

Legend: **Built** = source written; logic marked *(tested)* is covered by passing unit tests. Nothing in the UI has been run on a device yet (see TESTING.md).

## Splash and onboarding
- Built: animated splash (rising light, wordmark), shortened to a fade under Reduce Motion.
- Built: five-step onboarding — welcome, categories, colours and brightness, styles, main device — with Skip on every step. Choices feed recommendations *(tested)* and stay on the device.

## Discover
- Built: wallpaper of the day *(tested: stable per day, no repeats within a cycle)*, "For you" recommendations *(tested)*, time-of-day and seasonal collections *(tested)*, eight curated collections, new additions, recently viewed.
- Not built: "trending". There is no usage data to rank by, and inventing it would be fake data.
- Seasons follow northern-hemisphere months.

## Explore
- Built: 20 categories, search with colour, mood and brightness words ("dark blue", "calm", "amoled") *(tested)*, suggestions *(tested)*, filters for colour, brightness, style, orientation, aspect ratio and resolution *(tested)*.
- Honest limit: the gallery is all portrait 1290 × 2796, so orientation, aspect and resolution filters currently narrow to all or nothing. The filter sheet says so.

## Wallpaper viewer
- Built: full-screen paging, pinch and double-tap zoom, tap to hide controls, favourite, save to Photos (add-only permission), share, details (artist, resolution, size, licence), palette with colour matching *(tested)*, related wallpapers *(tested)*, add to collection, keep offline *(tested)*.

## Preview Studio
- Built: simulated iPhone Lock Screen and Home Screen, iPad, Mac and an Apple Watch concept; live clock, widget and icon placeholders; drag to reposition; dim and blur options.
- Every preview is labelled as simulated. "Depth effect" is not simulated because it cannot be reproduced honestly without subject segmentation.
- The Watch view is a concept only; there is no watchOS app.

## Setting a wallpaper
- iOS has no API for an app to set the wallpaper. Horizon saves the image and shows the steps in Settings.
- Built: "Get Wallpaper of the Day" App Intent returning an image file. A person can chain it with Apple's "Set Wallpaper Photo" action in a Shortcuts automation. Horizon does not do this for them.

## AI Studio
- Built: prompt, on-device prompt enhancement with a preview of exactly what will be sent *(tested)*, negative prompt, 8 style presets, colour selection, 4 aspect ratios, 3 resolution tiers, 1–4 variations, reference image with explicit consent *(tested)*, saved prompts and history *(tested)*, regenerate, upscale, cancel.
- **Demo mode by default.** With no backend configured the Generate button is disabled and a banner explains why. No sample result is ever shown *(tested)*.
- Live generation requires your own backend (API_SETUP.md) and has not been exercised against a real provider.

## Editor
- Built: brightness, contrast, saturation, exposure, temperature, blur, vignette, grain, five gradient overlays, rotate, crop to device aspect, undo/redo *(tested)*, hold to compare with the original, save a copy, share. Non-destructive.
- Not built: free-form crop handles.

## Library
- Built: favourites, collections (create, rename, delete, cover, search) *(tested)*, offline library, history with clear. Stored as JSON on device with corruption recovery *(tested)*.

## Personalisation and settings
- Built: nine themes *(contrast tested)*, dynamic accent *(tested)*, haptics toggle, in-app Reduce Motion, storage usage and cache clearing *(tested)*, export data, erase all data, replay onboarding.
- iCloud sync: switch shown disabled with an explanation. Merge logic exists *(tested)*; no CloudKit engine yet.

## Widget and intents
- Built: small, medium and large "Wallpaper of the Day" widget; two App Shortcuts.

## Accessibility
- Built: Dynamic Type text styles, VoiceOver labels, hints and custom actions, 44 pt targets, Reduce Motion and Reduce Transparency handling, tested colour contrast for themes.
- Not verified: a VoiceOver pass and largest-text-size layout check on a device.
