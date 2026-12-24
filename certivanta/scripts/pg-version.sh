# Sourced by the backup scripts. A dump made or restored by tools newer than the server can contain settings the server rejects.
# Usage: newer_than_server pg_dump "$DATABASE_SERVICE_URL"  (succeeds, and explains on stderr, when the tool is newer)
newer_than_server() {
  local tool server
  tool=$("$1" --version | sed -E 's/^[^0-9]*([0-9]+).*/\1/'); server=$(($(psql -At "$2" -c "show server_version_num") / 10000))
  [ "$tool" -gt "$server" ] || return 1
  echo "$1 is version $tool but the server is version $server. Use version $server PostgreSQL client tools, or the restore can fail." >&2
}
