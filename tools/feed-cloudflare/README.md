# 短文フィード投稿（feed.slytxt.dev）

短文フィードの投稿画面（PWA）と投稿 API の Worker です。公開一覧はサイト側（`slytxt.dev/feed/`、`worker/index.ts` → `src/lib/feed/page.ts`）が同じ D1 を読んで返します。データ構造とテーブル定義は `db/feed/README.md` を参照してください。

## エンドポイント

| パス | 内容 |
| --- | --- |
| `/` | 投稿画面（textarea・画像添付・最近の投稿） |
| `POST /api/media` | 画像を 1 枚アップロード（`image/jpeg`・`png`・`gif`・`webp`、8MB まで）。R2 の `pub/` に置き、`{key, url}` を返す |
| `POST /api/posts` | `{body, images:[{key, alt}]}` を保存。本文の最初の URL から OGP を取得してリンクカードを作る |
| `GET /api/posts` | 直近の投稿を取得（`?before=<ISO 8601>` でカーソル指定） |
| `DELETE /api/posts/<id>` | 論理削除（公開一覧から外れる。画像の実体は R2 に残る） |

## 実装と保護

- 入口は `src/index.mjs` です。処理本体はサイト側の `src/lib/feed/api.ts` と `src/lib/feed/compose.ts`（検証・ID・OGP）を共有します。
- `public/` は Worker がそのまま配信するため Git で追跡しています。
- アイコンはサイト本体の `public/` から複製しています。差し替えたら `node tools/feed-cloudflare/scripts/prepare-assets.mjs` を実行して差分をコミットしてください（`tests/feed-assets.test.mjs` が一致を検証します）。
- 書き込み API は `x-slytxt-client: 1` ヘッダと同一オリジンを要求し、入口の Cloudflare Access と合わせて二重に守ります。

## 準備

初回はサブプロジェクトの依存をインストールします（ルートの `pnpm install` には含まれません）。

```sh
pnpm --dir tools/feed-cloudflare install
```

1. リポジトリのルートで D1 のテーブルを適用する（データベース `slytxt-feed` は作成済みで、ID は `cloudflare.config.ts` に設定済み）。

   ```sh
   ./scripts/feed.sh db
   ```

2. データベースを作り直した場合だけ、`tools/feed-cloudflare/cloudflare.config.ts` とルートの `cloudflare.config.ts` の `FEED` バインディング ID を差し替える（`scripts/feed.sh` は `tools/feed-cloudflare/cloudflare.config.ts` から ID を読む）。バインディング名は `FEED` のまま（コードは `env.FEED` を読む）。
3. Cloudflare Access で `feed.slytxt.dev` にアプリケーションを作り、本人のメールアドレスだけを許可する。
4. デプロイする。Workers Builds の GitHub 連携（ルートディレクトリ `tools/feed-cloudflare`、ビルドコマンド `pnpm install --frozen-lockfile && pnpm run build`、デプロイコマンド `pnpm exec cf deploy --prebuilt`）が `main` への push 時に動く。手動で出す場合は次を実行する。

   ```sh
   ./scripts/feed.sh deploy
   ```

画像は R2 バケット `slytxt-writer-media` の `pub/` に保存され、`https://media.slytxt.dev/<key>` で配信されます（`tools/media-cloudflare/README.md`）。

## ローカルで動かす

```sh
./scripts/feed.sh local-db
cd tools/feed-cloudflare
pnpm run dev -- --port 8791
```

`/api/posts` や `/api/media` への書き込みには `x-slytxt-client: 1` が必要です。

```sh
curl -s -X POST http://127.0.0.1:8791/api/media \
  -H 'x-slytxt-client: 1' -H 'content-type: image/png' --data-binary @test.png
```

## 投稿の削除

投稿画面の「最近の投稿」から削除すると `deleted_at` が入り、公開一覧から外れます（D1 の行は残ります）。画像の実体は R2 の `pub/` に残るため、消すときはキーを控えて手動で削除します。

```sh
pnpm --dir tools/feed-cloudflare exec cf r2 objects delete pub/<key> --bucket-name slytxt-writer-media
```

消した画像は `media.slytxt.dev` でも最大 5 分で 404 になります（`tools/media-cloudflare/README.md`）。別の記事が同じ画像を参照している可能性があるため、削除前に `grep` で参照を確認してください。

## 投稿画面の仕様

- 本文は 2000 文字までです。URL を貼ると投稿時にサーバーが OGP を取得してリンクカードを作ります（取得できなければカードなし）。
- 画像は 4 枚まで添付できます。1 枚ずつ「画像の説明（alt）」を入れられます（任意、200 文字まで）。
- 投稿すると R2 の `pub/` へ上がった画像のキーだけが D1 に入り、公開ページは `media.slytxt.dev` から読みます。
- iPhone では Safari で開いて「ホーム画面に追加」すると単体アプリとして起動します（manifest の `display: standalone`）。
