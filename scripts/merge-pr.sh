#!/bin/sh

set -eu

number="${1:-}"
if [ -z "$number" ]; then
  echo "usage: scripts/merge-pr.sh <pr-number>" >&2
  exit 2
fi

gh pr merge "$number" --squash --delete-branch --auto
