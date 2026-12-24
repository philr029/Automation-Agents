# Design system

Figma: https://www.figma.com/design/PP8isM1Ky5FcV2gIKoWKSO (brand, components, website, cloud app, mobile). Code tokens live in `src/app/globals.css` and are the source of truth.

## Idea: closing the gap

The mark is an open ring closed by a green segment. The same segmented ring is the main data display: one segment per requirement, with a blocker standing out from the circle. Use the ring for readiness and nothing else.

## Colour

| Name | Value | Use |
|---|---|---|
| Navy | `#081426` | Main text, dark sections |
| Blue | `#2563EB` | Actions, links, focus |
| Green | `#10B981` | Met. Never for decoration |
| Off-white | `#F8FAFC` | Page |
| Slate | `#64748B` | Control borders |

Small muted text uses `#4B5A70`, because slate is too light for it. Status always has an icon and a word, never colour alone. Dark mode uses its own values through `light-dark()`. This needs the `browserslist` in `package.json`.

## Type

Geist for headings and controls, Inter for text, Geist Mono for references and codes. Headings are tight and semibold. Body text is 16px with 1.6 line height, and at most 68 characters wide in articles.

## Layout and shape

Content is 76rem wide. Controls have a 6px radius and 44px minimum height. Panels have a 10px radius and a border, with no shadow. Prefer ruled lists to card grids. Tables become labelled rows below 768px.

## Motion

Sections rise slightly on scroll, segments draw once, and pages fade in over 0.22s. All of it stops under reduced motion. Nothing depends on animation to be understood.

## Voice

Plain UK English and short sentences. Say what is missing before what is good. Never write "certified", "guaranteed", "accredited" or an invented statistic. Say "readiness", "preparation" and "completion certificate". Label all sample data as fictional.

## Logo rules

Keep clear space equal to the green segment on every side. Minimum size is 20px for the mark and 96px for the full logo. Use `mark-mono.svg` for one colour. Do not rotate, recolour or add effects. Do not place it beside NCSC, IASME, ISO or UKAS marks in a way that suggests approval.

## Files

- `brand/`: logos, light, dark and mono marks
- `brand/social/`: LinkedIn banner, profile, square post, share card
- `brand/samples/`: all 13 reports in PDF, DOCX, XLSX and CSV, plus a certificate
- `public/icons/`: favicon and app icons
- Email template: `emailHtml` in `src/lib/email.ts`

Rebuild images with `npm run brand`.

Components are in `src/components`: `ui.tsx` (static), `client.tsx` (forms and drawers), `ring.tsx`, `register.tsx`, `report-view.tsx` and `site.tsx`.
