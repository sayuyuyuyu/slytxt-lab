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
db_id="570b8c9d-6ef3-4733-9de3-cf4b70f67c4f"
cf_cmd() { (cd "$feed_dir" && pnpm exec cf "$@"); }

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
      cf_cmd d1 query "$db_id" --local --sql "$(cat "$file")"
    done
    ;;
  *)
    usage
    exit 1
    ;;
esac
