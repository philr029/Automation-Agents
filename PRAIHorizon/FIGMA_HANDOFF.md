# Figma handoff

File: [PR AI — Horizon](https://www.figma.com/design/1i5A3coxxDbzHIH7jEnYzm) (in the owner's Figma drafts).

## Pages

| Page | Contents | State |
| --- | --- | --- |
| 00 Project overview | Purpose, page index, principles | Done |
| 01 Brand guidelines | Temporary wordmark, voice, 14 vector artwork components | Logo pending |
| 02 Design foundations | Spacing, radius, elevation, layout | Done |
| 03 Colour system | Primitives, semantic Light/Dark, nine themes | Done |
| 04 Typography | 14 text styles | Done |
| 05 Components | 12 components / component sets | Done |
| 06 Icons | 28 icons | Done |
| 07 Motion guidelines | Timing table and patterns | Done |
| 08 iPhone screens | 10 dark screens, 4 light examples, prototype wiring | Done |
| 09 iPad screens | Discover, Explore | Concept |
| 10 macOS screens | Gallery window | Concept |
| 11 Prototypes | Flow map (interactions live on page 08) | Done |
| 12 Developer handoff | Token, component and screen mapping | Done |
| 13 App Store marketing | Three frames | Draft |

## How it is built

- Auto Layout throughout; spacing and radii bound to variables.
- Colours bound to semantic variables; frames set an explicit Light or Dark mode.
- Variables carry code syntax for iOS (`HZSpacing.lg`, `Color.hz…`) and web.
- Components expose variant and text/instance-swap properties.
- Prototype: 26 interactions, two flows ("First run", "Returning user"). Press Present on page 08.

## Known gaps

1. **Artwork is vector, not the real renders.** Uploading the JPEGs to Figma was blocked by this environment's network policy. The 14 `Artwork/*` components are gradient studies of real wallpapers with the same names. To replace them, select an Artwork component and set its fill to the matching file in `Resources/Wallpapers/thumb/`.
2. **Serif stand-in.** New York is not available to the Figma API here; Newsreader Medium stands in.
3. **Logo.** Temporary wordmark only.
4. **Sample values.** Figures such as "212 MB" on the Settings frame are illustrative.
5. iPad and macOS frames are concepts; no code exists for them.
6. The four light-mode frames were cloned before the Settings "Done" control was added.

## Mapping

| Figma | Code |
| --- | --- |
| Layout/spacing, radius | `HZSpacing`, `HZRadius` |
| Primitives | `HZPalette` |
| Theme collection | `AppTheme.palette` |
| Glass effect styles | `.hzGlass()` |
| Button / Chip / Glass Icon Button / Wallpaper Card / Section Header | `PrimaryButtonStyle`, `Chip`, `GlassIconButton`, `WallpaperCard`, `SectionHeader` |
| Screens 01–10 | `App/Horizon/Screens/*.swift` (table on Figma page 12) |

The shipped SwiftUI differs from the frames in small ways where system controls were the better choice (system tab bar, `Form` in Settings, `.searchable`).
