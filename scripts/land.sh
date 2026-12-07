#!/bin/sh

set -eu

cd "$(dirname "$0")/.."

usage() {
  printf '%s\n' \
    "usage: scripts/land.sh <pr-number>" \
    "" \
    "PR を squash マージ（auto-merge）し、マージ後に Issue を閉じて" \
    "ローカルブランチを消します。マージ済みの PR には何もせず成功します。" \
    "" \
    "対応 Issue は PR 本文の Closes #番号 か、ブランチ名の issue-番号 から判定します。" \
    "環境変数 LAND_TIMEOUT_SECONDS でマージ待ちの上限秒数を変えられます（既定 1800）。"
}

case "${1:-}" in
  --help|-h)
    usage
    exit 0
    ;;
  "")
    usage >&2
    exit 2
    ;;
esac

number="${1}"

state="$(gh pr view "$number" --json state --jq .state 2>/dev/null || true)"
if [ -z "$state" ]; then
  echo "PR #$number が見つかりません" >&2
  exit 1
fi

if [ "$state" = "CLOSED" ]; then
  echo "PR #$number はマージされずに閉じています" >&2
  exit 1
fi

if [ "$state" != "MERGED" ]; then
  auto="$(gh pr view "$number" --json autoMergeRequest --jq 'if .autoMergeRequest == null then "off" else "on" end')"
  if [ "$auto" = "off" ]; then
    scripts/merge-pr.sh "$number"
  fi

  timeout="${LAND_TIMEOUT_SECONDS:-1800}"
  deadline=$(( $(date +%s) + timeout ))
  while true; do
    info="$(gh pr view "$number" --json state,mergeStateStatus --jq '[.state, (.mergeStateStatus // "")] | @tsv' 2>/dev/null || true)"
    state="$(printf '%s' "$info" | cut -f1)"
    merge_state="$(printf '%s' "$info" | cut -f2)"
    if [ "$state" = "MERGED" ]; then
      break
    fi
    if [ "$state" = "CLOSED" ]; then
      echo "PR #$number はマージされずに閉じています" >&2
      exit 1
    fi
    if [ "$merge_state" = "BEHIND" ]; then
      gh pr update-branch "$number" >/dev/null 2>&1 || true
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      echo "PR #$number が $timeout 秒以内にマージされませんでした" >&2
      exit 1
    fi
    sleep 15
  done
fi

echo "PR #$number はマージ済みです"

issues="$(gh pr view "$number" --json body,headRefName --jq '([(.body // "") | scan("(?i)(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+#([0-9]+)") | .[0]] + [((.headRefName // "") | capture("(?:^|[-_/])issue[-_](?<n>[0-9]+)(?:[-_]|$)") | .n)]) | unique | .[]' 2>/dev/null || true)"

if [ -n "$issues" ]; then
  for issue in $issues; do
    issue_state="$(gh issue view "$issue" --json state --jq .state 2>/dev/null || true)"
    if [ "$issue_state" = "OPEN" ]; then
      gh issue close "$issue"
      echo "Issue #$issue を閉じました"
    else
      echo "Issue #$issue はすでに閉じています"
    fi
  done
else
  echo "対応 Issue が見つかりませんでした"
fi

branch="$(gh pr view "$number" --json headRefName --jq .headRefName)"
if [ -n "$branch" ] && [ "$branch" != "main" ]; then
  if git show-ref --verify --quiet "refs/heads/$branch"; then
    if git branch -D "$branch" 2>/dev/null; then
      echo "ローカルブランチ $branch を消しました"
    else
      echo "ローカルブランチ $branch を消せませんでした（作業中の場合があります）"
    fi
  fi
fi
