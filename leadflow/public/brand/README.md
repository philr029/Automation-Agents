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
