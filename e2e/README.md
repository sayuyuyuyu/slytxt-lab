# E2E テスト

Playwright でサイトの主要フローをローカルだけで確認します。本番（Cloudflare や外部サービス）には接続しません。CI の `e2e` ジョブでも同じテストを回しますが、必須チェックは `ci` だけのため `e2e` が失敗してもマージは止まりません。

## 実行方法

```sh
pnpm install
pnpm exec playwright install chromium
pnpm test:e2e
```

## 構成

| ファイル | 役割 |
| --- | --- |
| `e2e/site.spec.mjs` | トップ・記事・メニュー・検索・絞り込みの検証 |
| `e2e/start-site.mjs` | 使い捨てのローカルサイト起動スクリプト |

`pnpm test:e2e` は `e2e/site.spec.mjs` を実行します。PR と `main` の両方で同じテストが動きます。
