#!/usr/bin/env bash
# Prepares the disposable local stack for the browser tests: schema, content and five demo users in one workspace.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
bash scripts/local-services.sh start; . scripts/env.local.sh
cd apps/api; PY=.venv/bin/python
$PY -m blackforge.cli migrate; $PY -m blackforge.cli sync-content
F="$BF_LOCAL_DIR/dev-owner-password"; [ -f "$F" ] || (umask 077; openssl rand -base64 24 > "$F")
if [ "$(psql -tA "$BF_DATABASE_URL" -c "select count(*) from auth.users where email='owner@blackforge.test'")" = 0 ]; then
  BF_OWNER_PASSWORD="$(cat "$F")" $PY -m blackforge.cli create-owner owner@blackforge.test --organisation "Demo workspace"
  $PY -m blackforge.cli seed-demo owner@blackforge.test
fi
