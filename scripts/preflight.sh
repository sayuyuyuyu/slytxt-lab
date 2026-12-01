#!/bin/sh

set -eu
cd "$(dirname "$0")/.."

if command -v pnpm >/dev/null 2>&1; then
  pnpm check
  pnpm test
  pnpm run check:ui-text
else
  node_modules/.bin/astro check
  node --experimental-strip-types --test tests/*.test.mjs
  node scripts/check-ui-text.mjs
fi
