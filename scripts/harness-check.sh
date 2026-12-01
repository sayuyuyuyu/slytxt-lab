#!/bin/sh

set -eu

cd "$(dirname "$0")/.."

usage() {
  printf '%s\n' \
    "usage: scripts/harness-check.sh [--help]" \
    "" \
    "エージェント環境が壊れていないかを一元で確認します。" \
    "gh の認証、必須ツール（node / pnpm / gh）の版、ブランチ保護の必須チェック、キュー可読性を調べ、" \
    "1つでも欠けたら理由を出して exit 1 になります。読み取り専用です。"
}

case "${1:-}" in
  --help|-h)
    usage
    exit 0
    ;;
  "")
    ;;
  *)
    echo "不明な引数です: $1" >&2
    usage >&2
    exit 2
    ;;
esac

fail=0

echo "gh auth:"
if gh auth status; then
  echo "  OK"
else
  echo "  gh の認証がありません（gh auth login が必要）" >&2
  fail=1
fi

echo ""
echo "tools:"
for tool in node pnpm gh; do
  if command -v "$tool" >/dev/null 2>&1; then
    version="$("$tool" --version 2>&1 | sed -n '1p')"
    printf '  %s: %s\n' "$tool" "$version"
  else
    printf '  %s: 見つかりません\n' "$tool" >&2
    fail=1
  fi
done

echo ""
echo "branch protection:"
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || true)"
if [ -z "$repo" ]; then
  echo "  gh からリポジトリ名を取得できません" >&2
  fail=1
else
  if contexts="$(gh api "repos/$repo/branches/main/protection/required_status_checks" --jq '.contexts | sort | join(",")' 2>&1)"; then
    if [ "$contexts" = "ci" ]; then
      echo "  required checks: ci"
    else
      echo "  必須チェックが ci だけではありません（現在: $contexts）" >&2
      fail=1
    fi
  else
    echo "  ブランチ保護の required_status_checks を取得できません: $contexts" >&2
    fail=1
  fi
fi

echo ""
echo "queue:"
if queue_output="$(scripts/queue.sh 2>&1)"; then
  if [ -n "$queue_output" ]; then
    printf '%s\n' "$queue_output"
  else
    echo "  （処理可能な Issue はありません）"
  fi
else
  echo "  キューを読めませんでした: $queue_output" >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo ""
  echo "harness-check: 失敗（上記の理由）" >&2
  exit 1
fi

echo ""
echo "harness-check: OK"
