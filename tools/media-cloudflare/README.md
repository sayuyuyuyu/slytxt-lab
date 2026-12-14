# 公開メディア配信（media.slytxt.dev）

しらゆラボの公開済み画像を配信する専用 Worker です。Obsidian プラグインと短文フィードが使う Cloudflare R2 バケット `slytxt-writer-media` のうち、`pub/` プレフィックスだけを返します。`pub/` 以外のキー（旧 writer 時代の `draft/` など）は 404 になります。

## デプロイ

初回は依存をインストールします。

```sh
pnpm --dir tools/media-cloudflare install
pnpm --dir tools/media-cloudflare run deploy
```

`cloudflare.config.ts` の `domains` により `https://media.slytxt.dev` に割り当たります。バケット `slytxt-writer-media` は作成済みのものを使います（無い場合は `pnpm --dir tools/media-cloudflare exec cf r2 buckets create --name slytxt-writer-media` で作成します）。

## アップロード（Obsidian プラグインのカバー画像用）

配信（`GET` / `HEAD`）に加えて、`PUT /<キー>` で画像を `pub/` へ直接アップロードできます。

- キーの形式は配信と同じです（UUID または 32 桁 hex + `jpg` / `png` / `gif` / `webp`）。
- ファイルサイズの上限は 8MB です。
- 認証には secret `UPLOAD_TOKEN` と一致する Bearer トークンが必要です。未設定の間は 503 を返します。

```sh
cd tools/media-cloudflare
pnpm exec cf workers secrets update UPLOAD_TOKEN
```

プラグイン側の設定（slytxt publish の「アップロード用トークン」）に同じ値を入れます。トークンを変更したら両方を差し替えます。

## キャッシュと画像の削除

レスポンスには `cache-control: public, max-age=31536000, s-maxage=300, immutable` を付けます。URL が内容ハッシュのためブラウザには 1 年間キャッシュさせ、R2 から画像を消しても CDN に残り続けないようエッジ（`s-maxage`）の寿命を 300 秒にしています。

このため、画像を削除してから `media.slytxt.dev` が 404 を返すまで最大で約 5 分かかります。削除の確認は次の順で行います。

1. `pnpm --dir tools/media-cloudflare exec cf r2 objects delete pub/<key> --bucket-name slytxt-writer-media` で R2 側のオブジェクトを削除する。
2. `pnpm --dir tools/media-cloudflare exec cf r2 objects get pub/<key> --bucket-name slytxt-writer-media` が存在しないエラーを返すことを確認する（R2 側の削除）。
3. 5 分以上待ってから `curl -sI https://media.slytxt.dev/<key>` を実行し、`HTTP/2 404` を確認する（エッジ側の反映）。

すぐに消したい場合は、Cloudflare ダッシュボードのゾーン `slytxt.dev` の「キャッシュの消去」から `https://media.slytxt.dev/<key>` を個別にパージします（手動操作のためこのリポジトリの手順には含めていません）。ブラウザが取得済みの画像は、パージ後もブラウザキャッシュから表示される場合があります。
