# Source this for local development. Values are for this machine only.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export BF_LOCAL_DIR="${BF_LOCAL_DIR:-$ROOT/.local}" BF_PG_PORT="${BF_PG_PORT:-54329}" BF_AUTH_PORT="${BF_AUTH_PORT:-54330}"
export BF_DATABASE_URL="postgresql://postgres@127.0.0.1:$BF_PG_PORT/postgres"
export BF_SUPABASE_URL="http://127.0.0.1:$BF_AUTH_PORT" BF_AUTH_PATH=""
BF_JWT_SECRET="$(cat "$BF_LOCAL_DIR/jwt-secret")"; export BF_JWT_SECRET
[ -f "$BF_LOCAL_DIR/signing-key" ] || (umask 077; openssl rand -hex 32 > "$BF_LOCAL_DIR/signing-key")
BF_SIGNING_KEY="$(cat "$BF_LOCAL_DIR/signing-key")"; export BF_SIGNING_KEY
export BF_STORAGE_DIR="$BF_LOCAL_DIR/storage"
