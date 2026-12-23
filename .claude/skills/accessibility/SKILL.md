---
name: accessibility
description: WCAG 2.2 AA rules for WealthOS covering forms, dialogs, navigation, tables, charts, colour, motion, touch targets and contrast in both themes. Use when building or reviewing any page, component, form, chart or interaction, and before declaring UI work complete.
---

# Accessibility

## Purpose

Make every WealthOS screen usable with a keyboard, a screen reader, a phone, high zoom, either
theme and reduced motion, to WCAG 2.2 level AA.

## When to use

- Adding or changing a page, component, form field, dialog, table, chart or navigation item.
- Changing a colour token, focus style, animation or control size.
- Reviewing UI work, or fixing a reported accessibility problem.

## Workflow

1. Start from the primitives, which already carry the right semantics:
   `src/components/ui/index.tsx`, `src/components/ui/dialog.tsx`,
   `src/components/entity-form.tsx`, `src/components/charts/index.tsx`,
   `src/components/shell/nav.tsx`. Read how they do it before writing new markup.
2. Structure: one `h1` per page (`PageHeader`), `h2` for card titles (`CardHeader`), no
   skipped levels. Use `header`, `nav`, `main`, `aside` landmarks; label each `nav`
   (`aria-label="Primary"`).
3. Forms: every input, select, textarea and checkbox has a visible `Label` bound with
   `htmlFor` / `id` (generate ids with `React.useId`). Placeholders are never the label. Mark
   required fields in text ("(required)"), not with colour or an asterisk alone.
4. Errors: set `aria-invalid` on the field and point `aria-describedby` at the error message
   element; when there is no error, point it at the help text. Put form-level errors in an
   element with `role="alert"`. Say what is wrong and how to fix it. `EntityDialog` shows the
   pattern.
5. Dialogs: use `Dialog` / `DialogContent` (Radix), which trap focus, close on Escape and
   return focus to the trigger. Always pass a `title`; the description falls back to a
   screen-reader-only copy of it. Icon-only buttons need an `aria-label` that names the
   target ("Edit Emergency fund", "Close").
6. Navigation: set `aria-current="page"` on the active link, as `Sidebar` and `MobileNav` do.
   Mark decorative icons `aria-hidden`.
7. Tables: wrap in `TableWrap` with a `label` (a focusable, named scroll region). Column
   headers use `Th` (`scope="col"`); give the first cell of each row `scope="row"` as a `th`
   when it names the row. Right-align numbers with `numeric`.
8. Charts: pass a `label` that states what the chart shows (it becomes the `role="img"`
   `aria-label`), and keep the "Show as table" toggle (`aria-pressed`) so the same numbers are
   available as text. A chart with no table alternative is not finished.
9. Colour: never use colour as the only signal. Gains, losses, warnings and over-budget states
   pair the colour with an icon and words (`Delta`, `Badge`, `Note`). Progress bars use
   `Progress` with a `label`.
10. Focus: keep the global `:focus-visible` ring (2px `--accent` outline, 2px offset). Never
    remove an outline without replacing it. Check that the tab order follows the visual order
    and nothing focusable is hidden.
11. Motion: the `prefers-reduced-motion` rule in `globals.css` reduces all animation and
    transition durations. New animation must be CSS so that rule applies; do not animate with
    JavaScript timers. Nothing flashes or auto-advances.
12. Touch: interactive targets are at least 44 × 44 CSS px on mobile, with spacing between
    adjacent targets. `Button` sizes `sm` (32px), `icon` (36px) and `icon-sm` (32px) are below
    this: on small screens use `md` with extra padding, or enlarge the hit area.
13. Status updates that appear without navigation (saved, imported, error) are announced with
    `role="status"` or `role="alert"`. Loading placeholders (`Skeleton`) are `aria-hidden`;
    give the region `aria-busy` or a text alternative.
14. Run the Validation list in light and dark themes.

## Constraints

- Target is WCAG 2.2 AA. Do not ship a known AA failure; if one cannot be fixed now, record it
  in `wealthos/docs/LIMITATIONS.md`.
- Use native elements first: `button` for actions, `a` / `Link` for navigation, `label`,
  `table`. No clickable `div` or `span`. Add ARIA only where no native element fits.
- Contrast: body and label text at least 4.5:1, large text and meaningful non-text elements
  (icons, focus ring, chart marks, field borders) at least 3:1, against the surface they sit
  on, in both themes. Check `ink-3` on `surface-2` and status colours on their `-soft`
  backgrounds specifically.
- Chart text is never in a series colour; legends identify series by swatch plus label.
- Content must work at 200% zoom and at 320 CSS px width without loss of information or
  two-dimensional scrolling, except inside `TableWrap`.
- Do not disable zoom, trap focus outside dialogs, or rely on hover alone to reveal content.
- Money, dates and percentages are written out in full for screen readers through the
  formatters in `src/lib/money.ts` and `src/lib/dates.ts`; do not build them from fragments.
- The page language is set on `<html>`; keep it correct.
- Error and empty states use plain language and say what to do next.
- Automated checks do not prove conformance. Keyboard and screen-reader checks are required.

## Validation

- Keyboard only: reach and operate every control, open and close every dialog, submit the
  form, toggle each chart to its table, and see the focus ring at every step.
- Screen reader or accessibility tree: every input has a name, errors are announced and
  associated, dialogs have a title, the current nav item is identified, charts have a
  descriptive label, tables expose headers.
- Turn colour off (greyscale): every status is still clear from icon and text.
- Enable reduced motion: no movement beyond instant state changes.
- At 375px width: targets measure at least 44px, nothing overlaps the bottom navigation, no
  horizontal page scroll.
- Contrast of every changed text and non-text colour is measured in light and dark and meets
  the ratios above; record the values checked.
- At 200% zoom all content and functions remain available.
- Playwright tests select by role and accessible name and pass; record any check that was not
  performed.
