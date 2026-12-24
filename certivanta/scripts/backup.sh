#!/usr/bin/env bash
# Encrypted backup of the database and locally stored files. Needs DATABASE_SERVICE_URL and BACKUP_PASSPHRASE.
set -euo pipefail
: "${DATABASE_SERVICE_URL:?Set DATABASE_SERVICE_URL}" "${BACKUP_PASSPHRASE:?Set BACKUP_PASSPHRASE}"
. "$(dirname "$0")/pg-version.sh"; newer_than_server pg_dump "$DATABASE_SERVICE_URL" || true
OUT=${1:-backups}; mkdir -p "$OUT"; chmod 700 "$OUT"; STAMP=$(date -u +%Y%m%dT%H%M%SZ); TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
pg_dump --format=custom --no-owner --file="$TMP/db.dump" "$DATABASE_SERVICE_URL"
STORE=${STORAGE_DIR:-.data/storage}; if [ "${STORAGE_DRIVER:-local}" = local ] && [ -d "$STORE" ]; then tar -C "$STORE" -cf "$TMP/files.tar" .; fi
tar -C "$TMP" -c . | gzip | openssl enc -aes-256-cbc -pbkdf2 -iter 310000 -salt -pass env:BACKUP_PASSPHRASE -out "$OUT/certivanta-$STAMP.bak"
(cd "$OUT" && sha256sum "certivanta-$STAMP.bak" > "certivanta-$STAMP.bak.sha256"); echo "$OUT/certivanta-$STAMP.bak"
