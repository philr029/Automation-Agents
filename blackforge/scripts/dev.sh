#!/usr/bin/env bash
# Runs everything locally: Postgres, Supabase Auth, the API with its worker, and the web app.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
bash scripts/local-services.sh start
. scripts/env.local.sh
export BF_RUN_WORKER_IN_API=true BF_WEB_ORIGIN="${BF_WEB_ORIGIN:-http://localhost:3000}" BF_API_PUBLIC_URL="${BF_API_PUBLIC_URL:-http://127.0.0.1:8000}" BF_API_URL="${BF_API_URL:-http://127.0.0.1:8000}"
(cd apps/api && uv sync -q && .venv/bin/python -m blackforge.cli migrate && .venv/bin/python -m blackforge.cli sync-content)
trap 'kill 0' EXIT
(cd apps/api && exec .venv/bin/python -m uvicorn blackforge.main:app --host 127.0.0.1 --port 8000 --no-access-log --no-server-header) &
if [ "${1:-}" = "--built" ]; then (cd apps/web && BF_INSECURE_COOKIES=1 exec pnpm start -H 127.0.0.1 -p 3000) & else (cd apps/web && exec pnpm dev -H 127.0.0.1 -p 3000) & fi
wait
