import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const allowPath = path.join(root, "ui-text-allowlist.json");
const write = process.argv.includes("--write");

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.name.endsWith(".astro") || entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function templateStrings(source) {
  const text = stripComments(source);
  const found = new Set();
  for (const match of text.matchAll(/`([^`]*)`/g)) {
    const value = match[1];
    if (!/[<][a-zA-Z]/.test(value)) continue;
    for (const node of value.split(/<[^>]*>/)) {
      const clean = node
        .replace(/\$\{[^}]*\}/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!clean) continue;
      if (JAPANESE.test(clean)) found.add(clean);
    }
  }
  return found;
}

const BANNED_GLYPHS = /[\u2197\u2600\u263C\u263E\u2315\u25D0\u276F\u2715]/;

function visibleStrings(source) {
  let text = source.replace(/^---[\s\S]*?---/, "");
  text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
  text = text.replace(/<style[\s\S]*?<\/style>/gi, "");

  const nodes = text.split(/<[^>]*>/).map((node) => node.replace(/\{[^}]*\}/g, " "));
  const found = new Set();
  for (const node of nodes) {
    const value = node.replace(/\s+/g, " ").trim();
    if (!value) continue;

    if (JAPANESE.test(value) || /^[A-Za-z][A-Za-z0-9 .&/-]{1,24}$/.test(value)) found.add(value);
  }
  return found;
}

const files = await walk(path.join(root, "src"));
const found = new Map();
const glyphOffenders = [];
for (const file of files) {
  const source = await readFile(file, "utf8");
  const relative = path.relative(root, file);
  const strings = file.endsWith(".astro")
    ? visibleStrings(source)
    : templateStrings(source);
  for (const value of strings) {
    if (!found.has(value)) found.set(value, relative);
  }
  const withoutComments = stripComments(source);
  if (BANNED_GLYPHS.test(withoutComments)) glyphOffenders.push(relative);
}

if (glyphOffenders.length) {
  console.error("アイコンに文字の字形（↗ ☾ ☼ ⌕ ◐ ❯ ✕）が使われています。SVG にしてください:");
  for (const file of glyphOffenders) console.error(`  ${file}`);
  process.exit(1);
}

const current = [...found.keys()].sort();
const allow = write ? [] : JSON.parse(await readFile(allowPath, "utf8")).map((entry) => entry.text);

if (write) {
  const entries = current.map((text) => ({ text, why: "UI に必要（見出し・カテゴリ・ナビ・操作）" }));
  await writeFile(allowPath, `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`ui-text-allowlist.json に ${entries.length} 件を書き出しました`);
  process.exit(0);
}

const allowed = new Set(allow);
const added = current.filter((text) => !allowed.has(text));
const removed = allow.filter((text) => !current.includes(text));

if (added.length || removed.length) {
  if (added.length) {
    console.error("UI に許可されていない文字があります:");
    for (const text of added) console.error(`  + ${JSON.stringify(text)} (${found.get(text)})`);
  }
  if (removed.length) {
    console.error("許可リストにあるのに UI から消えた文字があります（リストを更新してください）:");
    for (const text of removed) console.error(`  - ${JSON.stringify(text)}`);
  }
  console.error("\n文言を足すなら ui-text-allowlist.json に理由付きで追加してください。");
  process.exit(1);
}

console.log(`UI の文字 ${current.length} 件はすべて許可リストにあります`);
