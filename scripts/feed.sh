#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
短文フィードの運用コマンド。長いオプションを打たなくて済むようにまとめたもの。

  ./scripts/feed.sh db                 テーブルを本番 D1 に適用（db/*/*.sql）
  ./scripts/feed.sh sql "SELECT ..."   本番 D1 で SQL を実行
  ./scripts/feed.sh tables             テーブル一覧を出す
  ./scripts/feed.sh deploy             投稿 Worker（feed.slytxt.dev）をデプロイ
  ./scripts/feed.sh local-db           ローカル D1 にテーブルを作る

どのコマンドもリポジトリのルートから実行する想定。
EOF
}

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
feed_dir="$root/tools/feed-cloudflare"
db_id="$(node -e '
const fs = require("node:fs");
const text = fs.readFileSync(process.argv[1], "utf8");
const match = text.match(/bindings\.d1\(\{[\s\S]*?id:\s*"([0-9a-f-]+)"/);
if (!match) process.exit(1);
process.stdout.write(match[1]);
' "$feed_dir/cloudflare.config.ts")"
cf_cmd() { (cd "$feed_dir" && pnpm exec cf "$@"); }
sql_batch() {
  node -e '
const fs = require("node:fs");
const sql = fs.readFileSync(process.argv[1], "utf8");
const batch = sql
  .split(/;\s*(?:\r?\n|$)/)
  .map((stmt) => stmt.trim())
  .filter(Boolean)
  .map((stmt) => ({ sql: stmt }));
process.stdout.write(JSON.stringify(batch));
' "$1"
}

case "${1:-}" in
  db)
    for file in "$root"/db/*/*.sql; do
      cf_cmd d1 query "$db_id" --sql "$(cat "$file")"
    done
    ;;
  sql)
    [ $# -ge 2 ] || { echo '使い方: ./scripts/feed.sh sql "SELECT ..."' >&2; exit 2; }
    cf_cmd d1 query "$db_id" --sql "$2"
    ;;
  tables)
    cf_cmd d1 query "$db_id" --sql "SELECT name FROM sqlite_master WHERE type='table'"
    ;;
  deploy)
    cf_cmd deploy
    ;;
  local-db)
    for file in "$root"/db/*/*.sql; do
      cf_cmd d1 raw "$db_id" --local --batch "$(sql_batch "$file")"
    done
    ;;
  *)
    usage
    exit 1
    ;;
esac
