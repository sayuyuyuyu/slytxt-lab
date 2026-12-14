# 短文フィード（D1）

記事コレクション（`src/content/`、PR 経由）とは別の短文用レーンです。投稿は Git ではなく Cloudflare D1 に保存し、公開一覧（`/feed/`）はサイトの Worker が D1 を読んで HTML を組み立てます。

| 役割 | 場所 |
| --- | --- |
| テーブル定義 | `db/feed/0001_init.sql` |
| 読み取り（型・SQL・HTML）と投稿 API の処理 | `src/lib/feed/` |
| 公開一覧 `GET /feed/` | `worker/index.ts` → `src/lib/feed/page.ts` |
| ページの外枠 | `src/pages/feed/index.astro`（静的ビルド） |
| 投稿画面（PWA）と投稿 API | `tools/feed-cloudflare/` |
| 本文のスタイル | `src/styles/global.css` の `.feed-*` |

## 公開ページの組み立て

`/feed/` は静的ではなく、サイトの Worker が返します。ページ送りは `?before=<ISO 8601>` のカーソル方式で、JavaScript は不要です。

1. Astro が `/feed/index.html` を書き出す。この HTML がヘッダー・フッター・CSS 込みの外枠になる。
2. サイトの Worker が `env.ASSETS.fetch("/feed/index.html")` で雛形を読み、`<!--feed:start-->` と `<!--feed:end-->` の間を D1 から読んだ一覧で置き換える。
3. 目印が消えると一覧が出なくなるため、`scripts/check-build.mjs` が 2 つの目印の存在を検証する。

## 準備（初回だけ）

D1 データベースにテーブルを適用します。リポジトリのルートで次を実行してください。

```sh
./scripts/feed.sh db
```

- 作成済みの `slytxt-feed` の ID は `570b8c9d-6ef3-4733-9de3-cf4b70f67c4f` で、ルートの `cloudflare.config.ts` と `tools/feed-cloudflare/cloudflare.config.ts` に設定済みです。作り直した場合だけ差し替えます。
- `scripts/feed.sh` は D1 と Worker の操作をまとめたラッパーです（`db` / `sql` / `tables` / `deploy` / `local-db`）。
- ラッパーを使わず直接適用する場合は `pnpm exec cf d1 query 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --sql "$(cat db/feed/0001_init.sql)"` を実行します。
- D1 のバインディングは `cloudflare.config.ts` の `env.FEED`（コードは `env.FEED` を読む）です。テーブルが無い場合は空の一覧に見せかけず 503 と理由を返します。

## ローカルで動かす

`pnpm run dev:worker` は D1 もローカルで動かせます。

```sh
# ローカルの D1 にテーブルを作る（初回とスキーマ変更時だけ）
pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local --batch '[{"sql":"CREATE TABLE IF NOT EXISTS feed_posts (id TEXT PRIMARY KEY, body TEXT NOT NULL, created_at TEXT NOT NULL, images TEXT NOT NULL DEFAULT '\''[]'\'', link TEXT, deleted_at TEXT)"},{"sql":"CREATE INDEX IF NOT EXISTS feed_posts_created_at ON feed_posts (created_at DESC, id DESC)"}]'
pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local --sql "$(cat db/likes/0001_init.sql)"

pnpm build
pnpm run dev:worker
```

投稿が無いと空状態が表示されます。確認用の 1 件は次のコマンドで入れられます。

```sh
pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local \
  --sql "INSERT INTO feed_posts (id, body, created_at, images, link) VALUES ('01JC0000000000000000000001', '動作確認の投稿です。', '2026-11-16T09:00:00.000Z', '[]', NULL)"
```

## データの形

`feed_posts` の 1 行が 1 投稿です。

| 列 | 内容 |
| --- | --- |
| `body` | プレーンテキスト。改行は表示に残し、URL は自動でリンクにする（Markdown は使わない） |
| `images` | `[{"key","alt","width","height"}]`。実体は R2 `slytxt-writer-media` の `pub/` に置き、`https://media.slytxt.dev/<key>` で配信する。`alt` は任意で 200 文字まで（超過は投稿時に弾く） |
| `link` | 本文の最初の URL について投稿時に取得した OGP（`url` / `title` / `description` / `image` / `site`）。取得できなければ `null` |
| `deleted_at` | 論理削除の時刻。公開側は `deleted_at IS NULL` だけを読む |

R2 のキーは media Worker が受け付ける形式（32 桁の hex または UUID + 拡張子）に合わせます。画像の `alt` は D1 側に持つため、media Worker の変更は不要です。
