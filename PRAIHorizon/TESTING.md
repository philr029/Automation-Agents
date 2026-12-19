# Testing

Only what actually ran is listed as run.

## Executed

| What | How | Result |
| --- | --- | --- |
| HorizonKit unit tests | `swift test`, Swift 6.1.3, Linux x86-64 (Docker `swift:6.1-noble`) | **56 tests, 0 failures, 0 skipped** |
| Wallpaper generation | `generate.py`, all 62 entries at 1290 × 2796 | 62 rendered; reviewed on contact sheets over two passes |
| Bundled catalogue against the brief | Unit test: ≥ 50 wallpapers, every category populated, unique titles, 5-colour palettes | Pass |
| A bundled JPEG through `ImageValidator` | Unit test | Pass |
| HorizonKit unit tests on macOS | `swift test`, Swift 6.3.3, GitHub Actions `macos-latest` runner | **56 tests, 0 failures** |
| App, widget, App Intents and UI test target compile | `xcodegen generate`, then `xcodebuild` for the iOS Simulator, Xcode 26.6 | Build succeeded (one access-level error fixed first) |
| UI tests in the iOS Simulator | `xcodebuild test`, iPhone 17 Pro simulator, 8 tests in `App/HorizonUITests` | **8 tests, 0 failures**; 22 screenshots reviewed |
| AI backend handler (`Backend/`) | `npm test`, Node 22.23, fake provider | **14 tests, 0 failures** |
| AI backend usage counters | `npm run test:db`, throwaway PostgreSQL 16: limits, release, tidy-up, permissions, 20-way concurrency race | Pass |
| Figma | Scripts returned success; screens checked by screenshot; prototype interactions read back on creation | 26 interactions created; 14 image uploads returned success and were checked by screenshot |

### Unit test coverage by area

Colour parsing, contrast and families · crop maths for every device · image validation (format, size, pixel limits, bomb guard) · path safety and file-name sanitising · log redaction · HTTPS-only policy · storage usage, cache trim and erase · catalogue validation · daily pick stability and no-repeat cycle · related, colour matching, curated, time-of-day and seasonal collections · recommendations · search, synonyms, natural-language colour and brightness, filters, suggestions · favourites, collections, covers, history, pruning · JSON persistence and corrupt-file recovery · offline save and rejection of non-images · sync merge · adjustments clamping, rotation, output size, undo/redo · palette extraction · prompt validation and enhancement · demo mode never succeeds · proxy success, token header, consent gate, error mapping, invalid image rejection · prompt library · privacy defaults · theme contrast for all nine themes · tolerant settings decoding · tokens match the Figma scale.

### What the simulator UI tests cover

First-launch onboarding through to Discover · opening the wallpaper of the day, favouriting it and finding it in the Library · details sheet · Preview Studio opens and is labelled as simulated · "how to set" guide · editor opens, undo starts disabled and enables after an edit · Explore search returns results while typing and shows the empty state for nonsense · AI Studio shows "Demo mode" with generation disabled · Settings lists all nine themes and a theme can be changed · Save to Photos completes after the system prompt and shows "Saved to Photos".

They run on every pull request that touches `PRAIHorizon/` (`.github/workflows/horizon-ios.yml`) and upload their screenshots as the `horizon-ui-screenshots` artifact.

Problems found from the screenshots and fixed: the simulated lock-screen clock wrapped because it included AM/PM; the device picker labels were cut off; search suggestions hid the results while typing; the viewer title was hard to read on pale artwork.

## Not executed

| What | Why | Risk |
| --- | --- | --- |
| Running on a physical iPhone | No device available to the build environment | Performance, haptics and real Photos library behaviour unverified |
| Widget on the Home Screen, App Shortcuts actions | They compile; no automated test adds the widget or runs the actions | Runtime behaviour unverified |
| Liquid Glass appearance | Compiles and runs on the iOS 26 simulator; judged only from small screenshots | Fine detail unreviewed |
| iPad layout | UI tests run on iPhone only | Unverified |
| Core Image renderer output | Editor runs in the simulator, but filter results are not asserted | Parameter mapping is unit-tested |
| Editor export, share sheet, PhotosPicker, collections management, erase all data | Not covered by the UI tests | Unverified |
| `KeychainStore`, `URLSessionHTTPClient` live paths | No backend | Covered only through in-memory and stub substitutes |
| Accessibility audit (VoiceOver, largest text sizes) | Needs a person listening and looking | Labels are in code and used by the UI tests, but unheard |
| Performance profiling | Needs Instruments on a device | Unmeasured |
| Live AI generation | Backend is deployed but has no provider key; validation and routing checked on the live endpoint | App and backend each tested against stubs only; the real provider's request format and the Supabase deployment are unverified |
| Strict Swift 6 concurrency | Not enabled | Possible `Sendable` warnings |

## Still to check by hand — checklist

1. `xcodegen generate`; set your signing team; run on an iPhone.
2. `Cmd-U` runs the UI tests locally.
3. First run: splash → onboarding → Discover. Skip works at every step.
4. Open a wallpaper: zoom, swipe, hide controls, favourite, save (permission prompt reads correctly), share.
5. Preview Studio on each surface; editor sliders, undo/redo, export.
6. AI Studio shows the demo banner and a disabled Generate button.
7. Library: create, rename, delete a collection; offline toggle; clear history.
8. Settings: each theme; erase all data.
9. Add the widget; run both Shortcuts actions.
10. Accessibility Inspector audit; VoiceOver through every screen; largest text size.
11. Instruments: memory while paging through full-screen wallpapers.
