import path from "node:path";
import ts from "typescript";

const JS_EXTENSIONS = new Set([".ts", ".mjs", ".js"]);
const HASH_EXTENSIONS = new Set([".yml", ".yaml", ".toml", ".sh"]);

export function lineIndex(text, pos) {
  let count = 0;
  for (let i = 0; i < pos && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

export function jsComments(text) {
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

  const overlaps = (start, end) =>
    found.some((item) => start < item.end && end > item.start);

  for (const match of text.matchAll(/\/\*[\s\S]*?\*\//g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (insideLiteral(start) || overlaps(start, end)) continue;
    add(start, end, "block");
  }
  for (const match of text.matchAll(/\/\/[^\n]*/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (insideLiteral(start) || overlaps(start, end)) continue;
    add(start, end, "line");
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
      const bodyStart = lines.slice(0, i + 1).join("\n").length + 1;
      return { code, offset, bodyStart };
    }
  }
  return null;
}

export function cssComments(text) {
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

export function hashComments(text, { shebang = false } = {}) {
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

export function sqlComments(text) {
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

export function astroComments(text) {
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
  const bodyStart = fm ? Math.min(fm.bodyStart, text.length) : 0;
  for (const { open, close, scan } of blocks) {
    let from = bodyStart;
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

export function scannerFor(file) {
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

export function stripComments(text, comments) {
  const lines = [];
  for (const comment of [...comments].sort((a, b) => b.start - a.start)) {
    const before = text.slice(text.lastIndexOf("\n", comment.start - 1) + 1, comment.start);
    const after = text.slice(comment.end, text.indexOf("\n", comment.end) === -1 ? text.length : text.indexOf("\n", comment.end));
    if (before.trim() === "" && after.trim() === "") {
      const lineStart = text.lastIndexOf("\n", comment.start - 1) + 1;
      const lineEnd = text.indexOf("\n", comment.end);
      lines.push({
        start: lineStart,
        end: lineEnd === -1 ? text.length : lineEnd + 1,
        kind: comment.kind,
        wholeLine: true,
      });
      continue;
    }
    lines.push({ start: comment.start, end: comment.end, kind: comment.kind, wholeLine: false });
  }
  let result = text;
  for (const { start, end, kind, wholeLine } of lines) {
    const replacement = wholeLine ? "" : kind === "block" ? " " : "";
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return result.replace(/[ \t]+$/gm, "");
}
