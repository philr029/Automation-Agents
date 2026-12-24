# Architecture

One Next.js application, one PostgreSQL database, one file store.

```
Browser ── Next.js server ──┬── PostgreSQL as certivanta_app   (row-level security applies)
                            ├── PostgreSQL as certivanta_owner (sign-in, marking, jobs, public forms)
                            ├── File store: local disk or Supabase Storage
                            └── Optional: Microsoft Graph, Stripe test mode, Resend, Anthropic, scanner
Scheduler ── /api/cron ── reminders, workflows, retention, queued email
```

## Request path

1. `src/proxy.ts` sets a new script nonce and the security policy.
2. `getSession` reads a hashed session token from the database.
3. `requireOrg`, `requirePlatform` or `requireUser` checks the role and two-step sign-in.
4. `dbFor(session, fn)` opens a transaction as the restricted role and sets the user, organisation and role for that transaction only. Row-level security then filters every query.
5. Changes run through `run()`, which turns expected errors into messages and hides the rest.

`asService` bypasses row-level security. Use it only for sign-in, public forms, exam marking, scheduled work and reference data, and always filter by organisation.

## Main parts

| Part | File | Note |
|---|---|---|
| Registers | `lib/modules.ts`, `lib/records.ts` | One definition gives list, search, filter, form, history, archive and export |
| Scoring | `lib/scoring.ts` | Pure functions, method below |
| Reports | `lib/reports/` | One data model, four writers |
| Assistant | `lib/assistant.ts` | Retrieval under the user's own permissions, then an optional model |
| Workflows | `lib/workflows.ts` | 8 triggers, 6 steps, unique key so nothing runs twice |
| Integrations | `lib/integrations.ts` | Each entry is live, demo or planned |
| Content | `lib/content-schema.ts` | Zod schemas. The build stops on invalid content |

## Scoring method

| Answer | Value | Counts towards |
|---|---|---|
| In place | 1 | Score |
| Partly in place | 0.5 | Score |
| Not in place, Not sure, unanswered | 0 | Score |
| Not applicable, where allowed | Left out | Nothing |

- **Readiness** = sum of weight x value, divided by the sum of weights, rounded down. 89.9 shows as 89.
- **Bands**: 0 to 39 significant gaps, 40 to 59 early development, 60 to 79 progressing, 80 to 89 advanced preparation, 90 to 100 strong preparation.
- **Blocker**: any mandatory question answered with something other than "In place". Blockers always lead the headline. No score is shown as ready while one exists or a question is open.
- **Completeness** = answered questions divided by visible questions.
- **Evidence confidence** = share of the claimed weight that is proved. Reviewed evidence counts 1, attached evidence 0.6, none 0.
- "Not applicable" on a question that does not allow it counts as "Not sure".
- Hidden conditional questions are left out of everything.

Weights are Certivanta's judgement. They are not from any scheme.

## Later native apps

Rules live in `src/lib`, away from pages. A mobile app would need a token-based API layer over the same functions. That layer does not exist yet. Today the installable web app covers iPhone, iPad, Mac and Windows.
