#!/usr/bin/env bash
# Runs the built app the way the container does. Usage: scripts/serve.sh [port]
set -euo pipefail; cd "$(dirname "$0")/.."; rm -rf .next/standalone/.next/static .next/standalone/public; cp -r .next/static .next/standalone/.next/static; [ -d public ] && cp -r public .next/standalone/public
[ -f .env.local ] && [ -z "${DATABASE_URL:-}" ] && { set -a; . ./.env.local; set +a; }; cd .next/standalone; PORT="${1:-3000}" HOSTNAME=127.0.0.1 exec node server.js
