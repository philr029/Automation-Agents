# PR AI — Connect (folder `leadflow/`; formerly Dynamics Automation Suite) — notes for AI coding agents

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
11. **Workflows are data.** Definitions pass `validateWorkflow`; conditions are structured rules and
    templates are text substitution. Never add `eval`, `Function`, or a step that runs user-supplied code.
12. **Only production runs live.** Draft and testing runs are forced to dry run in `startRun`. Published
    versions are immutable; promotion and rollback only move pointers.
13. **Workflow and agent CRM steps propose.** They insert Review Queue `actions` rows with an
    idempotency key and wait. They never call a connector's write method (rule 3 still holds).
14. **Agent tools are an allow-list intersection** (role ∩ agent ∩ step). New tools are `read` or
    `propose`; never add a tool that writes, sends to a customer, approves, merges or deletes.
15. **Integration secrets are write-only.** Pages use `publicView`; secrets go to providers in headers
    and never into prompts, logs, audit entries or client components.
16. **Simulation touches nothing external.** Any new step with a side effect or outbound call must set
    `sideEffect` (or be stubbed in `executeNode`) so simulations and the Testing Centre stay offline.
17. **Synthetic test leads are never stored as enquiries.**

18. **Rules never approve Dynamics writes.** `proposeActions` forces approval for `CRM_WRITE_ACTIONS`
    whatever the rule says. Every CRM proposal stores `basis: basisOf(enquiry)`; `decideAction` refuses
    a stale one.
19. **SLA "unknown" is not a pass or a breach.** When Dynamics is unavailable the state is `unknown`.
20. **Alerts carry no customer details.** `notify()` titles and bodies use ENQ references and a link.
21. **Allocation recommends.** `recommendOwner` is pure; it never writes an owner anywhere.
22. **Bank holidays are entered by an administrator**, never hard-coded.
23. **Scope every read and action by department.** List queries take `scope` (`scopeFor(db, user)`);
    actions that name an enquiry or proposal call `assertEnquiryInScope` / `assertActionInScope`.
    A page that spans departments is closed to restricted users rather than left unfiltered.
24. **The assistant reads.** `ASSISTANT_TOOLS` are look-ups that return a non-personal `model` payload;
    never add contact details or enquiry text to it, and never add a tool that writes. Proposals go
    through `proposeFollowUp` into the Review Queue.
25. **Outbound requests to addresses derived from customer data go through `safeFetch`** (DNS-resolved,
    pinned, public https only). Integration URLs entered by administrators use `assertSafeUrl`.
26. **Custom validation rules flag; they never change a status.** Patterns go through `compilePattern`.
27. **The circuit breaker only delays polling.** Recovery code never re-authenticates, widens
    permissions or disables a control.
28. **Erasure goes through `eraseEnquiry`**, which leaves identifier-only tombstones. Audit pruning
    goes through `pruneAudit`, which anchors the chain. Do not delete from either table elsewhere.
29. **The service worker stores nothing.** `public/sw.js` may show the offline notice and nothing else:
    no Cache API, IndexedDB, push or background sync. `/install`, `/welcome`, `/welcome/plugins` and `/welcome/plugins/<slug>` (the product website) and the manifest carry no data:
    the website is wording only (plugin facts live in `src/app/welcome/plugins/data.ts` and restate each readme), with no database, session, form or server action.
30. **Websites never get Dynamics access.** WordPress plugins hold one site key and call
    `/api/connect/v1/*`; they never receive Entra or Dataverse credentials, and that API never
    returns data the calling site is not entitled to. Every route there goes through
    `verifySiteRequest` (signature, timestamp, nonce, enabled). Do not add an unsigned route.
31. **No Dataverse table or column name is assumed** for courses, prices, dates or bookings. Code
    reads them through `entityMappings`, which `saveMapping` only accepts for columns discovery
    found with a suitable type. Discovery reads definitions, never records.
32. **Connector manifests tell the truth.** No `write` effect; `planned` means no actions;
    `verifiedLive` is set only after a recorded test against the real service; third-party
    connectors cite the official documentation they were built from.
33. **Dead-lettered jobs are replayed or set aside by a person**, with an audit entry. Nothing
    replays them automatically.
34. **Nothing reaches a website without a person's approval.** Site routes serve `published_items`
    only, written solely by `decidePublication` / `rollbackPublication`. Never serve `catalog_records`.
35. **Eligibility fails closed.** A course needs the mapped approval column to be true; a price needs
    the mapped audience to equal Public. An unmapped column means nothing is published, never everything.
36. **The API never confirms a booking.** `requestBooking` answers `pending_review`, `unavailable` or
    `unverified`; a request is taken only after an authoritative availability read, and `decideBooking`
    re-checks. Connect does not write bookings to Dynamics.
37. **The course assistant is deterministic and reads published data only.** No model call, no
    staged data, no stored questions. Do not add an AI mode without a rule-based fallback and review.
38. **Portal access is record-level**: own email, or an organisation staff assigned (never one the
    customer typed), and only for sites with `portalEnabled`.
39. **Today shows nothing a person could not open themselves.** `todayQueue` follows each linked
    page's permission and department scope, never carries booking contact details, and must not
    report "all clear" while a source is failing. Decisions stay on the pages that hold the safeguards.
40. **A public host is production.** `src/lib/setup.ts` turns an unset `LEADFLOW_ENV` into `production`
    when `VERCEL` is set, and every module that reads `LEADFLOW_ENV` directly imports it. While required
    settings are missing, `proxy.ts` serves only the `/welcome` website pages, `/setup` and brand files. `/setup` may show
    setting names, never values.
41. **Demo mode is explicit and sealed.** `LEADFLOW_ENV=demo` (never a default) forces in-memory data,
    role-picker sign-in and no Dynamics writes, and refuses outbound requests. Every network call goes
    through `netFetch` or `assertOutboundAllowed` in `src/lib/http.ts`; never call global `fetch` elsewhere.

Permissions (`src/lib/session.ts`): `view`, `review`, `export`, `audit`, `automation`, `admin` across
six roles. Pick the narrowest one for a new page or action. Operations code: `src/engine/{sla,slaRun,
calendar,allocation,journey,validationRules,enrichment}.ts`, `src/modules/{notifications,assistant}`,
`src/automation/analysis.ts`, `src/reports/executive.ts`, `src/lib/{scope,safeFetch,erase}.ts`; actions in
`src/app/ops-actions.ts` and `src/app/platform-actions.ts`.
Keep `docs/BACKLOG.md` and `docs/CHANGELOG.md` current in the same change.

## Connect

`src/sdk` (manifest, catalogue, test helpers), `src/modules/connect/{discovery,sites,deadLetters,plugins,types,catalog,intake,quality}.ts`,
`src/connectors/{dataverseDiscovery,dataverseRecords}.ts`, actions in `src/app/{connect,catalog}-actions.ts`, pages under
`src/app/(app)/{marketplace,dynamics,wordpress,errors,publishing,bookings,quality}`, site API in `src/app/api/connect/v1`, plugins in
`wordpress-plugin/` (`npm run build:plugins`). In an action, call `back()` outside `try`: it throws to
redirect. Read `docs/CONNECT.md` for the phase plan and what is and is not verified.

## Suite modules

`src/modules/{workflows,agents,integrations,leads,testing}`; actions in `src/app/suite-actions.ts`;
pages under `src/app/(app)/{workflows,agents,integrations,health,testing}`. A new business module
adds a folder under `src/modules/`, registers its steps in `NODE_TYPES` + `nodes.ts`, and adds
templates and test cases — without editing the lead module. Add a case to
`src/modules/testing/cases.ts` for every new step or template. See `docs/ROADMAP.md`.

Design: PR AI tokens in `src/app/globals.css` (shared with `wealthos/`); use token classes
(`bg-surface`, `text-ink`, `border-line`, `text-accent`) in new code. Legacy `slate-*` utilities are
remapped for dark mode. Brand assets in `public/brand/` are placeholders: do not redesign them.

## Conventions

- Server components and server actions; no client-side data fetching. Forms post to actions in
  `src/app/actions.ts`, which redirect back with `?notice=`.
- All customer-supplied text is rendered as text (never `dangerouslySetInnerHTML`); emails escape it.
- Times are stored in UTC. Scheduling, day boundaries, SLA clocks and new pages use Europe/London
  through `src/lib/time.ts` (`fmtLocal`, `dayBounds`, `zonedToUtc`); never do date arithmetic by hand.
  `fmt` in `src/components/ui.tsx` renders UK time; do not add UTC displays.
- Add a scenario to `src/mock/scenarios.ts` and a test in `tests/` for every new reconciliation rule.
