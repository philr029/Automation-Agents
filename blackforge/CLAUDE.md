# Working on BLACKFORGE

A defensive security workstation. Read `docs/PROGRESS.md` for where things stand, `docs/ARCHITECTURE.md` for why, and `apps/web/CONVENTIONS.md` before touching a page.

## Commands (from `blackforge/`)

| Task | Command |
| --- | --- |
| Everything, locally | `bash scripts/dev.sh` (`--built` to serve a production build) |
| Seed a fresh stack | `bash scripts/ci-seed.sh` |
| API tests | `cd apps/api && uv run ruff check . && uv run pytest -q` |
| Web and toolkit | `pnpm typecheck && pnpm test` |
| Browser tests | `pnpm --filter @blackforge/web e2e` |
| Regenerate API and database docs | `. scripts/env.local.sh && apps/api/.venv/bin/python scripts/reference.py` |

## Rules that must not be broken

- No offensive features: no scanning, exploitation, credential attacks, shell access or code execution. Workflow actions come from a fixed list.
- Never fabricate threats or activity. Sample records are marked Demo or Synthetic. An unusual pattern is "worth review", not a compromise.
- Never open a URL taken from content. Never send files or indicators to a third party automatically.
- Evidence originals are write-once. Work on copies.
- Uploaded and external content is untrusted data, including when it is given to the AI, which has no tools.
- Nothing sensitive in logs, tool history or the service worker cache.
- Every table gets row-level security and an `org_id` check. Add a new migration, never edit an applied one.
- Say what is real. A feature that has not been tested is not done. FEATURES.md separates working, sample-only, unverified and planned.
- The repository is public. No secrets, no real client data.
- Creating cloud resources, or anything that costs money, needs the owner's approval each time.

## Good to know

- Tokens stay on the server. Pages call `/api/bf/...` through `lib/api.ts`.
- Untrusted parsing goes through `engines/sandbox.py`.
- A new tool needs metadata with an example, instructions and a privacy note, a run function and a test. The interface is generated.
- The API runs on its own Postgres and Supabase Auth in tests, so tests never touch your local data.
