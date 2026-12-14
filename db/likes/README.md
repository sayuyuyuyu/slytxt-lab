# いいね（D1）

記事ページの「いいね」を記録する D1 テーブルと API の仕様です。短文フィードと同じ D1（`slytxt-feed`）を使うため、バインディングは既存の `FEED`（`cloudflare.config.ts` の `env.FEED`）を共有します。

| 役割 | 場所 |
| --- | --- |
| テーブル定義 | `db/likes/0001_init.sql` |
| API（`GET` / `POST /api/likes`） | `worker/index.ts` → `src/lib/likes/api.ts` |
| 数え方と保存 | `src/lib/likes/store.ts` |
| 記事ページのボタン | `src/components/LikeButton.astro`（`ArticleLayout` から配置） |

## データの形

`article_likes` の 1 行が「ある記事をあるブラウザが押した」記録です。

| 列 | 内容 |
| --- | --- |
| `slug` | カテゴリと記事 slug を合わせた値（例 `tech/2026-11-04`）。Projects と短文フィードは対象外 |
| `visitor` | 初回送信時に配る `slytxt_visitor` cookie の UUID。主キーの一部で、同一ブラウザから同一記事への重複を防ぐ |
| `created_at` | 記録した時刻（ISO 8601） |

件数は `slug` ごとに数えるだけで、別の集計テーブルや管理画面は持ちません。集計を確認するときは次のコマンドを使います。

```sh
./scripts/feed.sh sql "SELECT slug, COUNT(*) FROM article_likes GROUP BY slug ORDER BY 2 DESC"
```

## 準備

`./scripts/feed.sh db` が `db/*/*.sql` を本番 D1 に順に適用します（`CREATE TABLE IF NOT EXISTS` のため何度でも実行できます）。直接実行する場合は次のとおりです。

```sh
# 本番 D1 に適用する
pnpm exec cf d1 query 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --sql "$(cat db/likes/0001_init.sql)"

# ローカルの dev:worker 用に適用する
pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local --sql "$(cat db/likes/0001_init.sql)"
```

テーブルが無いまま API を叩くと、`/api/likes` は数が 0 に見える誤認を防ぐため 503 と理由を返します。

## 二重押下と連打

- `(slug, visitor)` の主キーと `INSERT OR IGNORE` により、同じブラウザからの 2 回目以降は件数が増えません。
- クライアント側は送信中と送信後にボタンを無効にします。
- 別のブラウザや cookie 削除後は別の 1 票になります。ログイン無しを前提としているため許容しています。
