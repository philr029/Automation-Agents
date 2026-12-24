#!/usr/bin/env bash
# Starts a throwaway PostgreSQL on Linux, macOS or Windows (Git Bash) from the installed server programs. CI only.
set -euo pipefail
for d in "${PGBIN:-}" /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql@16/bin /usr/local/opt/postgresql@16/bin "/c/Program Files/PostgreSQL"/*/bin; do if [ -n "$d" ] && { [ -x "$d/initdb" ] || [ -x "$d/initdb.exe" ]; }; then BIN=$d; fi; done
echo "Using ${BIN:?PostgreSQL was not found}"; DATA=${RUNNER_TEMP:-/tmp}/sentinelpatch-pg
"$BIN/initdb" -D "$DATA" -U sentinelpatch_owner --auth=trust -E UTF8 --locale=C >/dev/null
printf "port = 54330\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\n" >> "$DATA/postgresql.conf"
"$BIN/pg_ctl" -D "$DATA" -w -l "$DATA/log" start >/dev/null
sql() { "$BIN/psql" -qh 127.0.0.1 -p 54330 -U sentinelpatch_owner postgres -c "$1"; }
sql "create role sentinelpatch_app login nosuperuser nobypassrls nocreatedb nocreaterole"; for db in sentinelpatch sentinelpatch_test sentinelpatch_e2e; do sql "create database $db"; done
