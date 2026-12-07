# 公開メディア配信（media.slytxt.dev）

しらゆラボの公開済み画像を配信する専用 Worker です。Obsidian プラグインと短文フィードが使う Cloudflare R2 バケット `slytxt-writer-media` のうち、`pub/` プレフィックスだけを返します。`pub/` 以外のキー（旧 writer 時代の `draft/` など）は 404 になります。

## デプロイ

```sh
npx wrangler deploy -c tools/media-cloudflare/wrangler.toml
```

`wrangler.toml` の `routes` により `https://media.slytxt.dev` に割り当たります。バケット `slytxt-writer-media` は作成済みのものを使います（無い場合は `npx wrangler r2 bucket create slytxt-writer-media` で作成します）。

## アップロード（Obsidian プラグインのカバー画像用）

配信（`GET` / `HEAD`）に加えて、`PUT /<キー>` で画像を `pub/` へ直接アップロードできます。

- キーの形式は配信と同じです（UUID または 32 桁 hex + `jpg` / `png` / `gif` / `webp`）。
- ファイルサイズの上限は 8MB です。
- 認証には secret `UPLOAD_TOKEN` と一致する Bearer トークンが必要です。未設定の間は 503 を返します。

```sh
npx wrangler secret put UPLOAD_TOKEN -c tools/media-cloudflare/wrangler.toml
```

プラグイン側の設定（slytxt publish の「アップロード用トークン」）に同じ値を入れます。トークンを変更したら両方を差し替えます。

## キャッシュと画像の削除

レスポンスには `cache-control: public, max-age=31536000, s-maxage=300, immutable` を付けます。URL が内容ハッシュのためブラウザには 1 年間キャッシュさせ、R2 から画像を消しても CDN に残り続けないようエッジ（`s-maxage`）の寿命を 300 秒にしています。

このため、画像を削除してから `media.slytxt.dev` が 404 を返すまで最大で約 5 分かかります。削除の確認は次の順で行います。

1. `npx wrangler r2 object delete slytxt-writer-media/pub/<key>` を実行し、`Delete complete.` を確認する。
2. `npx wrangler r2 object get slytxt-writer-media/pub/<key>` が `The specified key does not exist.` を返すことを確認する（R2 側の削除）。
3. 5 分以上待ってから `curl -sI https://media.slytxt.dev/<key>` を実行し、`HTTP/2 404` を確認する（エッジ側の反映）。

すぐに消したい場合は、Cloudflare ダッシュボードのゾーン `slytxt.dev` の「キャッシュの消去」から `https://media.slytxt.dev/<key>` を個別にパージします（手動操作のためこのリポジトリの手順には含めていません）。ブラウザが取得済みの画像は、パージ後もブラウザキャッシュから表示される場合があります。
