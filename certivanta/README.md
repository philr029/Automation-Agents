# Certivanta

Training. Compliance. Confidence.

A UK training, cybersecurity, AI and compliance business in one application: public website, free assessments, multi-tenant compliance software, training academy and business admin portal.

**Certivanta prepares organisations. It is not a certification body.** Readiness scores are internal indicators. The name is provisional: a UK company called Certivanta Limited already exists. Read [BUSINESS_PLAN.md](BUSINESS_PLAN.md) first.

## Run it

Needs Node 22 and PostgreSQL 16 (`initdb` and `psql` on the machine).

```bash
cp .env.example .env.local     # set APP_SECRET (openssl rand -base64 48) and DEMO_MODE=true
npm ci
npm run db:local               # throwaway PostgreSQL on port 54329
npm run db:reset               # migrations, reference content and the fictional company
npm run dev                    # http://localhost:3000
```

Sign in at `/login`. With `DEMO_MODE=true` each role has an "Open as" button. The shared password is `Harbourline-Demo-2026`. Demo accounts exist only when demo data is loaded.

| Command | Does |
|---|---|
| `npm run check` | Types, lint, content rules, unit and integration tests |
| `npm run build && npm run test:e2e` | Browser tests against a separate database |
| `npm run db:backup`, `npm run db:restore-test -- <file>` | Encrypted backup, and proof that it restores. The PostgreSQL client tools must match the server's major version |
| `npm run jobs` | Reminders, workflows, retention and queued email |
| `npm run outbox` | Emails that would have been sent |
| `npm run docs` | Refreshes the generated tables in two documents |

## Where things are

| Path | Holds |
|---|---|
| `src/app/(site)` | Public website and free tools |
| `src/app/app` | Certivanta Cloud, for customers |
| `src/app/admin` | Business admin, for staff |
| `src/lib` | Rules: scoring, permissions, reports, assistant, workflows |
| `content` | Frameworks, courses, articles, policies, help |
| `db/migrations` | Schema and row-level security |
| `brand` | Logos, social images and sample reports |

## Documents

[Project plan](PROJECT_PLAN.md), [progress and feature status](PROGRESS.md), [tasks](TASKS.md), [architecture](ARCHITECTURE.md), [database](DATABASE_SCHEMA.md), [security](SECURITY.md), [privacy](PRIVACY.md), [integrations](INTEGRATIONS.md), [deployment](DEPLOYMENT.md), [testing](TESTING.md), [design system](DESIGN_SYSTEM.md), [business plan](BUSINESS_PLAN.md), [content register](CONTENT_REGISTER.md), [changelog](CHANGELOG.md), [notes for Claude](CLAUDE.md).
