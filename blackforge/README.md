# BLACKFORGE CLOUD

Intelligence. Investigation. Defence.

A private, defensive cybersecurity workstation that runs in the browser: assessments and findings, incident and log analysis, packet analysis, evidence and custody, threat intelligence, Microsoft posture reviews, a 60-tool toolkit, training, notes, reports and an optional AI assistant.

It documents, analyses and reports. It has no scanning, exploitation, credential-attack or remote-command features, by design.

## Run it on your computer

You need Node 22, pnpm 10, Python 3.13 with [uv](https://docs.astral.sh/uv/), PostgreSQL 16 and, the first time only, Go (to build Supabase Auth).

```bash
cd blackforge
pnpm install
(cd apps/api && uv sync)
bash scripts/ci-seed.sh     # local database, sign-in service, training content and a demo workspace
bash scripts/dev.sh         # http://localhost:3000
```

Sign in as `owner@blackforge.test`. The password is generated on your machine and saved in `.local/dev-owner-password`. You will be asked to set up an authenticator app, because the workspace never opens on a password alone.

To start empty instead, skip `ci-seed.sh`, run `dev.sh` once, then in `apps/api` run `. ../../scripts/env.local.sh && uv run python -m blackforge.cli create-owner you@example.com`.

## Where things are

| Folder | What it holds |
| --- | --- |
| `apps/web` | Next.js app, and the server layer that keeps sign-in tokens out of the browser |
| `apps/api` | FastAPI service, background worker and analysis engines |
| `packages/toolkit` | The 60 tools. They run on the user's device |
| `packages/content` | Original training paths and labs, as JSON |
| `database` | SQL migrations and the local bootstrap |
| `infrastructure` | API container |
| `scripts` | Local stack, seeding and generated docs |

## Read next

[Features and their real status](docs/FEATURES.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Costs](docs/COSTS.md) · [Backup and recovery](docs/BACKUP_RECOVERY.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Testing](docs/TESTING.md) · [Progress](docs/PROGRESS.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md) · [Notes for coding agents](CLAUDE.md)
