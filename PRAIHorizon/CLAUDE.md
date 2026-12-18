# Working on Horizon

Guidance for AI coding agents and new contributors. Scope: the `PRAIHorizon/` folder only. The rest of this repository is an unrelated Python project; do not change it for Horizon work.

## Commands

- Package tests: `cd Packages/HorizonKit && swift test` (Linux or macOS).
- Without a local toolchain: `docker run --rm -v "$PWD":/app -w /app/Packages/HorizonKit swift:6.1-noble swift test` from `PRAIHorizon/`.
- Syntax-check app sources on Linux: `swiftc -parse App/**/*.swift`. This does not type-check SwiftUI.
- Xcode project: `xcodegen generate` (macOS only).
- App build and simulator UI tests run in GitHub Actions (`.github/workflows/horizon-ios.yml`) on pull requests touching `PRAIHorizon/`. UI tests live in `App/HorizonUITests`; the app honours `-uitest-reset` and `-uitest-skip-onboarding` in debug builds only.
- AI backend: `cd Backend && npm test && npm run test:db` (Node 22.18+, PostgreSQL server binaries). It is not deployed; deploying or adding a provider key needs the owner's approval.
- Artwork: `python3 Tools/wallpaper-generator/generate.py --out Resources/Wallpapers`. Use `--preview` and `contact_sheet.py` to review before committing.

## Rules that are easy to break

1. **Never claim the wallpaper can be set by the app.** Any preview of a lock or home screen must be labelled as simulated.
2. **Demo mode never returns an image.** `DemoProvider` throws `GenerationError.demoMode`; a test enforces this. Do not add sample "generated" images.
3. **No secrets in the app.** Provider keys live on the backend. The app knows only an HTTPS URL (`HorizonAIProxyURL`) and an optional per-install token in the Keychain.
4. **Reference photos need consent.** `GenerationService.generate` refuses a reference image unless `consentToUpload` is true.
5. **Validate every image from outside** with `ImageValidator` before decoding or writing it.
6. **Do not mark a test as passed unless it ran.** Update TESTING.md with what actually executed.
7. **Artwork must be original.** Only add wallpapers produced by the generator or files with a licence recorded in ASSET_LICENSES.md.
8. Logic goes in `HorizonKit` (testable on Linux); views stay thin. Code needing Apple frameworks sits behind `#if canImport(...)`.
9. British English in user-facing copy ("favourite", "colour").

## Layout

See ARCHITECTURE.md. Tokens in `HorizonDesignSystem` mirror the Figma variables; change both together and keep `testTokensMatchTheFigmaScale` and `testEveryThemeIsLegible` green.
