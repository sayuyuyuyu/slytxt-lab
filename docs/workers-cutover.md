# Workers への切り替え手順

サイト本体を Cloudflare Pages から Workers（Static Assets）へ移すための手順です。コードは `worker/index.ts` と `cloudflare.config.ts`（および `wrangler.config.ts`）に入っています。切り替えの本体は Cloudflare 側の操作なので、ここでは順番と確認項目だけを書きます。

## いまの状態（2026-12-09）

- 本番は Cloudflare Workers（`slytxt-site`）。`slytxt.dev` は `cloudflare.config.ts` の `domains` で付いている。手順の 1・2・4・5・6 は実施済み。
- 設定は Wrangler（`wrangler.jsonc`）から Cloudflare CLI（`cf` 1.0、`cloudflare.config.ts`）へ移行済み。Workers Builds のデプロイコマンドは `pnpm run deploy` に合わせる。
- 残りは secret の登録（手順 3）と Pages プロジェクトの削除（手順 7）。Workers Builds の `main` 連携（手順 5）と `functions/` の削除（手順 6）は実施済み。
- Pages のプロジェクト（`slytxt`）はドメインを外した状態で残っている。戻すときは手順の最後を見る。
- 経路の処理は `src/lib/` にあり、`worker/index.ts` が呼ぶ。Pages Functions（`functions/`）は削除した。

## 手順

1. ローカルで確認する。

   ```sh
   pnpm build
   pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local --batch '[{"sql":"CREATE TABLE IF NOT EXISTS feed_posts (id TEXT PRIMARY KEY, body TEXT NOT NULL, created_at TEXT NOT NULL, images TEXT NOT NULL DEFAULT '\''[]'\'', link TEXT, deleted_at TEXT)"},{"sql":"CREATE INDEX IF NOT EXISTS feed_posts_created_at ON feed_posts (created_at DESC, id DESC)"}]'
   pnpm exec cf d1 raw 570b8c9d-6ef3-4733-9de3-cf4b70f67c4f --local --sql "$(cat db/likes/0001_init.sql)"
   pnpm run dev:worker
   ```

   `/`、`/feed/`、`/api/likes?slug=game/in-2026`、`/bm/<secret>/`、`/tech/`（301）、存在しない URL（404）を確認します。

2. Worker をデプロイして、workers.dev で確認する。

   ```sh
   pnpm run deploy
   ```

   `cloudflare.config.ts` は `workersDev: true` になっており、`https://slytxt-site.<サブドメイン>.workers.dev` でも 1 と同じ確認ができます。D1 と KV は本番のものがそのまま見えるので、`/feed/` と `/bm/<secret>/` は本番データで確認できます（手順 4 実施後は `domains` に `slytxt.dev` も付いています）。

3. secret を登録する。

   ```sh
   pnpm exec cf workers secrets update X_CLIENT_ID
   pnpm exec cf workers secrets update X_CLIENT_SECRET
   pnpm exec cf workers secrets update BOOKMARKS_ADMIN_TOKEN
   pnpm exec cf workers secrets update BOOKMARKS_SECRET
   ```

   値は Pages の環境変数と同じものです。`BOOKMARKS_SECRET` は URL に含まれる秘密文字列なので、workers.dev の URL を共有しないでください。secret が未設定の間は `/bm/` と `/api/bookmarks/*` が 404 になります。

4. 独自ドメインを付け替える（実施済み）。

   - Pages のプロジェクトから `slytxt.dev` のカスタムドメインを外す。
   - `cloudflare.config.ts` の `worker` に次を足す。

     ```ts
     domains: ["slytxt.dev"],
     ```

   - `pnpm run deploy` をもう一度実行し、`https://slytxt.dev/` が Worker から返ることを確認する。

   領域の付け替え中は、Pages と Worker のどちらか一方だけが答えられるので、短い間だけ応答しない時間がある。DNS の変更ではないので、名前解決の待ちはない。切り替わったかは `curl -s -o /dev/null -w '%{http_code}' https://slytxt.dev/about.html` が `307` を返すかで分かる（Pages は 404）。

5. GitHub 連携（Workers Builds）を設定する（実施済み、`main` のみ）。

   - Cloudflare の Workers & Pages で `slytxt-site` を開き、Settings → Builds でリポジトリとブランチ（`main`）を繋ぐ。
   - ビルドコマンドは `pnpm install --frozen-lockfile && pnpm build`、デプロイコマンドは `pnpm run deploy`（内部で `build:worker` と `cf deploy --prebuilt` を実行）。Node のバージョンは `.nvmrc` に合わせる。
   - Pull Request のプレビューが必要なら、Pages のときと同じく PR ごとのデプロイを有効にする。

6. `functions/` を削除する（実施済み）。

   Worker が本番を返すようになったら、Pages Functions は不要です。`functions/` を丸ごと消し、`docs/architecture.md` と各 README の記述を Worker に合わせます。`scripts/check-build.mjs` は `dist/` だけを見るので、この削除で壊れません。

7. 後片付け。

   Pages のプロジェクトは、戻せるように数日残してから削除します。`slytxt.pages.dev` も同じタイミングで消えます（まだ残っています）。

## Workers Builds との関係

- いま PR ごとに赤くなる `Workers Builds: slytxt-feed` は、feed の投稿 Worker（`tools/feed-cloudflare/`）のビルド設定です。サイト本体の切り替えとは別物で、必須チェックでもありません。
- サイト本体を Workers にすると、`slytxt-site` の Workers Build が新しく増えます。こちらを必須チェックにするかは、GitHub の branch protection で決めます（現状は `ci` だけが必須）。
- `slytxt-feed` の赤いチェックが不要なら、Cloudflare ダッシュボードの Workers & Pages で `slytxt-feed` のビルド設定（ルートディレクトリ `tools/feed-cloudflare` やトリガー）を見直すか無効にします。

## 戻すとき

Pages のプロジェクトとカスタムドメインが残っていれば、Pages 側に `slytxt.dev` を付け直して再デプロイすれば戻せます。`functions/` を消した後は、`git revert` で戻します。
