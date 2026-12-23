# Deployment

Target: Azure, in the organisation's tenant, on approved infrastructure. Nothing here has been
deployed yet — these are the intended steps, to be executed first in a **test** environment.

## Environments

| | Test | Production |
| --- | --- | --- |
| `LEADFLOW_ENV` | `test` | `production` |
| Entra app registration | separate | separate |
| Dynamics | sandbox environment | production environment |
| Mailbox | test shared mailbox | approved enquiries mailbox |
| Database, Key Vault | separate | separate |
| `DYNAMICS_WRITE_ENABLED` | may be `true` after read-only testing | `false` until Phase 3 sign-off |

## Resources

1. **Azure Database for PostgreSQL – Flexible Server** (private access, TLS required, backups with point-in-time restore).
2. **Azure Key Vault** for `SESSION_SECRET`, `LEADFLOW_ENCRYPTION_KEY`, `WORKER_SECRET`, the database URL and the Entra certificate key.
3. **App Service (Linux, Always On) or Container Apps (min replicas 1)** with a system-assigned managed identity that has *Key Vault Secrets User* on the vault.
4. **Application Insights / Log Analytics** for platform logs and availability tests on `/api/health`.
5. Optional: Front Door or Application Gateway with WAF; restrict the app to corporate network or Entra Application Proxy / Conditional Access as policy requires. Webhook paths (`/api/webhooks/*`) must remain reachable by the sending platforms.

## Entra ID

1. Register **LeadFlow** (single tenant). Redirect URI (Web): `https://<host>/api/auth/callback`.
2. Add app roles `LeadFlow.Admin`, `LeadFlow.AutomationAdmin`, `LeadFlow.Manager`, `LeadFlow.Reviewer`, `LeadFlow.Auditor`, `LeadFlow.Viewer` (see ENTRA-APP-REGISTRATION.md); assign users or groups in Enterprise applications; set *Assignment required*.
3. Upload a certificate (preferred) for the client credential.
4. Grant access as described in INTEGRATIONS.md (Dataverse application user; Exchange RBAC for Applications). Do not grant tenant-wide mail permissions.

## Build and release

```bash
cd leadflow
docker build -t <registry>/leadflow:<version> .
docker push <registry>/leadflow:<version>
```

The image runs `node server.js` (Next.js standalone output) as a non-root user on port 3000. The
Dockerfile has not been built in the development environment; build it in CI first.

Without containers: `npm ci && npm run build`, deploy `.next/standalone` plus `.next/static`,
`public` and `drizzle`, start with `node server.js`.

## Configuration

Set the variables in [`.env.example`](../.env.example) as application settings, with secrets as
Key Vault references:

```
SESSION_SECRET=@Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/session-secret/)
```

Production start-up fails fast if `SESSION_SECRET`, `LEADFLOW_ENCRYPTION_KEY` or `DATABASE_URL` is
missing or if `AUTH_MODE=dev`.

**Service identity** — set `ENTRA_SERVICE_CLIENT_ID` with a certificate (`ENTRA_SERVICE_CERT_THUMBPRINT_SHA256`,
`ENTRA_SERVICE_CERT_PRIVATE_KEY`) or `ENTRA_SERVICE_CLIENT_SECRET` so unattended access uses its own
registration ([ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md)).

**Outbound access** — the host needs to reach Microsoft Graph, Dataverse and each configured source.
It needs DNS and general HTTPS egress only if enrichment's MX look-up or website check is switched on,
and the Teams Workflows host (shown in the flow's URL) only if Teams alerts are on.

**Database migrations** run automatically at start-up from `drizzle/` and are forward-only and
additive. For stricter change control run them as a release step with a migration-capable login and
give the runtime login DML rights only.

**Scheduler** — choose one:
- single always-on instance: `LEADFLOW_INPROCESS_WORKER=true`;
- separate worker container: same image/config, command `npm run worker` (needs the source tree) — or
- a timer (Azure Functions timer trigger or Logic App) calling `POST https://<host>/api/internal/tick`
  with `Authorization: Bearer <WORKER_SECRET>` every minute. The same endpoint answers `GET` with
  `CRON_SECRET` for schedulers that cannot send `POST` ([DEPLOYMENT-VERCEL](DEPLOYMENT-VERCEL.md)).

## First start

1. Open the site, sign in as an administrator.
2. Source Connections → add Dynamics 365 (Live). Administration → Inspect metadata.
3. Add the mailbox, Freshdesk, WordPress and Leadpages sources one at a time; use *Check now* and confirm *healthy* on Monitoring after each.
4. Administration → Settings: departments, owners, report recipients and sender mailbox, thresholds.
5. Lead Reconciliation → Historical reconciliation for the last 7 days; review results with the sales team.
6. Leave every automation rule in dry-run until the results are trusted.

## Installable app

Staff can install the application from the browser. Give them `APP_BASE_URL` followed by `/install`.

- Installing needs **HTTPS** on the real host name. `APP_BASE_URL` must be that address, because the
  install page prints it.
- `/install`, `/manifest.webmanifest`, `/sw.js` and `/brand/` are served without a session. They hold
  the application name, icons and instructions only. If a gateway or WAF sits in front, let those
  paths through unauthenticated; everything else still requires sign-in.
- `/sw.js` is sent with `Cache-Control: no-cache, no-store`. Do not let a CDN cache it.
- Nothing is stored on devices, so a release needs no client-side clean-up and rollback is unchanged.
- On managed devices, installing web apps can be allowed, blocked or pushed by policy (for example
  Intune or Edge policies). That is the organisation's decision and is not configured here.
- Not yet tried: installation on real devices, and Microsoft sign-in inside the installed app.

## Rollback

| Situation | Action |
| --- | --- |
| Bad release | Swap the deployment slot back / activate the previous Container Apps revision. Migrations are additive, so the previous version runs against the newer schema. |
| Automation misbehaving | Automation Rules → **Emergency stop** (immediate, no deploy). Then set `DYNAMICS_WRITE_ENABLED=false`. |
| A connector misbehaving | Source Connections → Disable. Its checkpoint is kept; re-enable resumes from the same point. |
| Records created in Dynamics in error | LeadFlow never deletes. Audit Logs → filter `action.executed` to list the ids created, then correct them in Dynamics. |
| Data corruption in LeadFlow | Point-in-time restore of the database. Dynamics and the source systems remain the systems of record; a historical reconciliation rebuilds LeadFlow's view. |
| Compromised secret | Rotate in Key Vault / the vendor; restart. For the encryption key, re-enter connector secrets afterwards. |
| Full withdrawal | Disable all sources, remove the application user from Dataverse and the Exchange role assignment, remove webhook URLs from Leadpages/Freshdesk/WordPress, deactivate the WordPress plugin. |

## Automation suite

- **Migration.** `drizzle/0001_*` adds the suite's tables and two columns on `enquiries`. It is
  additive; apply it with the normal migration step before starting the new build.
- **Start-up seeding.** The application creates the built-in agents, the template workflows (as
  drafts) and the test cases if they are missing. Nothing is published or enabled for production
  automatically outside the mock sandbox.
- **Background work.** Workflow runs use the existing job queue, so the same rule applies: run the
  in-process scheduler on an always-on instance, or `scripts/worker.ts`, or call
  `POST /api/internal/tick` on a timer. Schedules are evaluated on each tick in UK time (Europe/London, DST-aware). Call it at least every five minutes so the 15-minute SLA check runs on time; the scheduler must be a platform timer, never a staff computer.
- **Network.** Allow outbound HTTPS to each Integration Centre host you configure (model provider,
  REST APIs, MCP servers, webhook receivers). `/api/workflows/hooks/*` must be reachable by the
  systems that call workflow webhooks and by nothing else where you can restrict it.
- **No new environment variables.** Integration credentials are stored encrypted in the database
  with the existing encryption key; keep that key in Key Vault.
- **Sandbox first.** Point the Dataverse integration and source at the sandbox environment, keep
  `DYNAMICS_WRITE_ENABLED` unset, and leave AI switched off until Stage 2 of the [ROADMAP](ROADMAP.md) is complete.
