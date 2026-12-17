#!/usr/bin/env bash
# Builds one installable ZIP per WordPress plugin into wordpress-plugin/dist/.
# Each plugin is linted with PHP first; a syntax error stops the build.
set -euo pipefail
cd "$(dirname "$0")/../wordpress-plugin"
rm -rf dist && mkdir dist
for dir in */; do
  slug="${dir%/}"
  [ "$slug" = "dist" ] || [ "$slug" = "tests" ] && continue
  main="$slug/$slug.php"
  [ -f "$main" ] || { echo "skip $slug: no $main"; continue; }
  find "$slug" -name '*.php' -print0 | xargs -0 -n1 php -l > /dev/null
  version="$(grep -m1 -E '^\s*\*\s*Version:' "$main" | sed -E 's/.*Version:\s*//' | tr -d '[:space:]')"
  zip -q -r -X "dist/$slug-$version.zip" "$slug" -x '*.DS_Store' '*/.git/*'
  echo "built dist/$slug-$version.zip"
done
