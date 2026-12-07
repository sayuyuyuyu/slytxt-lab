
import { execFileSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = await mkdtemp(path.join(tmpdir(), "slytxt-e2e-site-"));
const cleanup = () => {
  try {
    rmSync(target, { recursive: true, force: true });
  } catch {
  }
};
process.on("exit", cleanup);

for (const name of ["src", "public", "package.json", "astro.config.mjs", "tsconfig.json"]) {
  const source = path.join(root, name);
  if (!(await stat(source).catch(() => null))) continue;
  await cp(source, path.join(target, name), { recursive: true });
}
await symlink(path.join(root, "node_modules"), path.join(target, "node_modules"), "dir");
await rm(path.join(target, "src", "content"), { recursive: true, force: true });
for (const collection of ["tech", "misc", "comic", "game", "anime", "projects"]) {
  await mkdir(path.join(target, "src", "content", collection), { recursive: true });
}

await writeFile(
  path.join(target, "src", "content", "comic", "e2e-embed.md"),
  [
    "---",
    "title: E2E 埋め込み確認",
    "description: E2E 用の埋め込み確認記事。",
    "published: 2026-11-04",
    "tags:",
    "  - 漫画",
    "  - E2E",
    "---",
    "",
    "## 埋め込みテスト",
    "",
    "これはスタイル比較用の段落です。",
    "",
    "[外部リンク](https://example.com/e2e-link)",
    "",
    "https://example.com/e2e-card",
    "",
    "https://open.spotify.com/track/5oCptG3RbPTbXKFpVjUgmw",
    ""
  ].join("\n")
);

await writeFile(
  path.join(target, "src", "content", "comic", "e2e-second.md"),
  [
    "---",
    "title: E2E 二件目の漫画記事",
    "description: タグ絞り込み確認用の記事。",
    "published: 2026-11-05",
    "tags:",
    "  - 漫画",
    "---",
    "",
    "タグ絞り込みの検証用本文です。",
    ""
  ].join("\n")
);

await writeFile(
  path.join(target, "src", "content", "misc", "e2e-adult.md"),
  [
    "---",
    "title: E2E 成人向け確認",
    "description: 成人向けゲートの確認用記事。",
    "published: 2026-11-06",
    "adult: true",
    "tags:",
    "  - 雑記",
    "---",
    "",
    "成人向けゲート解除後に表示される本文です。",
    ""
  ].join("\n")
);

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
const buildEnv = { ...process.env, SLYTXT_SKIP_OGP: "1", ASTRO_TELEMETRY_DISABLED: "1" };
execFileSync(bin("astro"), ["build", "--force"], { cwd: target, stdio: "inherit", env: buildEnv });
execFileSync(bin("pagefind"), ["--site", "dist", "--glob", "**/*.html"], {
  cwd: target,
  stdio: "inherit",
  env: buildEnv
});

const child = spawn(bin("astro"), ["preview", "--port", "4321", "--host", "127.0.0.1", "--ignore-lock"], {
  cwd: target,
  stdio: "inherit",
  env: buildEnv
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => {
  cleanup();
  process.exit(code ?? 0);
});
