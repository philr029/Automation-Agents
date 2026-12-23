# Testing

| Suite | Covers | Run |
| --- | --- | --- |
| API (`apps/api/tests`) | Real Postgres and real Supabase Auth: sign-in, MFA, revocation, roles, row-level security between two organisations, uploads, evidence immutability, custody history and the audit chain, jobs, reports, learning, AI streaming, redaction and budget with a fake provider | `uv run pytest -q` |
| Engines (`apps/api/tests/engines`) | Packet, event log, web log, Microsoft and intelligence parsers, detections, hostile files, isolation | included above |
| Toolkit (`packages/toolkit`) | Every tool's example, known answers and bad input | `pnpm --filter @blackforge/toolkit test` |
| Web units (`apps/web/tests/unit`) | Formatting, CSV safety, navigation | `pnpm --filter @blackforge/web test` |
| Browser journeys (`apps/web/tests/e2e/journeys.spec.ts`) | Access control, security headers, palette, tools, Forge AI, saved records, dashboard layout, forms, invitations, theme | `pnpm --filter @blackforge/web e2e` |
| Browser sweep (`sweep.spec.ts`) | Every page and each detail page at 375, 390, 430, 768, 1024, 1440 and 1920 px, with no sideways scrolling and no console errors, plus WCAG 2.2 AA checks in dark and light | included above |

Browser tests run against the real stack with nothing mocked. Any console error fails the test.

## Not covered

- Real Anthropic, OpenAI, R2, SMTP, NVD, CISA, MSRC and NCSC services. Parsers use saved samples in the published formats.
- Safari and Firefox. Tests use Chromium with device sizes, so check a real iPhone and iPad before relying on them.
- Load, and a full restore on Supabase.
- Dynamic security scanning with HawkScan, which needs an account key.
- Screen readers by hand. Automated checks find only part of the problems.
