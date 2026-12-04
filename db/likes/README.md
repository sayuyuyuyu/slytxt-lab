# いいね（D1）

記事ページの「いいね」を数えるテーブルです。短文フィードと同じ D1（`slytxt-feed`）に置くので、バインディングは既存の `FEED` をそのまま使います（`wrangler.jsonc` の `d1_databases`。切り替えまでは Pages のバインディング）。

| 役割 | 場所 |
| --- | --- |
| テーブル定義 | `db/likes/0001_init.sql` |
| API（`GET` / `POST /api/likes`） | `functions/api/likes.ts` → `src/lib/likes/api.ts` |
| 数え方と保存 | `src/lib/likes/store.ts` |
| 記事ページのボタン | `src/components/LikeButton.astro`（`ArticleLayout` から置く） |

## データの形

`article_likes` の1行が「ある記事を、あるブラウザが押した」記録です。

- `slug` … カテゴリと記事 slug を合わせたもの（例 `tech/2026-11-04`）。Projects と短文フィードは対象外。
- `visitor` … 初回の送信時に配る `slytxt_visitor` cookie の UUID。主キーの一部なので、同じブラウザから同じ記事へは1行しか入りません。
- `created_at` … 記録した時刻（ISO 8601）。

件数は `slug` で数えるだけで、別の集計テーブルは持ちません。管理画面はありません。集計は `./scripts/feed.sh sql "SELECT slug, COUNT(*) FROM article_likes GROUP BY slug ORDER BY 2 DESC"` で見られます。

## 準備

`./scripts/feed.sh db` が `db/*/*.sql` を本番 D1 に順に適用します（`CREATE TABLE IF NOT EXISTS` なので何度でも実行できます）。生のコマンドを使う場合は次のとおりです。

```sh
npx wrangler@latest d1 execute slytxt-feed -c tools/feed-cloudflare/wrangler.toml --remote --file db/likes/0001_init.sql
```

ローカルの `wrangler pages dev` で試すときも、同じファイルを `--local` で適用します。

```sh
npx wrangler d1 execute slytxt-feed --local --config db/feed/wrangler.local.toml --file db/likes/0001_init.sql
```

テーブルが無いまま API を叩くと、`/api/likes` は 503 と理由を返します（数が 0 に見えるだけにしないため）。

## 二重押下と連打

- `(slug, visitor)` の主キーと `INSERT OR IGNORE` で、同じブラウザからの2回目以降は増えません。
- クライアント側は送信中と送信後にボタンを無効にします。
- 別のブラウザや cookie を消した場合は別の1票になります。ログインが無い前提なので、そこは許容しています。
