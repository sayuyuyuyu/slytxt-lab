import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";


export const TYPE_SCALE_PX = [14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 45];

const TOKEN_PX = {
  xs: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 28,
  "4xl": 32,
  "5xl": 36
};


export function fontSizePx(value) {
  const text = value.trim();
  const clamp = text.match(/^clamp\((.+)\)$/);
  if (clamp) return fontSizePx(clamp[1].split(",")[0].trim());
  const token = text.match(/^var\(--text-([a-z0-9]+)\)$/);
  if (token) return TOKEN_PX[token[1]] ?? null;
  const rem = text.match(/^([\d.]+)rem$/);
  if (rem) return Number(rem[1]) * 16;
  const px = text.match(/^([\d.]+)px$/);
  if (px) return Number(px[1]);

  return null;
}

export function isEmFontSize(value) {
  const text = value.trim();
  return text.endsWith("em") && !text.endsWith("rem");
}

function declarations(body) {
  return new Map(
    [...body.matchAll(/([-\w]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}

function matchingBrace(text, open) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "'") inSingle = false;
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
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}

function preludeStart(text, open) {
  let start = open - 1;
  while (start >= 0 && /\s/.test(text[start])) start--;
  const previousClose = text.lastIndexOf("}", start);
  return previousClose === -1 ? 0 : previousClose + 1;
}

function parseRulesIn(text) {
  const rules = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open === -1) break;
    const close = matchingBrace(text, open);
    const prelude = text
      .slice(preludeStart(text, open), open)
      .split(";")
      .pop()
      .trim();
    const body = text.slice(open + 1, close);
    if (prelude.startsWith("@media") || prelude.startsWith("@supports") || prelude.startsWith("@layer")) {
      rules.push(...parseRulesIn(body));
    } else if (prelude && !prelude.startsWith("@")) {
      rules.push({ selector: prelude, declarations: declarations(body) });
    }
    i = close + 1;
  }
  return rules;
}

export function parseCssRules(cssText) {
  return parseRulesIn(cssText);
}

function parentSelector(selector) {
  const text = selector.trim();
  let depth = 0;
  let lastSpace = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === " " && depth === 0) lastSpace = i;
  }
  return lastSpace < 0 ? "" : text.slice(0, lastSpace).trim();
}

function ancestorPx(parent, pxBySelector) {
  const parts = parent.split(" ").filter(Boolean);
  for (let i = parts.length; i >= 1; i--) {
    const candidate = parts.slice(0, i).join(" ");
    if (pxBySelector.has(candidate)) return pxBySelector.get(candidate);
  }
  return null;
}

export function emFontSizePx(value, selector, pxBySelector, rootPx) {
  const match = value.trim().match(/^([\d.]+)em$/);
  if (!match) return null;
  const parent = parentSelector(selector);
  const parentPx = ancestorPx(parent, pxBySelector) ?? rootPx;
  return Number(match[1]) * parentPx;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function blockVars(block) {
  return new Map(
    [...block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}


export function resolveColor(value, vars) {
  const text = String(value ?? "").trim();
  if (HEX.test(text)) return text.toLowerCase();
  const varMatch = text.match(/^var\(--([\w-]+)\)$/);
  if (varMatch) return resolveColor(vars.get(varMatch[1]), vars);
  const mixMatch = text.match(/^color-mix\(in srgb,\s*(.+?)\s+(\d+)%,\s*(.+)\)$/);
  if (mixMatch) {
    const first = resolveColor(mixMatch[1], vars).slice(1);
    const second = resolveColor(mixMatch[3], vars).slice(1);
    const ratio = Number(mixMatch[2]) / 100;
    const channels = [0, 2, 4].map((i) => {
      const a = Number.parseInt(first.slice(i, i + 2), 16);
      const b = Number.parseInt(second.slice(i, i + 2), 16);
      return Math.round(a * ratio + b * (1 - ratio))
        .toString(16)
        .padStart(2, "0");
    });
    return `#${channels.join("")}`;
  }
  throw new Error(`解けない色: ${text}`);
}

function luminance(hex) {
  const channel = (offset) => {
    const value = Number.parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}


export function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}


export async function themeColors(cssText) {


  const blocks = [...cssText.matchAll(/^:root(\.light)?\s*\{([^}]*)\}/gm)];
  assert.equal(blocks.length, 3, "global.css の :root ブロックが3つではない");
  const palette = blockVars(blocks[0][2]);
  const rolesOf = (index) => {
    const vars = new Map([...palette, ...blockVars(blocks[index][2])]);
    return {
      bg: resolveColor(vars.get("bg"), vars),
      text: resolveColor(vars.get("text"), vars),
      muted: resolveColor(vars.get("text-muted"), vars),
      accent: resolveColor(vars.get("accent"), vars),
      state: {
        red: resolveColor(vars.get("accent-red"), vars),
        warn: resolveColor(vars.get("accent-warn"), vars)
      }
    };
  };
  return { dark: rolesOf(1), light: rolesOf(2) };
}

export async function readGlobalCss() {
  return readFile(new URL("../../src/styles/global.css", import.meta.url), "utf8");
}
