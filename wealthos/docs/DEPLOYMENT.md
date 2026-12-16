# Deployment

Nothing here has been provisioned. Steps 1 and 2 create accounts that can cost
money; do them yourself or approve them explicitly.

## 1. Database and sign-in (Supabase)

1. Create a project in a UK or EU region.
2. Apply the schema: `supabase link --project-ref <ref>` then
   `supabase db push`, or paste `supabase/migrations/*.sql` into the SQL editor
   in filename order.
3. **Authentication → Sign In / Providers: turn "Allow new users to sign up"
   off.** `supabase/config.toml` sets this for local development only; the
   hosted project must be changed in the dashboard.
4. Authentication → Users → add your one user. Enable TOTP under
   Authentication → Multi-Factor if it is not already on.
5. Copy the project URL, the publishable key and the secret (service-role) key.
6. Run the security advisor in the Supabase dashboard and resolve anything it
   reports.

## 2. Hosting (Vercel or any Node host)

1. Import the repository; set the **root directory to `wealthos`**.
2. Set environment variables from `.env.example`. Leave
   `WEALTHOS_DEMO_MODE` unset or `false` in production.
3. Deploy, sign in, then enrol two-step verification in Settings.

Any host that runs `npm run build && npm start` on Node 22 works; nothing is
Vercel-specific except `vercel.json`.

## 3. Scheduled jobs

`vercel.json` declares eight cron entries that call `/api/cron/<job>`. Vercel
sends `Authorization: Bearer $CRON_SECRET` automatically when that variable is
set. Note that Vercel's free plan limits how often and how many cron jobs run;
check your plan.

On another host, call the same URLs with the same header from any scheduler:

```
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/daily_dashboard
```

Jobs, schedules (UTC) and what they do are listed on the Automations screen and
in `src/lib/jobs/registry.ts`. Each run claims a unique (user, job, period)
row, so repeated or overlapping deliveries are harmless. A run is tried up to
three times; a final failure raises an in-app notification and, if
`NOTIFY_WEBHOOK_URL` is set, posts the job name and period there (no financial
data). Point an uptime monitor at `/api/health`.

## 4. Backups

- Supabase takes daily backups on paid plans; point-in-time recovery is an
  add-on. **The free plan has no automatic backups.**
- Whatever the plan, download Settings → Export all data regularly and keep it
  somewhere encrypted. It is a complete copy of your records.
- The weekly "Backup check" job confirms every table can be read into an
  export. It does not store a backup anywhere.
- Test a restore at least once: load a backup into a scratch project and sign in.

## 5. Rolling back

**Application.** Deployments are immutable. On Vercel: Deployments → the last
good one → Promote (or `vercel rollback`). Elsewhere, redeploy the previous
commit. The app keeps no local state, so this is safe at any time.

**Database.** Migrations are forward-only.

- Before applying a migration to production, take a backup or an export.
- To undo a migration, write a new migration that reverses it; do not edit or
  delete an applied file.
- If data was damaged, restore the Supabase backup (this replaces the whole
  database to that point) or re-import from your export.
- Deploy order: schema changes that add things go **before** the app that needs
  them; changes that remove things go **after** the app stops using them. That
  keeps an application rollback possible at every step.

**Secrets.** If a key may have leaked: rotate it in the provider's dashboard,
update the host's environment variables, redeploy. Rotating `CRON_SECRET`
needs nothing else. Rotating Supabase keys signs nobody out.

## 6. After deploying

- Sign in from a private window; confirm a wrong password is refused and the
  sign-up endpoint is closed.
- Open each screen once; run one job by hand on Automations.
- Download one report and the export.
- Confirm the response headers at `/` include the Content Security Policy.
