---
name: wealthos-design
description: Applies the PR AI — WealthOS visual system (colour tokens, light and dark themes, UI primitives, chart rules, projection and demo labelling). Use when building or changing any page, component, chart, empty/loading/error state, theme value or brand asset under wealthos/src or wealthos/public/brand.
---

# WealthOS design

## Purpose

Keep every screen of PR AI — WealthOS in one quiet, Apple-inspired system: generous spacing, few
colours, no decoration. Colour comes from tokens, charts follow fixed rules, and anything about
the future is labelled as a projection or an assumption.

## When to use

- Adding or editing a page, layout, component or form in `wealthos/src`.
- Adding or changing a chart, legend, stat tile, badge or status indicator.
- Changing a colour, the theme switch, the logo or anything in `wealthos/public/brand`.
- Reviewing UI work before it is called complete.

## Workflow

1. Read `wealthos/AGENTS.md`, then the relevant guide in `wealthos/node_modules/next/dist/docs/`
   before writing Next.js code. Next 16 differs from older versions; `src/proxy.ts` replaces
   middleware.
2. Read the ground truth: `src/app/globals.css` (tokens), `src/components/ui/index.tsx`,
   `src/components/ui/dialog.tsx`, `src/components/charts/index.tsx`,
   `src/components/entity-form.tsx`, `src/lib/brand.ts`, `public/brand/README.md`.
3. Build from the existing primitives before writing new markup: `PageHeader`, `Card`,
   `CardHeader`, `CardBody`, `Stat`, `Delta`, `Badge`, `Progress`, `TableWrap`/`Th`/`Td`,
   `EmptyState`, `Note`, `Skeleton`, `Button`, `Label`, `Input`, `Select`, `Textarea`,
   `Dialog`/`DialogContent`, and `EntityDialog` for create/edit/delete forms.
4. Colour with token classes only: `bg-page`, `bg-surface`, `bg-surface-2`, `bg-glass`,
   `text-ink`, `text-ink-2`, `text-ink-3`, `border-line`, `border-line-strong`, `bg-accent`,
   `text-accent-ink`, `bg-accent-soft`, and `positive` / `negative` / `warning` with their
   `-soft` backgrounds. Where a class cannot reach (Recharts props), pass `var(--token)`.
5. To change a colour, edit `globals.css` in all three places: `:root`, the
   `prefers-color-scheme: dark` block, and `:root[data-theme="dark"]`. The two dark blocks must
   stay identical.
6. Theme: the `wos-theme` cookie (`light` or `dark`; absent means follow the system) is written
   by the `setTheme` action in `src/app/actions.ts`. The root layout reads it on the server and
   sets `data-theme` on `<html>`. Do not add an inline script or client-side theme flash fix.
7. Brand: take names and logo paths from `brand` in `src/lib/brand.ts`. Render the logo with the
   `Logo` component in `src/components/shell/nav.tsx`, which shows the light and dark files at
   their natural proportions and switches them with CSS.
8. Charts: use `LinesChart`, `StackedAreaChart`, `BarsChart`, `BandChart` or `Donut`. Give each
   series a fixed `slot` (1–8) and keep the same slot for the same meaning across pages. Always
   pass a descriptive `label` and an `xLabel`.
9. For every data view, build three states besides the populated one: loading (`Skeleton`),
   empty (`EmptyState` with a next action) and error (plain message, what to do next).
10. Label statements by kind with `Note`: `projection` for any figure about the future,
    `assumption` for the inputs behind it, `fact` for figures from stored data, `education` for
    general explanations, `warning` for things to check.
11. When the Store mode is `demo`, show a visible "Demo data" label on the screen and in any
    export or report generated from it.
12. Check the result in light and dark, at phone and desktop widths, then run the Validation list.

## Constraints

- Never write a raw hex, `rgb()` or named colour in a component, page or inline style. The only
  files that hold colour values are `src/app/globals.css` and `brand.themeColor`.
- The product name is "PR AI — WealthOS" (em dash). Use `brand.full`, `brand.parent`,
  `brand.product`; do not retype or abbreviate it.
- The files in `public/brand` are placeholders. When official assets are supplied, replace the
  files under the same names and update `brand.logo.width`/`height`. Never redraw, recolour,
  crop, stretch, add effects to or otherwise restyle a supplied brand asset.
- Chart colours come only from `--chart-1` … `--chart-8`, assigned in that fixed order. Never
  cycle colours: more than the available slots means folding the remainder into "Other"
  (`Donut` does this through `maxSlices`).
- One y-axis per chart. Never add a second axis; use two charts.
- Lines are 2px. Grid and axis use `--chart-grid` and `--chart-axis` and stay recessive.
- Two or more series always get a legend. Text (labels, legend, tooltip, axis) is drawn in ink
  tokens, never in a series colour.
- Every chart keeps its "Show as table" view with the same numbers.
- Status colour (`positive`, `negative`, `warning`) never appears alone: pair it with an icon
  and a text label, as `Delta` and `Badge` do.
- Never present a projection as a forecast, promise or guarantee. No future figure without a
  `Note kind="projection"` and its assumptions nearby.
- No gradients, glows, decorative illustrations, drop shadows beyond `shadow-card`, or
  animation beyond the existing `page-in` fade. The `skeleton` shimmer is the only gradient.
- Format money and percentages with `src/lib/money.ts` and dates with `src/lib/dates.ts`; use
  the `tabular` class (or `Td numeric`) for columns of numbers.
- Hide navigation and action chrome from print with the `no-print` class.

## Validation

- Search the diff for `#[0-9a-fA-F]{3,8}`, `rgb(` and `hsl(` outside `globals.css` and
  `brand.ts`; there must be no matches.
- Toggle light, dark and system; every surface, border and chart remains legible and the logo
  switches file.
- After changing any `--chart-N` value, re-validate the palette in both themes: each colour has
  at least 3:1 contrast against `--surface`, and neighbouring slots stay distinguishable under
  red-green colour-blindness simulation. No script does this yet; record the check you made.
- Each chart: fixed slots, one y-axis, legend when 2+ series, table view shows the same values.
- Each future-looking figure has a projection note and stated assumptions.
- Demo mode shows its label. Loading, empty and error states exist and were viewed.
- `npm run lint` and `npm run build` pass in `wealthos`.
