#!/bin/sh

set -eu

number="${1:-}"
if [ -z "$number" ]; then
  echo "usage: scripts/merge-pr.sh <pr-number>" >&2
  exit 2
fi

status="$(gh pr view "$number" --json mergeStateStatus --jq .mergeStateStatus)"
if [ "$status" = "UNKNOWN" ]; then
  sleep 5
  status="$(gh pr view "$number" --json mergeStateStatus --jq .mergeStateStatus)"
fi

if [ "$status" = "BEHIND" ]; then
  gh pr update-branch "$number" >/dev/null
  echo "PR #$number を main に追いつかせました" >&2
fi

gh pr merge "$number" --squash --delete-branch --auto
