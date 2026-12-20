# Architecture

## Shape

```
App/Horizon (SwiftUI views, AppModel)          App/HorizonWidget
        │                                             │
        └────────────── HorizonKit (Swift package) ───┘
```

Views are thin. `AppModel` (`@Observable`, main actor) is the composition root: it builds every service once and injects it. Its initialiser takes the bundle, key-value store, secret store, HTTP client and sync engine as parameters, so each can be replaced in tests and previews.

## Modules

| Module | Responsibility | Depends on |
| --- | --- | --- |
| HorizonCore | `Wallpaper`, `HexColor`, `ColorFamily`, `DeviceKind`, `CropMath` | — |
| HorizonSecurity | `ImageValidator`, `SafePath`, `Redaction`, `SecretStore`, `KeychainStore` | Core |
| HorizonNetworking | `HTTPClient`, HTTPS-only `URLSessionHTTPClient`, `RequestPolicy`, stub client | Core, Security |
| HorizonStorage | `StorageManager`: library and cache folders, usage, trimming, erase | Core, Security |
| HorizonCatalogue | Catalogue loading and validation, daily pick, related, collections, recommendations | Core |
| HorizonSearch | Local search, filters, synonyms, suggestions | Core |
| HorizonCollections | `Library` value type (favourites, collections, downloads, history) and JSON persistence | Core |
| HorizonDownloads | Validated copy of artwork into the offline library | Core, Security, Storage |
| HorizonImageProcessing | `Adjustments`, `EditHistory`, `PaletteExtractor`, Core Image renderer | Core |
| HorizonAI | Requests, validation, enhancement, provider protocol, demo and proxy providers, prompt library | Core, Networking, Security |
| HorizonSettings | Themes, settings, key-value persistence | Core |
| HorizonSync | Snapshot merge and the sync engine protocol | Core |
| HorizonDesignSystem | Tokens and SwiftUI theme helpers | Core, Settings |

Widgets live in the app's widget target; they depend on Catalogue and Core only.

## Decisions

**JSON files instead of SwiftData.** The brief lists SwiftData and CloudKit. The library is stored as one JSON document with atomic writes instead, because (a) it could be built and tested here without Apple frameworks, (b) the data is small — a few hundred identifiers — and (c) the `LibraryPersistence` protocol means a SwiftData or CloudKit store can replace it without touching views. A corrupt file is moved aside, not deleted. This is a deliberate deviation; SwiftData is on the roadmap.

**The catalogue is bundled.** No server is needed, the app works offline, and nothing can link to a broken image. The cost is app size (about 21 MB of artwork).

**AI behind a provider protocol.** `ImageGenerationProvider` has two implementations: `DemoProvider` (always fails with `demoMode`) and `ProxyProvider` (talks to a backend you host). New providers are added by conforming to the protocol; none may hold a provider key.

**Editing is non-destructive.** An edit is an `Adjustments` value. The renderer applies it to a 1400-pixel proxy while editing and to the original on export.

**Platform gating.** Pure logic compiles on Linux. Core Image, Security and SwiftUI code is wrapped in `#if canImport`. Liquid Glass uses `#if compiler(>=6.2)` plus `#available(iOS 26, *)`, falling back to materials.

## Data flow examples

- Favourite: view → `AppModel.toggleFavourite` → copy `Library`, mutate, assign, persist → Observation updates views.
- Daily pick: `CatalogueStore.wallpaperOfTheDay(on:)` — deterministic per calendar day, shuffled per cycle so nothing repeats until every wallpaper has been shown. The widget calls the same function.
- Generate: view → `GenerationService.generate` → validate → consent check → provider → `ImageValidator` on every returned image.

## Concurrency

Value types and `Sendable` services. Image decoding and rendering run in detached tasks; UI state is main-actor. The package builds without warnings in Swift 5 language mode on the 6.1 compiler; strict Swift 6 concurrency has not been enabled.
