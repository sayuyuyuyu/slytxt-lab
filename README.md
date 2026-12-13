# しらゆラボ

[![CI](https://github.com/sayuyuyuyu/slytxt-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/sayuyuyuyu/slytxt-lab/actions/workflows/ci.yml)
[![Last commit](https://img.shields.io/github/last-commit/sayuyuyuyu/slytxt-lab)](https://github.com/sayuyuyuyu/slytxt-lab/commits/main)
[![Website](https://img.shields.io/badge/website-slytxt.dev-blue)](https://slytxt.dev/)

個人のメモと制作物を置くサイト [slytxt.dev](https://slytxt.dev/) のソースリポジトリです。開発者・運用者向けに、ローカル実行、検証、各ドキュメントへの入口をまとめています。

## 構成の概要

- フレームワークは Astro（TypeScript）と Pagefind です。
- 配信は Cloudflare Workers（Static Assets、設定は `cloudflare.config.ts` と `wrangler.config.ts`）で行っています。旧 Pages プロジェクトの片付けは [docs/workers-cutover.md](docs/workers-cutover.md) を参照してください。
- CSS は `src/styles/global.css` に手書きします。Tailwind はリセット（preflight）だけを使い、スタイルは独自クラスで当てます。
- 執筆は [Obsidian プラグイン](tools/obsidian-slytxt/README.md) で行い、Pull Request 経由で公開します。

コンテンツは `src/content/` の 6 ディレクトリに置きます。

| ディレクトリ | 内容 |
| --- | --- |
| `src/content/tech/` | 技術記事 |
| `src/content/comic/` | 漫画 |
| `src/content/game/` | ゲーム |
| `src/content/anime/` | アニメ |
| `src/content/misc/` | その他の記事 |
| `src/content/projects/` | 制作物 |

## 開発

前提は Node.js 22 以降と pnpm です。pnpm の版は `package.json` の `packageManager`（10.14.0）に従います。

```bash
pnpm install
pnpm dev            # 開発サーバーを起動する
pnpm run preflight  # 編集直後の確認（型・テスト・コメント・E2E フラグ・UI 文字。ビルドは含めない）
pnpm run verify     # 公開前の確認（型・テスト・ビルド・生成物検証・Worker・コメント・E2E フラグ・UI 文字）
./scripts/verify.sh # pnpm が無い環境で node_modules の実行ファイルから verify を回す
pnpm test:e2e       # Playwright で主要フローを確認する（手順は e2e/README.md）

pnpm build
pnpm run dev:worker # 静的アセットと /feed/・/api/* を Worker としてローカル実行する
```

### 検索の確認と環境変数

- 検索インデックス（Pagefind）は `pnpm build` 時に `dist/pagefind` へ生成されます。検索の動作確認はビルド後に `pnpm preview` で行います。
- 本番 URL は環境変数 `SITE_URL`（既定は `https://slytxt.dev`）で指定します。

### コメント禁止チェック

コードにコメントは残しません。`pnpm run check:comments`（`scripts/check-comments.mjs`）が対象ファイル内のコメントを検出し、ファイルと行を報告します。

- 対象は `src/`、`worker/`、`scripts/`、`db/`、`.github/`、`tests/`、`e2e/`、`tools/*/src/`、`tools/*/main.ts`、`tools/*/public/app.js`、ルート直下の設定ファイルです。
- 検出器は `scripts/lib/comments.mjs` にあり、`tests/check-comments.test.mjs` で誤検出と取りこぼしを防いでいます。
- 拡張子の無いファイル（`.gitignore` など）とツールの CSS（`tools/*/styles.css`、`tools/*/public/style.css`）は対象外です。

## ドキュメント

| 文書 | 内容 |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | 全体構成、各要素の責務、公開フロー |
| [docs/workers-cutover.md](docs/workers-cutover.md) | Pages から Workers への切り替え手順と残作業 |
| [docs/agent-loop.md](docs/agent-loop.md) | Issue キューを自律ループで回す手順と停止条件 |
| [AGENTS.md](AGENTS.md) | ブランチ運用、UI・文章の規約、検証手順 |
| [db/feed/README.md](db/feed/README.md) | 短文フィードの D1 テーブルと公開一覧（`/feed/`） |
| [db/likes/README.md](db/likes/README.md) | 記事の「いいね」の D1 テーブルと API |
| [tools/feed-cloudflare/README.md](tools/feed-cloudflare/README.md) | 短文フィードの投稿画面（PWA）と API（`feed.slytxt.dev`） |
| [tools/media-cloudflare/README.md](tools/media-cloudflare/README.md) | 公開メディア配信 Worker（`media.slytxt.dev`） |
| [tools/obsidian-slytxt/README.md](tools/obsidian-slytxt/README.md) | Obsidian から PR で公開するプラグイン |
| [e2e/README.md](e2e/README.md) | Playwright による E2E テストの手順 |

## 開発フロー

`main` への直接 push は禁止です。作業ブランチから Pull Request を作り、CI が通ってからマージします。

```bash
./scripts/land.sh <PR番号>   # main の取り込み直し → ci 待ち → squash merge → Issue close
```

- `main` の branch protection は strict で、必須チェックは `ci` だけです。`main` が進むと PR の必須チェックが「expected」のまま止まるため、`land.sh` は内部で `scripts/merge-pr.sh` を呼んで先に `gh pr update-branch` を実行します。
- `scripts/merge-pr.sh` は auto-merge を有効にするだけで、マージ完了は待ちません。
- 既知の失敗として、PR では `Workers Builds: slytxt-feed` と `Workers Builds: slytxt-site` が赤になることがあります。いずれも必須チェックではないため、`ci` が通ればマージできます。
