/**
 * E2E 用にサイトをローカル起動する。
 * scripts/prepare-ui-fixture.mjs と同じ流儀で、使い捨てコピーに
 * 埋め込み確認用の記事を足してビルドし、astro preview で配信する。
 * 実コンテンツとチェックアウトには触れない。
 */
import { execFileSync, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = await mkdtemp(path.join(tmpdir(), "slytxt-e2e-site-"));

for (const name of ["src", "public", "package.json", "astro.config.mjs", "tsconfig.json"]) {
  const source = path.join(root, name);
  if (!(await stat(source).catch(() => null))) continue;
  await cp(source, path.join(target, name), { recursive: true });
}
await symlink(path.join(root, "node_modules"), path.join(target, "node_modules"), "dir");
for (const collection of ["tech", "misc", "comic", "game", "anime", "projects"]) {
  await mkdir(path.join(target, "src", "content", collection), { recursive: true });
}

// 埋め込み確認用の記事。本文に単独行で置いた Spotify の URL が
// 公開側（remark-embed）でプレイヤーになることを E2E で見る。
await writeFile(
  path.join(target, "src", "content", "comic", "e2e-embed.md"),
  [
    "---",
    "title: E2E 埋め込み確認",
    "description: E2E 用の埋め込み確認記事。",
    "published: 2026-11-04",
    "---",
    "",
    "## 埋め込みテスト",
    "",
    "これはスタイル比較用の段落です。",
    "",
    "https://open.spotify.com/track/5oCptG3RbPTbXKFpVjUgmw",
    ""
  ].join("\n")
);

// Projects のカード（stretched link）を確認するための記事。
await writeFile(
  path.join(target, "src", "content", "projects", "e2e-project.md"),
  [
    "---",
    "title: E2E プロジェクト",
    "description: E2E 用のプロジェクト。",
    "started: 2026-11-01",
    "status: active",
    "tags:",
    "  - E2E",
    "---",
    ""
  ].join("\n")
);

const bin = (name) => path.join(root, "node_modules", ".bin", name);
execFileSync(bin("astro"), ["build", "--force"], { cwd: target, stdio: "inherit" });
execFileSync(bin("pagefind"), ["--site", "dist", "--glob", "**/*.html"], {
  cwd: target,
  stdio: "inherit"
});

// `--ignore-lock` は必須。Astro 7 はエージェント配下で `astro preview` を
// 自動的にデーモン化するため、付けないとこのプロセスが即座に 0 で終了し、
// Playwright の webServer が「exited early」で落ちる（CI では再現しない）。
const child = spawn(bin("astro"), ["preview", "--port", "4321", "--host", "127.0.0.1", "--ignore-lock"], {
  cwd: target,
  stdio: "inherit"
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 0));
