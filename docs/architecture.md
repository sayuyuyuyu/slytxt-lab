# アーキテクチャ

しらゆラボ（<https://slytxt.dev>）の全体構成、各要素の責務、執筆から公開までの流れをまとめます。構成の把握や障害時の切り分けに参照してください。各ツールのデプロイ手順は `tools/*/README.md` にあります。

## 全体像

![全体構成](diagrams/overview.svg)

図のソースは `docs/diagrams/overview.mmd`（Mermaid 記法）です。SVG を再生成するときは `npx ondine docs/diagrams/*.mmd` を実行します。

| 要素 | 配信先・保存先 | 入口・実装 | 詳細文書 |
| --- | --- | --- | --- |
| サイト本体 | `slytxt.dev`（Worker `slytxt-site`） | `worker/index.ts`, `src/` | `docs/workers-cutover.md` |
| 短文フィード | `slytxt.dev/feed/`, `feed.slytxt.dev`, D1 `slytxt-feed` | `src/lib/feed/`, `tools/feed-cloudflare/` | `db/feed/README.md`, `tools/feed-cloudflare/README.md` |
| いいね | `slytxt.dev/api/likes`, D1 `slytxt-feed` | `src/lib/likes/` | `db/likes/README.md` |
| X のブックマーク | `slytxt.dev/bm/<secret>/*`, KV `BOOKMARKS` | `src/lib/bookmarks/` | この文書の下部 |
| 公開メディア | `media.slytxt.dev`, R2 `slytxt-writer-media` | `tools/media-cloudflare/` | `tools/media-cloudflare/README.md` |
| 執筆・公開 | Obsidian（Mac / iPhone）→ GitHub PR | `tools/obsidian-slytxt/` | `tools/obsidian-slytxt/README.md` |

## 構成要素

### サイト本体（Cloudflare Workers）

Astro（TypeScript）で静的生成したアセットを、Worker `slytxt-site` が配信します。ドメイン `slytxt.dev` は Worker に付いており、旧 Pages プロジェクトは片付け待ちです（`docs/workers-cutover.md`）。

- コンテンツは `src/content/` の 6 コレクション（`tech` / `misc` / `comic` / `game` / `anime` / `projects`）です。ビルド時に Pagefind の検索インデックスも `dist/` へ生成します。
- 入口は `worker/index.ts` です。`/api/likes`、`/api/bookmarks/*`、`/bm/<secret>/*`、`/feed/`、`/` を `src/lib/` の処理へ振り分け、それ以外は静的アセット（`ASSETS`）をそのまま返します。
- 短文フィードの公開一覧（`/feed/`）とトップの最新 3 件は、Astro がビルドした HTML を雛形にし、サイトの Worker が D1（`FEED`）の投稿を差し込みます。トップの記事一覧と Projects は静的のままです。

#### CSS と Tailwind

CSS は `src/styles/global.css` に手書きします。Tailwind はリセット（preflight）のためだけに入れており、`@import "tailwindcss" source(none)` でユーティリティの自動生成を止めています。

走査を有効にすると記事本文やスクリプト中の単語（`hidden`、`grid` など）がクラス名として拾われ、未使用のユーティリティが配信 CSS に混ざります。`.container` が本体クラスと衝突してレイアウトを変えた例があるため、ユーティリティを意図的に使うときだけ `@source` を明示します（#692 / #693）。

#### 本文の外部リンク

本文中の外部リンクは、先頭にリンク先サイトのファビコンを付けたインライン表示とし、下線を点線にします（`src/lib/remark-external-link.mjs`）。

- アイコンは Google の favicon サービス（`google.com/s2/favicons`）から CSS の背景として読みます。リンク先のドメインは Google に渡ります。
- 画像要素を直接埋め込まないため、アイコンが取れないサイトでも表示は崩れません。
- 単独行の URL は従来どおりカード表示になり、この装飾は付きません。内部リンクと `slytxt.dev` 自身へのリンクも対象外です。

### 短文フィード（D1 と Worker: slytxt-feed）

記事未満の短文は Git ではなく D1（データベース `slytxt-feed`、バインディング `FEED`）に保存します。テーブル定義は `db/feed/0001_init.sql`、データ構造とローカル実行手順は `db/feed/README.md` を参照してください。

- 読み取りはサイトの Worker が担います。`/feed/` の一覧を `handleFeedPage` が、トップの最新 3 件を `handleHomeFeed` が、Astro がビルドした HTML の目印の間に差し込みます。HTML の組み立ては `src/lib/feed/`（`render.ts` / `page.ts`）にまとめています。
- 書き込みは Worker `slytxt-feed`（`feed.slytxt.dev`、コードは `tools/feed-cloudflare/`）が担います。投稿画面（PWA）と API を持ち、Cloudflare Access で本人だけに絞ります。
- 書き込み側の入口は `src/index.mjs` で、処理本体は `src/lib/feed/api.ts` と `src/lib/feed/compose.ts` を共有します。
- 添付画像は R2 `slytxt-writer-media` の `pub/` に置き、公開 URL は media Worker が配信します。
- リンクカードは投稿時にサーバーが OGP を取得し、`link` 列に単一オブジェクトの JSON で保存します。
- 削除は論理削除で、公開側は `deleted_at IS NULL` だけを読みます。

### いいね（D1）

記事ページの「いいね」はサイトの Worker（`/api/likes` → `src/lib/likes/api.ts`）が受け付け、D1 `slytxt-feed`（バインディング `FEED`）の `article_likes` に 1 行ずつ記録します。

テーブル定義は `db/likes/0001_init.sql`、適用手順は `db/likes/README.md` を参照してください。

- 対象は記事だけです。Projects と短文フィードは含みません。slug はカテゴリと記事 slug を合わせた `tech/2026-11-04` の形です。
- ログインは不要です。初回送信時に `slytxt_visitor` cookie（UUID、HttpOnly、有効期間 1 年）を配り、`(slug, visitor)` の主キーで二重押下を弾きます。別のブラウザや cookie 削除後は別の 1 票になります。
- 件数は `GET /api/likes?slug=...` で返し、記事ページのボタンが読み込み後に表示するため初期表示をブロックしません。書き込みは同じ URL への `POST` です。
- 集計は `article_likes` を slug で数えるだけで、管理画面はありません。

### X のブックマーク（Worker）

コードは `src/lib/bookmarks/`（取得・描画・経路処理）にあります。X API の OAuth2 認可（PKCE、スコープは `tweet.read`、`users.read`、`bookmark.read`、`offline.access`）で本人のブックマークを取得し、結果を KV バインディング `BOOKMARKS` にキャッシュします。

- 配信は秘密 URL 配下の 4 形式です。一覧（HTML）、`rss.xml`、`bookmarks.json`、`embed.js` を返します。秘密文字列が一致しない場合はすべて 404 を返し、全形式に `noindex` を付けます。サイト本体のナビゲーションからはリンクしません。
- 取得は 1 日 1 回までで、JST 朝 9 時の境界を過ぎた最初のアクセスで取り直します（Cron ではなくアクセス駆動）。
- X API のページング（`next_token`）を辿り、スナップショットに最大 100 件を保持します。投稿の画像・動画はメディア情報として保存し、カード内に表示します。
- 一覧は最初の 30 件を表示し、残りは「もっと見る」で広げます。埋め込みは 15 件までです。
- 取得に失敗しても前回の内容を保持し、一覧に notice を出します。失敗種別は `bookmarks.json` の `errorKind` にも出ます（`auth` は再認可が必要な可能性が高いもの、`temporary` は一時的なもの）。

KV（`BOOKMARKS`）に保存するキーは次の 5 種類です。

| キー | 内容 |
| --- | --- |
| `snapshot:v3` | 取得結果と失敗理由・種別 |
| `authors:v2` | 投稿者情報のキャッシュ |
| `token` | OAuth トークン一式 |
| `oauth:<state>` | 認可途中の PKCE verifier（10 分で失効） |
| `refresh-lock` | 同時更新の防止ロック |

#### 再認可の手順（トークン失効時）

refresh token が失効すると取得が失敗し続けます。一覧に「再接続」リンクが出たまま変わらない、または `bookmarks.json` の `errorKind` が `auth` のまま続く場合は再接続します。

1. ブラウザで `https://slytxt.dev/api/bookmarks/connect?key=<管理トークン>` を開きます。管理トークンは Worker の secret `BOOKMARKS_ADMIN_TOKEN` の値です（この文書には値を書きません）。`key` が一致しない場合は 404 になり、認可は始まりません。
2. X の認可画面で許可すると `/api/bookmarks/callback` に戻り、新しいトークンが KV に保存されます。古いスナップショットは同時に消去されるため、次に一覧を開いた時点で取り直されます。
3. 一覧の notice が消え、更新日時が新しくなれば復旧です。認可の途中で 10 分以上空くと state が失効するため、手順 1 からやり直します。

#### 埋め込み（embed.js）の使い方

一覧を外部ページに埋め込むスクリプトを提供しています。

```html
<div id="x-bookmarks"></div>
<script src="https://slytxt.dev/bm/<秘密文字列>/embed.js"></script>
```

- 配置先は `id="x-bookmarks"` の要素です。スクリプトタグに `data-target` 属性を付けると、そのセレクタの要素に描画します。
- 描画は Shadow DOM 内で行うため、埋め込み先の CSS とは干渉しません。色は CSS 変数 `--xb-text` / `--xb-accent` / `--xb-muted` / `--xb-border` / `--xb-card` / `--xb-surface` で埋め込み先から調整できます。
- URL に秘密文字列が含まれるため、埋め込み先は非公開の範囲に限ります。公開ページには置きません。

テストは `tests/bookmarks.test.mjs`（lib 層）、`tests/bookmarks-routes.test.mjs`（`src/lib/bookmarks/` の経路ハンドラ）、`tests/worker-routes.test.mjs`（`worker/index.ts` の振り分け）です。

### メディア（R2 と Worker: slytxt-media）

画像は非公開の R2 バケット `slytxt-writer-media` の `pub/` に置き、Worker `slytxt-media`（`media.slytxt.dev`、認証なし）から配信します。

- 記事のカバー画像は Obsidian プラグインが、短文フィードの画像は feed Worker がそれぞれ `pub/` へ上げます。
- `pub/` 以外のキーは URL を当てても 404 になります。旧来の `/media/*` URL は `public/_redirects` で `media.slytxt.dev` へ 301 リダイレクトします。
- `draft/` は旧 writer 時代の下書き用プレフィックスです。現在は書き込みません（残っているオブジェクトは順次削除します）。

## 公開フロー

![公開フロー](diagrams/publish-flow.svg)

図のソースは `docs/diagrams/publish-flow.mmd`（Mermaid 記法）です。

1. Obsidian（Mac / iPhone）のノートに下書きを書きます。サーバーへの同期はしません。
2. カバー画像は media Worker のアップロード口（`PUT media.slytxt.dev/<キー>`）へ上げ、公開 URL を frontmatter の `cover` に設定します。画像は Git に入れません。
3. プラグインの「PR を作る（公開）」が GitHub REST API でブランチ `write/<slug>` を作り、`src/content/<カテゴリ>/<slug>.md` を作成して Pull Request を開きます。同じパスの記事が既にあれば更新 PR になります。タイトル未指定で本文の先頭が見出しなら、その見出しをタイトルに使います。
4. Pull Request の CI（チェック名 `ci`）が成功することだけがマージ条件です。Cloudflare のプレビュー結果は条件に入りません。
5. プラグインが PR に自動マージ（squash）を設定します。設定できなかった場合だけ GitHub で手動マージします。
6. `main` へのマージで Cloudflare がビルドし、`slytxt.dev` に反映されます。

## 認証と秘密情報

- 短文フィードの投稿画面（`feed.slytxt.dev`）は Cloudflare Access（本人のメールアドレスのみ）で守り、Worker 側でも `x-slytxt-client: 1` を要求します。
- X ブックマークは推測不能な URL と管理トークンで守ります。
- GitHub の fine-grained PAT や API キーは使う側（プラグイン設定、各 Worker の secret）に置き、リポジトリには書きません。登録方法は各 `tools/*/README.md` を参照してください。

## デプロイ

- サイト本体は Cloudflare Workers（`slytxt-site`）。設定は `cloudflare.config.ts` と `wrangler.config.ts` にあり、ドメイン `slytxt.dev` は `cloudflare.config.ts` の `domains` で付けています。`main` へのマージで GitHub 連携（`Workers Builds: slytxt-site`）がビルド・デプロイします。手でデプロイするときは `pnpm build` のあと `pnpm run deploy`、ローカルで確かめるときは `pnpm run dev:worker` です。
- 2つの Worker（media / feed）は各ディレクトリの `cloudflare.config.ts` を使い、`./scripts/feed.sh deploy` または `pnpm --dir tools/<対象> run deploy` で個別にデプロイします（各 `package.json` の `devDependencies` に `cf` と `wrangler` を持ちます）。
- Workers への切り替え手順、secret の登録、独自ドメインの付け替え、`Workers Builds` チェックとの関係は `docs/workers-cutover.md` にまとめています。
