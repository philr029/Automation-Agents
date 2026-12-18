#!/usr/bin/env bash
# Applies the migration to a throwaway PostgreSQL cluster and checks the usage
# counters. Needs PostgreSQL server binaries (15+); no existing database is touched.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# PostgreSQL refuses to run as root; hand over to the postgres user if we are.
if [ "$(id -u)" = "0" ]; then
  WORK="$(mktemp -d)"
  cp -r "$ROOT/supabase" "$ROOT/tests" "$WORK/"
  chmod -R a+rX "$WORK"
  exec runuser -u postgres -- bash "$WORK/tests/db.sh"
fi

BIN="${PG_BIN:-}"
if [ -z "$BIN" ]; then
  if command -v initdb >/dev/null 2>&1; then BIN="$(dirname "$(command -v initdb)")"
  else BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$BIN/initdb" ] || { echo "PostgreSQL server binaries not found. Set PG_BIN." >&2; exit 2; }

DATA="$(mktemp -d)"
PORT="${PG_TEST_PORT:-54331}"
cleanup() { "$BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT

"$BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -c listen_addresses='' -k $DATA" -w start >/dev/null
PSQL=("$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$DATA" -p "$PORT" -U postgres -d postgres)

# The roles Supabase provides.
"${PSQL[@]}" -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
                 grant usage on schema public to anon, authenticated, service_role;
                 alter default privileges in schema public grant all on tables to service_role;"
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f "$ROOT/tests/usage.test.sql" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //'

# 20 callers race for a limit of 5: exactly 5 may win.
for i in $(seq 20); do
  "${PSQL[@]}" -At -c "set role service_role; select public.horizon_ai_reserve('race', 'w', 1, 5);" >> "$DATA/race.out" &
done
wait
WON="$(grep -c '^t$' "$DATA/race.out" || true)"
[ "$WON" = "5" ] || { echo "FAIL: $WON concurrent reservations succeeded, expected 5" >&2; exit 1; }
echo "ok - 20 concurrent reservations against a limit of 5: exactly 5 succeeded"
