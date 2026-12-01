#!/bin/sh
# 編集直後の前宣チェック。型・テスト・UI 文字を一発で通す。
# ビルドと生成物の検証は含めない（速さのため）。全体を通すときは `pnpm run verify`。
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
