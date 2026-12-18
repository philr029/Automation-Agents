# Brand assets

**These files are placeholders.** No official PR AI logo files were supplied with the repository, so the
same plain typeset wordmark used by PR AI — WealthOS (`wealthos/public/brand/`) stands in here. They are
not a redesign of the brand and should be replaced.

Replace each file with the official asset, keeping the file name:

| File | Used for | Notes |
|---|---|---|
| `logo-light.svg` | Sidebar and sign-in on light backgrounds | Dark ink |
| `logo-dark.svg` | The same, in dark mode | Light ink |
| `mark.svg` | Source for the favicon | Square, safe area in the centre 80% |

If the logo's proportions differ, update `logo.width` / `logo.height` in `src/lib/brand.ts`. Brand
colours are the tokens at the top of `src/app/globals.css`; they match the PR AI — WealthOS tokens.

## Link preview picture

`social-preview.png` (1200 × 630) is shown when a link to the website is shared. It is generated from
`logo-dark.svg` and the tagline by `node scripts/social-preview.cjs public/brand/logo-dark.svg
public/brand/social-preview.png`. Run it again after replacing the logo, or supply an official picture
at the same size and name.

## Installed-app icons (`app/`)

`app/icon-192.png`, `app/icon-512.png`, `app/icon-maskable-512.png` and `app/apple-touch-icon.png`
(180 px) are PNG renderings of the placeholder `mark.svg`, used when the application is installed
on a device. When the official icon arrives, export it at the same sizes and keep the file names.
The maskable icon must keep its content within the centre 80%, on a full-bleed background.
