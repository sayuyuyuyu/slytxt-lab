# Obsidian プラグイン（slytxt publish）

Mac / iPhone の Obsidian で書いたノートを、`slytxt-lab` へ Pull Request として公開するプラグインです（#707 で旧 writer から移行）。執筆中はノート画面に余計な UI を出しません。

## コマンドと機能

| コマンド・操作 | 動作 |
| --- | --- |
| **PR を作る（公開）**（または左リボンの送信アイコン） | 公開直前のパネルを開き、タイトル・説明・サムネイル・カテゴリ・タグを確認・微修正して PR を作成し、自動マージ（squash）を設定する |
| **画像をアップロードして挿入**（または左リボンの画像アイコン） | 画像を media Worker へアップロードし、カーソル位置に差し込む |
| **カバー画像をアップロード** | 画像を media Worker へ上げ、公開 URL を frontmatter の `cover` に設定する |
| **埋め込み URL を挿入** | YouTube・Spotify・X などの URL を単独段落として挿入する |

- プロパティが空のままでも公開できます。公開日と更新日だけは再公開のためノートの frontmatter に残します。
- サムネイルはパネルで「本文の先頭の画像」「本文の画像」「画像をアップロード」「なし」から選べます（既定は本文の先頭の画像、画像が無ければなし）。
- 公開状態の確認は作成された PR で行います。

## インストール（自分の Vault へ）

1. このディレクトリで依存を入れてビルドする。

   ```sh
   pnpm install
   node esbuild.config.mjs
   ```

2. Vault 内に `.obsidian/plugins/slytxt-publish/` を作り、`main.js`・`manifest.json`・`styles.css` をコピーする。
3. Obsidian の設定 → コミュニティプラグイン → インストール済みを再読み込みし、`slytxt publish` を有効にする。
4. 設定 → `slytxt publish` で、オーナー（`sayuyuyuyu`）・リポジトリ（`slytxt-lab`）・ベースブランチ（`main`）・既定カテゴリ・GitHub トークンを入れる。カバー画像のアップロードを使う場合は、アップロード用トークン（media Worker の `UPLOAD_TOKEN` と同じ値）も入れる。

### GitHub トークン

fine-grained PAT を作成し、対象リポジトリを `slytxt-lab` だけに絞って次の権限を付けます。

- `Contents`: Read and write（ブランチ作成・ファイル書き込み）
- `Pull requests`: Read and write（PR 作成）
- `Checks`: Read-only（公開後の CI 失敗通知）

トークンは Vault 内の `.obsidian/plugins/slytxt-publish/data.json` にだけ保存されます。Vault を共有・同期している場合は一緒に移動するため、扱いに注意してください。

## 使い方

1. ノートに本文を書く（frontmatter は無くてよい）。
2. 画像や埋め込みを入れる場合は、左リボンまたは右クリックメニューから **画像をアップロードして挿入**・**埋め込み URL を挿入** を使う。
3. **PR を作る（公開）** を実行して公開パネルを開く。frontmatter に未入力の項目は次の規則で初期値が入るため、必要ならパネル上で直してから公開する。

   | 項目 | 初期値の規則 |
   | --- | --- |
   | タイトル | 本文の最初の見出し、または先頭行 |
   | 説明 | タイトル行とタグ行・埋め込み行を除いた書き出し |
   | カテゴリ | 設定の既定値 |
   | タグ | 本文の `#タグ` |
   | サムネイル | 本文の最初の画像（画像が無ければなし） |

4. PR 作成に成功すると「公開しました」のモーダルが出て、記事 URL・PR リンク・X 投稿ボタンから確認できる。
5. CI が通れば自動マージされ、記事ページに反映される。

## 仕組み

- 記事のパス・ブランチ名・公開 URL の規則は `src/lib/slug.ts` にまとめています。ブランチ名はカテゴリによらず `write/<slug>` です。
- frontmatter はサイトのスキーマに合わせてキー順を固定し、必要な値だけ引用します（`src/lib/frontmatter.ts`）。
- GitHub 通信は `src/lib/github.ts` に閉じ込め、HTTP を差し替え可能にしています（Obsidian では `requestUrl` を渡します）。手順（ブランチ作成 → ファイル書き込み → PR 作成）と失敗時のメッセージはテストで検証しています。
- 公開パネルの初期値計算は `src/lib/note-properties.ts` の純関数にまとめています。ノート側の frontmatter へは、PR 作成後に `published` と `updated` だけを `processFrontMatter` で書き戻します。

## 開発

```sh
pnpm install
node esbuild.config.mjs --watch   # main.js を監視ビルドする
pnpm typecheck                    # このディレクトリの tsc
```

純粋なロジック（slug・frontmatter・公開一式・GitHub 手順）はリポジトリ直下のテストで検証しています。

```sh
cd ../..
node --experimental-strip-types --test tests/obsidian-*.test.mjs
```

## 注意

- iPhone 実機での通し確認（下書き作成 → 画像添付 → frontmatter 入力 → PR 作成 → 自動マージ → 記事ページ反映）はまだ行っていません。
- カバー画像の切り抜きは未実装のため、選んだ画像がそのまま上がります。
