#!/usr/bin/env bash
# Starts Postgres and Supabase Auth on localhost for development, tests and CI.
# Everything lives in .local/ and is disposable: `scripts/local-services.sh reset` wipes it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; L="${BF_LOCAL_DIR:-$ROOT/.local}"; PGPORT_="${BF_PG_PORT:-54329}"; AUTH_PORT="${BF_AUTH_PORT:-54330}"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"; AUTH_VERSION=v2.200.0
run_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
stop() { [ -f "$L/auth.pid" ] && kill "$(cat "$L/auth.pid")" 2>/dev/null || true; [ -d "$L/pg" ] && run_pg "$PGBIN/pg_ctl -D $L/pg -m fast stop" >/dev/null 2>&1 || true; }
case "${1:-start}" in stop) stop; exit;; reset) stop; rm -rf "$L/pg" "$L/storage";; esac
mkdir -p "$L"
if [ ! -x "$L/supabase-auth" ]; then
  if [ -n "${SUPABASE_AUTH_BIN:-}" ]; then cp "$SUPABASE_AUTH_BIN" "$L/supabase-auth"; cp -r "$SUPABASE_AUTH_SRC/migrations" "$L/auth-migrations"
  else
    command -v go >/dev/null || { echo "Go is needed once, to build Supabase Auth $AUTH_VERSION"; exit 1; }
    rm -rf "$L/auth-src"; git clone -q --depth 1 -b $AUTH_VERSION https://github.com/supabase/auth "$L/auth-src"
    (cd "$L/auth-src" && CGO_ENABLED=0 go build -o "$L/supabase-auth" .); cp -r "$L/auth-src/migrations" "$L/auth-migrations"; rm -rf "$L/auth-src"
  fi
fi
[ -f "$L/jwt-secret" ] || head -c 48 /dev/urandom | base64 | tr -d '\n/+=' > "$L/jwt-secret"
if [ ! -d "$L/pg" ]; then
  mkdir -p "$L/pg"; if [ "$(id -u)" = 0 ]; then chown postgres "$L/pg"; P="$L"; while [ "$P" != / ]; do chmod o+x "$P"; P=$(dirname "$P"); done; fi
  run_pg "$PGBIN/initdb -D $L/pg -U postgres --auth=trust -E UTF8" >/dev/null
fi
run_pg "$PGBIN/pg_ctl -D $L/pg status" >/dev/null 2>&1 || run_pg "$PGBIN/pg_ctl -D $L/pg -w -l $L/pg/server.log -o '-p $PGPORT_ -k /tmp -c listen_addresses=127.0.0.1 -c fsync=off' start" >/dev/null
psql -q "postgresql://postgres@127.0.0.1:$PGPORT_/postgres" -v ON_ERROR_STOP=1 -f "$ROOT/database/bootstrap/000_roles.sql"
export GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin:local-only@127.0.0.1:$PGPORT_/postgres?search_path=auth" DB_NAMESPACE=auth GOTRUE_DB_MIGRATIONS_PATH="$L/auth-migrations" \
  GOTRUE_API_HOST=127.0.0.1 PORT=$AUTH_PORT API_EXTERNAL_URL="http://127.0.0.1:$AUTH_PORT" GOTRUE_SITE_URL="http://localhost:3000" \
  GOTRUE_JWT_SECRET="$(cat "$L/jwt-secret")" GOTRUE_JWT_EXP=900 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_MFA_TOTP_ENROLL_ENABLED=true GOTRUE_MFA_TOTP_VERIFY_ENABLED=true \
  GOTRUE_PASSWORD_MIN_LENGTH=12 GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true GOTRUE_RATE_LIMIT_VERIFY=1000 GOTRUE_RATE_LIMIT_TOKEN_REFRESH=1000 GOTRUE_LOG_LEVEL=warn
if ! curl -fs "http://127.0.0.1:$AUTH_PORT/health" >/dev/null 2>&1; then
  "$L/supabase-auth" migrate >"$L/auth.log" 2>&1; nohup "$L/supabase-auth" serve >>"$L/auth.log" 2>&1 & echo $! > "$L/auth.pid"
  for _ in $(seq 50); do curl -fs "http://127.0.0.1:$AUTH_PORT/health" >/dev/null 2>&1 && break; sleep .2; done
fi
curl -fs "http://127.0.0.1:$AUTH_PORT/health" >/dev/null || { tail -5 "$L/auth.log"; exit 1; }
echo "postgres 127.0.0.1:$PGPORT_  auth 127.0.0.1:$AUTH_PORT"
