import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fix = process.argv.includes("--fix");

const JS_EXTENSIONS = new Set([".ts", ".mjs", ".js"]);
const HASH_EXTENSIONS = new Set([".yml", ".yaml", ".toml", ".sh"]);

function lineIndex(text, pos) {
  let count = 0;
  for (let i = 0; i < pos && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

function jsComments(text) {
  const sourceFile = ts.createSourceFile(
    "scan.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const literals = [];
  const found = [];
  const add = (start, end, kind) => {
    if (found.some((item) => item.start === start)) return;
    found.push({ start, end, kind });
  };
  const walk = (node) => {
    const isLiteral =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      node.kind === ts.SyntaxKind.RegularExpressionLiteral;
    if (isLiteral) literals.push({ start: node.getStart(sourceFile), end: node.end });
    for (const range of ts.getLeadingCommentRanges(text, node.pos) ?? []) {
      add(
        range.pos,
        range.end,
        range.kind === ts.SyntaxKind.SingleLineCommentTrivia ? "line" : "block",
      );
    }
    for (const range of ts.getTrailingCommentRanges(text, node.end) ?? []) {
      add(
        range.pos,
        range.end,
        range.kind === ts.SyntaxKind.SingleLineCommentTrivia ? "line" : "block",
      );
    }
    ts.forEachChild(node, walk);
  };
  walk(sourceFile);

  const insideLiteral = (pos) =>
    literals.some((literal) => pos >= literal.start && pos < literal.end);

  for (const match of text.matchAll(/\/\*[\s\S]*?\*\//g)) {
    const start = match.index ?? 0;
    if (insideLiteral(start)) continue;
    add(start, start + match[0].length, "block");
  }
  for (const match of text.matchAll(/\/\/[^\n]*/g)) {
    const start = match.index ?? 0;
    if (insideLiteral(start)) continue;
    if (found.some((item) => start >= item.start && start < item.end)) continue;
    add(start, start + match[0].length, "line");
  }
  found.sort((a, b) => a.start - b.start);
  return found;
}

function frontmatter(text) {
  const lines = text.split("\n");
  let open = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      open = i;
      break;
    }
  }
  if (open === -1) return null;
  for (let i = open + 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      const code = lines.slice(open + 1, i).join("\n");
      const offset = lines.slice(0, open + 1).join("\n").length + 1;
      return { code, offset };
    }
  }
  return null;
}

function cssComments(text) {
  const found = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < n) {
        if (text[i] === "\\") {
          i += 2;
          continue;
        }
        if (text[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i = Math.min(i + 2, n);
      found.push({ start, end: i, kind: "block" });
      continue;
    }
    i++;
  }
  return found;
}

function hashComments(text, { shebang = false } = {}) {
  const found = [];
  const lines = text.split("\n");
  let offset = 0;
  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx];
    const lineStart = offset;
    offset += lineText.length + 1;
    if (shebang && idx === 0 && lineText.startsWith("#!")) continue;
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 0; i < lineText.length; i++) {
      const ch = lineText[i];
      if (inDouble) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (inSingle) {
        if (ch === "'") inSingle = false;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        continue;
      }
      if (ch === "'") {
        inSingle = true;
        continue;
      }
      const precededByBlank = i === 0 || lineText[i - 1] === " " || lineText[i - 1] === "\t";
      if (ch === "#" && precededByBlank) {
        found.push({ start: lineStart + i, end: lineStart + lineText.length, kind: "line" });
        break;
      }
    }
  }
  return found;
}

function sqlComments(text) {
  const found = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "'") {
      i++;
      while (i < n) {
        if (text[i] === "'") {
          if (text[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "-" && text[i + 1] === "-") {
      const start = i;
      while (i < n && text[i] !== "\n") i++;
      found.push({ start, end: i, kind: "line" });
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i = Math.min(i + 2, n);
      found.push({ start, end: i, kind: "block" });
      continue;
    }
    i++;
  }
  return found;
}

function astroComments(text) {
  const found = [];
  const fm = frontmatter(text);
  if (fm) {
    for (const comment of jsComments(fm.code)) {
      found.push({ start: fm.offset + comment.start, end: fm.offset + comment.end, kind: comment.kind });
    }
  }
  const blocks = [
    { open: "<script", close: "</script>", scan: jsComments },
    { open: "<style", close: "</style>", scan: cssComments },
  ];
  for (const { open, close, scan } of blocks) {
    let from = 0;
    while (true) {
      const start = text.indexOf(open, from);
      if (start === -1) break;
      const tagEnd = text.indexOf(">", start);
      if (tagEnd === -1) break;
      const end = text.indexOf(close, tagEnd + 1);
      if (end === -1) break;
      const code = text.slice(tagEnd + 1, end);
      const offset = tagEnd + 1;
      for (const comment of scan(code)) {
        found.push({ start: offset + comment.start, end: offset + comment.end, kind: comment.kind });
      }
      from = end + close.length;
    }
  }
  found.sort((a, b) => a.start - b.start);
  return found;
}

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
  for (const dir of ["src", "functions", "scripts", "db", ".github", "tests", "e2e"]) {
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

function scannerFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".astro") return astroComments;
  if (ext === ".css") return cssComments;
  if (ext === ".sql") return sqlComments;
  if (HASH_EXTENSIONS.has(ext)) {
    return (text) => hashComments(text, { shebang: ext === ".sh" });
  }
  if (JS_EXTENSIONS.has(ext)) return jsComments;
  return null;
}

function stripComments(text, comments) {
  const lines = [];
  for (const comment of [...comments].sort((a, b) => b.start - a.start)) {
    const before = text.slice(text.lastIndexOf("\n", comment.start - 1) + 1, comment.start);
    const after = text.slice(comment.end, text.indexOf("\n", comment.end) === -1 ? text.length : text.indexOf("\n", comment.end));
    if (before.trim() === "" && after.trim() === "") {
      const lineStart = text.lastIndexOf("\n", comment.start - 1) + 1;
      const lineEnd = text.indexOf("\n", comment.end);
      lines.push({ start: lineStart, end: lineEnd === -1 ? text.length : lineEnd + 1, kind: comment.kind });
      continue;
    }
    lines.push({ start: comment.start, end: comment.end, kind: comment.kind });
  }
  let result = text;
  for (const { start, end, kind } of lines) {
    const replacement = kind === "block" ? " " : "";
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return result.replace(/[ \t]+$/gm, "");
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
