# LeadFlow — notes for AI coding agents

Read `AGENTS.md` first: this is Next.js 16, which differs from older versions (middleware is
`src/proxy.ts`; `cookies()`, `params` and `searchParams` are async). Check `node_modules/next/dist/docs`
before using a Next API from memory.

## Commands

```bash
npm run dev         # app + in-process scheduler + mock data on :3000
npm test            # vitest, in-memory PGlite, no network
npm run typecheck && npm run lint && npm run build
npm run db:generate # after editing src/db/schema.ts — commit the generated drizzle/ files
```

## Rules that must not be broken

1. **Never invent an API.** Every endpoint, header, scope and field used by a connector must come
   from the vendor's official documentation and be recorded in `docs/INTEGRATIONS.md` with its
   source. If it cannot be verified, do not implement it — document the gap instead.
2. **A failed source is never "zero".** Connectors throw `ConnectorError`; they never return an
   empty list for a failed call. When Dynamics is unavailable enquiries become `source_unavailable`,
   not `missing_dynamics_record`.
3. **No unattended Dynamics writes.** Writes happen only in `src/automation/engine.ts#executeAction`,
   behind the emergency stop, the in-app switch, the `DYNAMICS_WRITE_ENABLED` environment gate and a
   recorded human approval. Never merge or delete Dynamics records. Do not add a write path elsewhere.
4. **Every status needs an explanation and evidence** (`src/engine/decide.ts`). Do not add a status
   without both.
5. **An email match alone is not a match.** Keep the time-window and one-lead-per-enquiry rules.
6. **Mock is labelled.** Mock connectors live in `src/mock/`, are selected only by `mode: "mock"`,
   and cannot be created when `LEADFLOW_ENV=production`.
7. **Authorise on the server.** Every page calls `requireUser(permission)`; every server action
   calls `gate(permission)`; every route handler checks the session or its own secret.
8. **Secrets** go through `encryptJson` and are never sent to the browser or written to the audit log.
9. **Mailboxes are read-only**: the Graph connector issues GET requests only, plus `sendMail` for reports.
10. **AI output is untrusted**: it passes `validateAiOutput` and is only ever a suggestion to a reviewer.

## Conventions

- Server components and server actions; no client-side data fetching. Forms post to actions in
  `src/app/actions.ts`, which redirect back with `?notice=`.
- All customer-supplied text is rendered as text (never `dangerouslySetInnerHTML`); emails escape it.
- Times are stored and displayed in UTC.
- Add a scenario to `src/mock/scenarios.ts` and a test in `tests/` for every new reconciliation rule.
