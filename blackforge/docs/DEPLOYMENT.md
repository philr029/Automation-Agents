# Deployment

**Status: not deployed.** Nothing has been created in any cloud account. The steps below follow each provider's documentation but have not been run end to end, so treat the first deployment as a rehearsal with demo data.

Work through them in order. Costs are in [COSTS.md](COSTS.md). Variable names are in [.env.example](../.env.example).

## 1. Supabase: database and sign-in

1. Create a project in the region closest to you (London is `eu-west-2`). Save the database password in a password manager.
2. **Authentication → Sign In / Providers**: turn off "Allow new users to sign up". Keep email on. Set the minimum password length to 12.
3. **Authentication → Multi-factor**: enable TOTP for enrolment and verification.
4. **Authentication → Sessions**: access token lifetime 900 seconds. Keep refresh-token rotation on.
5. **Data API settings**: turn the Data API off, or remove `public` from its exposed schemas. BLACKFORGE does not use it.
6. Copy the *session pooler* connection string (port 5432), the project URL, the publishable key and the secret (service role) key.

Do not run `database/bootstrap/`. Supabase already provides those roles.

Check during rehearsal that the `postgres` role can read `auth.users` and delete from `auth.sessions`. Session listing and revocation depend on it.

## 2. Cloudflare R2: files

1. Create a private bucket, for example `blackforge-files`. Leave public access and the r2.dev address off.
2. Create an API token with *Object Read & Write* limited to that bucket.
3. No CORS rule is needed. The browser talks to the API, not to R2.

## 3. Railway: API and worker

Railway no longer accepts `railway.json` for new services, so set these in the dashboard.

1. New project → deploy from this GitHub repository. Set **Root directory** to `/blackforge`.
2. Add the variable `RAILWAY_DOCKERFILE_PATH=infrastructure/api.Dockerfile`, and the API variables from `.env.example`. Generate `BF_SIGNING_KEY` with `openssl rand -hex 32`.
3. **Pre-deploy command**: `sh -c "python -m blackforge.cli migrate && python -m blackforge.cli sync-content"`
4. **Health check path**: `/healthz`. **Restart policy**: on failure.
5. Set a **usage limit** on the Railway workspace before the first deploy.
6. Add your API domain and set `BF_API_PUBLIC_URL` to it.

One service with `BF_RUN_WORKER_IN_API=true` is enough for one person. To separate them later, add a second service from the same image with the start command `python -m blackforge.cli worker`, and set the variable to `false` on the first. Keep exactly one worker.

## 4. Vercel: web app

1. Import the repository. Set **Root directory** to `blackforge/apps/web` and keep "Include files outside the root directory" on.
2. Add the five web variables: `BF_API_URL`, `BF_API_PUBLIC_URL`, `BF_SUPABASE_URL`, `BF_SUPABASE_PUBLISHABLE_KEY` and `BF_WEB_ORIGIN`. Do not add the service role key or the database address.
3. Add your domain. `BF_WEB_ORIGIN` must match it exactly on both Vercel and Railway.
4. Limit preview deployments, or give them a separate Supabase project. A preview must never use production data.

## 5. Create the owner

From your computer, with the production API variables set in that shell only:

```bash
cd blackforge/apps/api
uv run python -m blackforge.cli create-owner you@your-domain --organisation "Your workspace"
```

Sign in and enrol an authenticator app. Invite others from **Settings → Members**.

## 6. Check it

- `https://YOUR_API/healthz` returns `{"status":"ok"}`.
- Automation → System health shows a recent worker heartbeat.
- Upload a small file, download it, then open the audit log.
- Sign in on a phone and add the app to the home screen.
- Turn on one intelligence source and wait for "Last success".
- If you add an AI key, set a spending limit at the provider as well as in Settings.

## Updating and rolling back

Every pull request runs the full test suite. Migrations are applied before the new version takes traffic, and an applied migration can never be edited.

- **App or API**: use "Instant rollback" in Vercel, or "Rollback" on the previous deployment in Railway.
- **Database**: write migrations so the previous version still works with them (add first, remove in a later release). To undo one, add a new migration. Restore a backup only if data was damaged. See [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md).
