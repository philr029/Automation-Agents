#!/usr/bin/env bash
# Starts a throwaway local PostgreSQL 16 for development and tests.
set -euo pipefail
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}; DATA=${PGDATA_LOCAL:-/tmp/sentinelpatch-pg}; PORT=${PGPORT_LOCAL:-54330}
run() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
if [ ! -f "$DATA/PG_VERSION" ]; then
  mkdir -p "$DATA"; [ "$(id -u)" = 0 ] && chown postgres "$DATA"; chmod 700 "$DATA"
  run "$BIN/initdb -D $DATA -U sentinelpatch_owner --auth=trust -E UTF8 >/dev/null"
fi
run "$BIN/pg_ctl -D $DATA status >/dev/null" || run "$BIN/pg_ctl -D $DATA -w -o '-p $PORT -k /tmp -c listen_addresses=127.0.0.1' -l $DATA/log start >/dev/null"
psql -qh 127.0.0.1 -p "$PORT" -U sentinelpatch_owner postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='sentinelpatch_app') then create role sentinelpatch_app login nosuperuser nobypassrls nocreatedb nocreaterole; end if; end \$\$"
for db in sentinelpatch sentinelpatch_test sentinelpatch_e2e; do psql -Atqh 127.0.0.1 -p "$PORT" -U sentinelpatch_owner postgres -c "select 1 from pg_database where datname='$db'" | grep -q 1 || psql -qh 127.0.0.1 -p "$PORT" -U sentinelpatch_owner postgres -c "create database $db"; done
echo "PostgreSQL ready on 127.0.0.1:$PORT (databases: sentinelpatch, sentinelpatch_test, sentinelpatch_e2e)"
