# E2E テスト

Playwright でサイトの主要フローをローカルだけで確認する。
本番（Cloudflare や外部サービス）には繋がない。CI の `e2e` ジョブでも同じものを回す
（必須チェックは `ci` だけなので、赤でもマージは止まらない）。

## 実行方法

```sh
pnpm install
pnpm exec playwright install chromium
pnpm test:e2e
```

## 構成

- `e2e/site.spec.mjs` … トップ・記事・メニュー・検索・絞り込み。
- `e2e/start-site.mjs` … 使い捨てのサイトをローカルで起動する。

`pnpm test:e2e` はこの 1 本を回す。PR と main で同じものを回す。
