# Hosting Connect on Vercel

**Status: prepared, not tested.** The repository is set up so Vercel can build and schedule the
app, but nothing has been deployed to Vercel and the Vercel-specific behaviour below (scheduled
jobs, plan limits, function time limits) was written from general knowledge without access to
Vercel's documentation. Check each point marked *confirm* in Vercel's own docs before relying on it.

The recommended host is still Azure ([DEPLOYMENT](DEPLOYMENT.md), [ARCHITECTURE](ARCHITECTURE.md)):
it keeps the app next to Dynamics, Entra and the database. Vercel is a reasonable way to get a test
address quickly.

Everything here costs or creates something in your own accounts. Nothing is created for you.

## What you need first

| Need | Why | Notes |
|---|---|---|
| A PostgreSQL database reachable from the internet over TLS | Connect refuses to start in production without `DATABASE_URL` | Any hosted PostgreSQL. Use the provider's **pooled** connection string: each Vercel function instance opens its own connections. The certificate must be publicly trusted. |
| An Entra app registration | Sign-in (`AUTH_MODE=dev` is refused in production) | [ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md). Redirect URI: `https://<your address>/api/auth/callback`. |
| A fixed address | `APP_BASE_URL` must match the redirect URI exactly | Use the production domain, not a per-deployment preview address. |

## Steps

1. In Vercel choose **Add New → Project** and import this repository.
2. Set **Root Directory** to `leadflow`. Leave the framework as Next.js and the build settings as
   detected.
3. Add the environment variables below for the **Production** environment, then deploy.
4. Open `https://<your address>/welcome` (no sign-in) to confirm the site is up, then sign in.
5. After about twenty minutes open **Schedules** in Connect: "Evaluate SLA clocks" should show a
   recent last run. If it says "never", the scheduled call is not arriving; see *Scheduler* below.
6. Continue with *First start* in [DEPLOYMENT](DEPLOYMENT.md). Use synthetic data and a development
   Dynamics environment; leave `DYNAMICS_WRITE_ENABLED` unset.

## Environment variables

Generate each secret yourself and paste it into Vercel only. Never commit them.

| Variable | Value |
|---|---|
| `LEADFLOW_ENV` | `production` |
| `APP_BASE_URL` | `https://<your address>` (no trailing slash) |
| `DATABASE_URL` | the pooled PostgreSQL connection string |
| `AUTH_MODE` | `entra` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` | from the app registration |
| `ENTRA_CLIENT_SECRET` *or* the certificate pair | see [ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md) |
| `SESSION_SECRET` | `openssl rand -base64 48` |
| `LEADFLOW_ENCRYPTION_KEY` | `openssl rand -base64 32`. Keep a copy: stored connection secrets cannot be read without it. |
| `WORKER_SECRET` | `openssl rand -base64 32` |
| `CRON_SECRET` | `openssl rand -base64 32`. Vercel sends this with each scheduled call (*confirm*). |
| `LEADFLOW_INPROCESS_WORKER` | leave unset (a serverless function cannot run a background loop) |
| `LEADFLOW_SEED_MOCK` | leave unset |
| `DYNAMICS_WRITE_ENABLED` | leave unset until writes are authorised |

The full list with explanations is in `.env.example`.

## Scheduler

Connect's background work (checking sources, reconciliation, SLA checks, retries) runs when
something calls `/api/internal/tick` with a secret. `vercel.json` asks Vercel to call it every five
minutes; Vercel calls with `GET` and `Authorization: Bearer <CRON_SECRET>` (*confirm*). A call
without a valid secret of at least 24 characters is refused and does nothing.

Points to confirm for your plan:

- **Frequency.** As far as we know the free (Hobby) plan allows scheduled jobs only once a day and
  may reject the five-minute schedule at deploy time. Once a day is not enough: the 15-minute SLA
  check needs a call at least every five minutes. On such a plan either upgrade, or delete the
  `crons` entry from `vercel.json` and have another timer you control send
  `POST https://<your address>/api/internal/tick` with `Authorization: Bearer <WORKER_SECRET>`
  every one to five minutes. The timer must be a hosted service, never a staff computer.
- **Run time.** The endpoint asks for up to 300 seconds. If your plan's limit is lower, a long run
  is cut off; unfinished jobs stay queued and are picked up by the next call.
- **Production only.** Vercel runs scheduled jobs on the production deployment, not previews.

## What behaves differently from an always-on host

- **Cold starts.** The first request after idle connects to the database and checks migrations,
  so it is slower. Migrations are forward-only and additive, and are applied at that moment.
- **Rate limits are per instance.** Sign-in, form intake and scheduler rate limits are held in
  memory, so with several instances the effective limit is higher than configured. Put the provider's
  firewall or rate limiting in front if this matters.
- **No local disk.** Connect stores everything in PostgreSQL, so nothing is lost, but nothing can be
  written beside the app either.
- **Outbound addresses are not fixed** unless your plan provides them. If Dynamics, the database or a
  WordPress site restricts by address, allow-listing will not work without that.
- **Data location.** Choose the function region and database region to suit where customer data may
  be held, and record the choice in [RISK-REGISTER](RISK-REGISTER.md).

## Not done

No Vercel deployment, no Vercel scheduled call, no hosted PostgreSQL connection from Vercel and no
Entra sign-in on a Vercel address have been tried. The scheduler entry point's authorisation and the
schedule file are covered by `tests/tick-endpoint.test.ts`.
