# Testing

Last full run: 24 December 2026.

| Suite | Result | Command |
|---|---|---|
| Unit and integration, real PostgreSQL | 71 of 71 | `npm test` |
| Browser, production build | 46 of 46 | `npm run test:e2e` |
| Content rules | 87 files, 0 problems | `npm run content:check` |
| Types and lint | 0 errors, 1 lint warning | `npm run typecheck`, `npm run lint` |
| Dependency audit | 0 known issues | `npm audit` |
| Backup and restore | Passed | `npm run db:backup`, `npm run db:restore-test` |

## Covered

- Registration, email confirmation, two-step sign-in, sign-out, password reset
- What each role can and cannot open
- Isolation through database, pages, exports, files and assistant
- Scoring, blockers, risk, finance and ROI calculations
- Risk record from creation to restore, evidence upload including a disguised file
- Large uploads: 24 MB unchanged after download, small requests only, retry after a dropped connection, refusals, privacy and clean-up
- Policy approval, course to certificate, reports in four formats, support tickets with internal notes
- Simulated payment, booking, contact, free check with and without consent
- Migrations from an empty database, deletion after 30 days
- WCAG A and AA rules by axe on public, workspace and admin pages, light and dark
- Layout at 320, 360, 768 and 1440 pixels, menus by keyboard, offline page
- Links across the public site, by a separate crawl

## Not covered

- Every single button. The main journeys are automated. Less used forms were checked by loading the page, not by submitting it.
- Real Microsoft, Google, Stripe, Resend, Supabase or Anthropic accounts.
- Screen readers and physical phones. Automated accessibility checks find only some problems.
- Safari and Firefox. Tests run in Chromium.
- Load, penetration and HawkScan testing.

Tests use `certivanta_test` and `certivanta_e2e`, never the development database. Browser tests need a build first.
