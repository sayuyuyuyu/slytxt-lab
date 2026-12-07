#!/bin/sh

set -eu

cd "$(dirname "$0")/.."

usage() {
  printf '%s\n' \
    "usage: scripts/queue.sh [--next|--help]" \
    "" \
    "引数なし  : 処理可能な Issue を古い順に一覧表示します" \
    "--next   : 最古の1件を '番号 タイトル' の形で表示します" \
    "--help   : この使い方を表示します" \
    "" \
    "対象は muse-overnight ラベルの open Issue です。" \
    "blocked / question ラベル付きと、open の PR が既にある Issue は除きます。" \
    "読み取り専用で、何度実行しても状態を変えません。"
}

case "${1:-}" in
  --next)
    mode=next
    ;;
  --help|-h)
    usage
    exit 0
    ;;
  "")
    mode=list
    ;;
  *)
    echo "不明な引数です: $1" >&2
    usage >&2
    exit 2
    ;;
esac

issues="$(gh issue list --label muse-overnight --state open --limit 100 --json number,title,labels,createdAt)" || {
  echo "gh issue list に失敗しました" >&2
  exit 1
}

prs="$(gh pr list --state open --limit 100 --json number,title,body,headRefName)" || {
  echo "gh pr list に失敗しました" >&2
  exit 1
}

QUEUE_MODE="$mode" ISSUES_JSON="$issues" PRS_JSON="$prs" node --input-type=module <<'EOF'
const issues = JSON.parse(process.env.ISSUES_JSON || "[]");
const prs = JSON.parse(process.env.PRS_JSON || "[]");
const skipLabels = new Set(["blocked", "question"]);
const closePattern = /(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi;
const branchPattern = /(?:^|[-_/])issue[-_](\d+)(?:[-_]|$)/i;

function referenced(issueNumber) {
  for (const pr of prs) {
    const body = pr.body || "";
    const head = pr.headRefName || "";
    for (const m of body.matchAll(closePattern)) {
      if (Number(m[1]) === issueNumber) return true;
    }
    const b = head.match(branchPattern);
    if (b && Number(b[1]) === issueNumber) return true;
  }
  return false;
}

const candidates = issues
  .filter((issue) => {
    const names = (issue.labels || []).map((label) => (label.name || "").toLowerCase());
    return !names.some((name) => skipLabels.has(name));
  })
  .filter((issue) => !referenced(issue.number))
  .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));

const lines = candidates.map((issue) => `#${issue.number} ${issue.title}`);
if (process.env.QUEUE_MODE === "next") {
  if (lines.length > 0) process.stdout.write(lines[0] + "\n");
} else {
  process.stdout.write(lines.join("\n") + (lines.length > 0 ? "\n" : ""));
}
EOF
