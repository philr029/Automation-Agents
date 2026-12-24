# Brand assets

**These files are placeholders.** No official PR AI logo files were supplied
with the repository, so a plain typeset wordmark stands in. They are not a
redesign of the brand and should be replaced.

Replace each file below with the official asset, keeping the file name:

| File | Used for | Notes |
|---|---|---|
| `logo-light.svg` | Sidebar, sign-in, reports on light backgrounds | Dark ink |
| `logo-dark.svg` | The same, in dark mode | Light ink |
| `mark.svg` | Source for favicon and PWA icons | Square, safe area in the centre 80% |

After replacing them:

1. If the logo's proportions differ, update `logo.width` / `logo.height` in
   `src/lib/brand.ts` so it renders at its natural ratio.
2. Regenerate the icons: `npm run icons`.
3. Set the brand colours in `src/app/globals.css` (tokens at the top).
