# エージェントループの回し方

このリポジトリの Issue キューを、人が張り付かずに回すための手順と停止条件を固定する。
エージェントは 1 ラウンドで Issue を 1 件処理し、マージ済みの PR を 1 つ残す。

## 誰が何をするか

- エージェント: キューから Issue を取り、ブランチを切り、実装と検証をして PR を出し、`land.sh` でマージまで進める。
- 人: キューへの Issue 追加、製品判断が必要な停止時の判断、`blocked` / `question` ラベルの付け外しを担当する。

## 前提

- リポジトリ: `sayuyuyuyu/slytxt-lab`
- キュー: `muse-overnight` ラベルの open Issue。1 Issue = 1 PR。
- 必須チェック: `ci` だけ。`e2e` は必須ではない。
- 検証: `pnpm verify`（pnpm が無ければ `./scripts/verify.sh`）。UI を変えたら `pnpm test:e2e` も実行する。
- 環境の確認: 開始前に `scripts/harness-check.sh` を実行する。

## 1 ラウンドの手順

1. キューから取る。`scripts/queue.sh --next` が最古の 1 件を出す。一覧は `scripts/queue.sh`。
   `blocked` / `question` ラベル付きと、open の PR が既にある Issue は出ない。
2. ブランチを切る。`git switch -c issue-<番号>-<slug> origin/main`。
3. 実装する。Issue を満たす最小の差分にし、無関係なリファクタリングを混ぜない。
4. 検証する。`pnpm run preflight` を回し、UI またはコンテンツを変えたら `pnpm verify` と `pnpm test:e2e` も回す。
5. PR を出す。`gh pr create --base main --title "..." --body "..."`。本文に `Closes #<番号>` を書き、draft にしない。
6. マージまで進める。`scripts/land.sh <PR番号>`。auto-merge を有効にして `ci` 通過後のマージを待ち、マージ後に Issue を閉じてローカルブランチを消す。

```sh
scripts/harness-check.sh
scripts/queue.sh --next
git switch -c issue-<番号>-<slug> origin/main
pnpm run preflight
pnpm verify
gh pr create --base main --title "..." --body "... Closes #<番号>"
scripts/land.sh <PR番号>
```

## マージのスクリプト

マージまわりの二つのスクリプトの役割は、次のとおり。

- `scripts/merge-pr.sh <PR番号>`: main より遅れていれば `gh pr update-branch` で取り込み直し、squash の auto-merge を有効にする。マージは待たない。
- `scripts/land.sh <PR番号>`: `merge-pr.sh` を呼んで auto-merge を有効にし、`ci` の通過とマージを待ち、マージ後に Issue を閉じてローカルブランチを消す。標準はこちらを使う。

## 停止条件

次のどれかに当たったら、そこで止まって人に報告する。

- キューが空（`scripts/queue.sh --next` が空）。
- 同じ理由で必須チェック `ci` が 2 回失敗した。
- 検証に実機、秘密情報、到達できないサービスが必要になった。
- 証拠では決められない製品判断が必要になった。
- PR を経由しない `main` への反映や force-push が必要になった。
- CI の runner が offline で、チェック完了の見込みがない。

## 人が見るべき点

- マージは `ci` 通過後にだけ行われる。`land.sh` の auto-merge がそれを守るので、普段は人がマージ操作を見張る必要はない。
- `pnpm verify` が通らない、または `land.sh` がタイムアウトしたら、`gh pr checks <番号>` とログを見て停止条件に当てはめる。
- キューを止めるときは Issue に `blocked` または `question` ラベルを付ける。再開したらラベルを外す。
