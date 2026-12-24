#!/usr/bin/env bash
# Restores a backup into a scratch database, compares row counts with the source, then drops the scratch database.
set -euo pipefail
FILE=${1:?Give the backup file}; : "${DATABASE_SERVICE_URL:?}" "${BACKUP_PASSPHRASE:?}"
. "$(dirname "$0")/pg-version.sh"; if newer_than_server pg_restore "$DATABASE_SERVICE_URL"; then exit 1; fi
(cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" >/dev/null)
TMP=$(mktemp -d); DB="certivanta_restore_$$"; ADMIN="${DATABASE_SERVICE_URL%/*}/postgres"; TARGET="${DATABASE_SERVICE_URL%/*}/$DB"
trap 'psql -q "$ADMIN" -c "drop database if exists $DB" ; rm -rf "$TMP"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 310000 -pass env:BACKUP_PASSPHRASE -in "$FILE" | gunzip | tar -C "$TMP" -x
psql -q "$ADMIN" -c "create database $DB"; pg_restore --no-owner --exit-on-error --dbname="$TARGET" "$TMP/db.dump"
COUNT="select string_agg(t || '=' || n, ' ' order by t) from (select table_name t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text n from information_schema.tables where table_schema='public' and table_type='BASE TABLE') x"
A=$(psql -At "$DATABASE_SERVICE_URL" -c "$COUNT"); B=$(psql -At "$TARGET" -c "$COUNT"); RLS=$(psql -At "$TARGET" -c "select count(*) from pg_policies")
[ "$A" = "$B" ] || { echo "Row counts differ"; diff <(tr ' ' '\n' <<<"$A") <(tr ' ' '\n' <<<"$B"); exit 1; }
[ -f "$TMP/files.tar" ] && echo "Files in backup: $(tar -tf "$TMP/files.tar" | grep -vc '/$')"
echo "Restore verified: $(wc -w <<<"$A") tables match, $RLS security policies present"
