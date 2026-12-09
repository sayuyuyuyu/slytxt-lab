#!/bin/sh

set -eu
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--fast" ]; then
  if command -v pnpm >/dev/null 2>&1; then
    pnpm check
    pnpm test
  else
    node_modules/.bin/astro check
    node --experimental-strip-types --test tests/*.test.mjs
  fi
  exit 0
fi

if command -v pnpm >/dev/null 2>&1; then
  exec pnpm run verify
fi

echo "pnpm が無いため、node_modules の実行ファイルで検証します" >&2
node_modules/.bin/astro check
node --experimental-strip-types --test tests/*.test.mjs
node_modules/.bin/astro build --force
node_modules/.bin/pagefind --site dist --glob "**/*.html"
node scripts/check-build.mjs
node ./node_modules/wrangler/bin/cf-wrangler.js build
./node_modules/.bin/cf deploy --prebuilt --dry-run
node scripts/check-comments.mjs
node scripts/check-e2e-flags.mjs
node scripts/check-ui-text.mjs
