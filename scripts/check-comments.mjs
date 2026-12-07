import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lineIndex, scannerFor, stripComments } from "./lib/comments.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fix = process.argv.includes("--fix");

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

async function collectTargets() {
  const targets = [];
  for (const dir of ["src", "worker", "scripts", "db", ".github", "tests", "e2e"]) {
    for (const file of await walk(path.join(root, dir))) targets.push(file);
  }
  const toolsDir = path.join(root, "tools");
  let toolEntries = [];
  try {
    toolEntries = await readdir(toolsDir, { withFileTypes: true });
  } catch {
    toolEntries = [];
  }
  for (const tool of toolEntries) {
    if (!tool.isDirectory()) continue;
    const srcDir = path.join(toolsDir, tool.name, "src");
    if ((await stat(srcDir).catch(() => null))?.isDirectory()) {
      for (const file of await walk(srcDir)) targets.push(file);
    }
    const appJs = path.join(toolsDir, tool.name, "public", "app.js");
    if ((await stat(appJs).catch(() => null))?.isFile()) targets.push(appJs);
    const mainTs = path.join(toolsDir, tool.name, "main.ts");
    if ((await stat(mainTs).catch(() => null))?.isFile()) targets.push(mainTs);
  }
  let rootEntries = [];
  try {
    rootEntries = await readdir(root, { withFileTypes: true });
  } catch {
    rootEntries = [];
  }
  for (const entry of rootEntries) {
    if (entry.isFile()) targets.push(path.join(root, entry.name));
  }
  return targets;
}

const targets = await collectTargets();
let total = 0;
const issues = [];
for (const file of targets) {
  const scan = scannerFor(file);
  if (!scan) continue;
  const text = await readFile(file, "utf8");
  const comments = scan(text);
  if (comments.length === 0) continue;
  total += comments.length;
  if (fix) {
    await writeFile(file, stripComments(text, comments));
    continue;
  }
  const relative = path.relative(root, file);
  for (const comment of comments) {
    const snippet = text.slice(comment.start, comment.end).replace(/\s+/g, " ").trim();
    issues.push(`${relative}:${lineIndex(text, comment.start) + 1}: ${snippet}`);
  }
}

if (fix) {
  console.log(`${total} 件のコメントを削除しました`);
  process.exit(0);
}

if (issues.length > 0) {
  for (const issue of issues) console.log(issue);
  console.error(`${issues.length} 件のコメントがあります`);
  process.exit(1);
}

console.log("コメントはありません");
