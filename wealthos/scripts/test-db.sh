#!/usr/bin/env bash
# Applies the migrations to a throwaway PostgreSQL cluster and runs the
# row-level security tests. Needs PostgreSQL server binaries (15+) on the
# machine; nothing is installed and no existing database is touched.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# PostgreSQL refuses to run as root; hand over to the postgres user if we are.
if [ "$(id -u)" = "0" ]; then
  WORK="$(mktemp -d)"
  cp -r "$ROOT/supabase" "$ROOT/scripts" "$WORK/"
  chmod -R a+rX "$WORK"
  exec runuser -u postgres -- bash "$WORK/scripts/test-db.sh"
fi

BIN="${PG_BIN:-}"
if [ -z "$BIN" ]; then
  if command -v initdb >/dev/null 2>&1; then BIN="$(dirname "$(command -v initdb)")"
  else BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$BIN/initdb" ] || { echo "PostgreSQL server binaries not found. Set PG_BIN." >&2; exit 2; }

DATA="$(mktemp -d)"
PORT="${PG_TEST_PORT:-54329}"
cleanup() { "$BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT

"$BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -c listen_addresses='' -k $DATA" -w start >/dev/null
PSQL=("$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$DATA" -p "$PORT" -U postgres -d postgres)

"${PSQL[@]}" -f "$ROOT/supabase/tests/00_supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "applying $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
"${PSQL[@]}" -o /dev/null -f "$ROOT/supabase/tests/rls.test.sql" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //'
