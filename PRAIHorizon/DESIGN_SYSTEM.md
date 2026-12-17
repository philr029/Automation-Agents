# Design system

Source of truth: the Figma file [PR AI — Horizon](https://www.figma.com/design/1i5A3coxxDbzHIH7jEnYzm). Code mirror: `Packages/HorizonKit/Sources/HorizonDesignSystem` and `HorizonSettings`.

## Direction

Artwork is the interface. Images run edge to edge; controls are translucent, float above the image and disappear on tap. Typography pairs a serif display face (New York on device) with SF Pro. One warm accent — amber, the light on the horizon — on near-black ink.

## Colour

Three layers:

1. **Primitives** (35): ink 0–1000, amber, sky, aurora, violet, rose, red, green, alpha steps.
2. **Semantic** (22, Light and Dark modes): `bg/*`, `text/*`, `accent/*`, `border/*`, `glass/*`, `scrim`, `state/*`, `skeleton`.
3. **Theme** (9 modes): accent, background, surface.

| Theme | Accent | Background | Surface |
| --- | --- | --- | --- |
| Midnight | #FF9A3C | #05060A | #141824 |
| Arctic | #1A64C8 | #F2F6FB | #FFFFFF |
| Graphite | #C7CCD6 | #121315 | #1E2023 |
| Aurora | #3DFFB0 | #04110F | #0C2420 |
| Sunset | #FF6B4A | #170A12 | #2A1220 |
| Lavender | #7C4DDB | #F4F0FF | #FFFFFF |
| Ocean | #38BDF8 | #03111F | #0A2338 |
| Forest | #7BD389 | #07130C | #11261A |
| OLED Black | #FFFFFF | #000000 | #0C0C0C |

Contrast is tested, not assumed: body text ≥ 7:1 on background and surface, accent ≥ 4.5:1 on background, text on accent ≥ 4.5:1 (`testEveryThemeIsLegible`). Arctic and Lavender accents were darkened from the first draft to pass.

**Dynamic accent.** While a wallpaper is open, its accent colour tints controls, but only if it reaches 3:1 against the theme background; otherwise the theme accent is kept.

## Spacing, radius, layout

Spacing: 2, 4, 8, 12, 16, 20, 24, 32, 40, 56 (`HZSpacing`). Radius: 8, 12, 16, 22, 28, 44 (device), 999 (`HZRadius`). Screen margin 20. Minimum hit target 44 × 44. Cards keep 9:19.5.

## Type

Display L/M/S (serif), Title 1–3, Headline, Body, Callout, Subheadline (+ emphasised), Footnote, Caption, Overline. In SwiftUI every style maps to a Dynamic Type text style; only the wordmark and simulated device previews use fixed sizes.

## Glass

`hzGlass(shape)`: Liquid Glass on iOS 26+, `ultraThinMaterial` with a hairline stroke before that, and an opaque surface when Reduce Transparency is on.

## Motion

| Token | Value |
| --- | --- |
| quick | 0.18 s |
| standard | 0.32 s |
| emphasised | 0.50 s |
| spring | response 0.42, damping 0.82 |
| reducedFade | 0.20 s (replaces movement under Reduce Motion) |

## Components

Button (Primary, Glass, Plain × Large, Compact), Chip, Glass Icon Button, Tab Bar, Wallpaper Card (L/M/S), Section Header, Status Bar, Detail Toolbar, Slider Row, List Row, Search Field, Home Indicator. Code equivalents are listed in FIGMA_HANDOFF.md.

## Icons

28 line icons at 24 pt in Figma document intent. The app uses the matching SF Symbols.
