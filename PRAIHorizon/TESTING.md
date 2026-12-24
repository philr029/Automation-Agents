# Testing

Only what actually ran is listed as run.

## Executed

| What | How | Result |
| --- | --- | --- |
| HorizonKit unit tests | `swift test`, Swift 6.1.3, Linux x86-64 (Docker `swift:6.1-noble`) | **56 tests, 0 failures, 0 skipped** |
| Wallpaper generation | `generate.py`, all 62 entries at 1290 × 2796 | 62 rendered; reviewed on contact sheets over two passes |
| Bundled catalogue against the brief | Unit test: ≥ 50 wallpapers, every category populated, unique titles, 5-colour palettes | Pass |
| A bundled JPEG through `ImageValidator` | Unit test | Pass |
| App, widget and intent sources | `swiftc -parse` (syntax only) | No syntax errors |
| Figma | Scripts returned success; screens checked by screenshot; prototype interactions read back on creation | 26 interactions created; 14 image uploads returned success and were checked by screenshot |

### Unit test coverage by area

Colour parsing, contrast and families · crop maths for every device · image validation (format, size, pixel limits, bomb guard) · path safety and file-name sanitising · log redaction · HTTPS-only policy · storage usage, cache trim and erase · catalogue validation · daily pick stability and no-repeat cycle · related, colour matching, curated, time-of-day and seasonal collections · recommendations · search, synonyms, natural-language colour and brightness, filters, suggestions · favourites, collections, covers, history, pruning · JSON persistence and corrupt-file recovery · offline save and rejection of non-images · sync merge · adjustments clamping, rotation, output size, undo/redo · palette extraction · prompt validation and enhancement · demo mode never succeeds · proxy success, token header, consent gate, error mapping, invalid image rejection · prompt library · privacy defaults · theme contrast for all nine themes · tolerant settings decoding · tokens match the Figma scale.

## Not executed

| What | Why | Risk |
| --- | --- | --- |
| Compiling the app and widget | No macOS or Xcode available | **High**: type errors are likely on first build |
| Running on simulator or device | Same | Layout, gestures and navigation are unverified |
| Core Image renderer (`ImageRenderer`) | Apple-only framework | Filter output unverified; parameter mapping is unit-tested |
| `KeychainStore`, `URLSessionHTTPClient` live paths | Apple-only or network | Covered only through in-memory and stub substitutes |
| Photos saving, share sheet, PhotosPicker | Device only | Unverified |
| Widget timeline, App Intents | Device only | Unverified |
| Liquid Glass (`glassEffect`) on iOS 26 | Needs Xcode 26 | API usage unverified; fallback path exists |
| UI tests, snapshot tests | No simulator | None exist yet |
| Accessibility audit (VoiceOver, AX text sizes) | Device only | Labels and traits are in code but unheard |
| Performance profiling | Device only | Downsampling and caching are in place but unmeasured |
| Live AI generation | No backend, no approval to spend | Contract tested against a stub only |
| Strict Swift 6 concurrency | Not enabled | Possible `Sendable` warnings |

## Verify in Xcode — checklist

1. `xcodegen generate`; build the Horizon scheme; fix errors.
2. `Cmd-U` the package tests on macOS (a second platform).
3. First run: splash → onboarding → Discover. Skip works at every step.
4. Open a wallpaper: zoom, swipe, hide controls, favourite, save (permission prompt reads correctly), share.
5. Preview Studio on each surface; editor sliders, undo/redo, export.
6. AI Studio shows the demo banner and a disabled Generate button.
7. Library: create, rename, delete a collection; offline toggle; clear history.
8. Settings: each theme; erase all data.
9. Add the widget; run both Shortcuts actions.
10. Accessibility Inspector audit; VoiceOver through every screen; largest text size.
11. Instruments: memory while paging through full-screen wallpapers.
