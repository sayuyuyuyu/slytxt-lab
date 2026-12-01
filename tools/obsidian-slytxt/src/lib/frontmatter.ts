import type { PublishCategory } from "./slug";
export type FrontmatterInput = {
  title: string;
  description: string;
  published: string;
  updated?: string;
  tags: string[];
  cover?: string;

  extras?: string[];
};

const MANAGED_KEYS = new Set([
  "title",
  "description",
  "published",
  "updated",
  "tags",
  "cover",
  "category"
]);

export function extractExtras(rawFrontmatter: string): string[] {
  const extras: string[] = [];
  let keeping = false;
  for (const line of String(rawFrontmatter ?? "").split("\n")) {
    if (line.trim() === "") continue;
    const key = line.match(/^([A-Za-z0-9_-]+)\s*:/)?.[1];
    if (key !== undefined) {
      keeping = !MANAGED_KEYS.has(key);
      if (keeping) extras.push(line.replace(/\s+$/, ""));
      continue;
    }

    if (keeping && /^\s/.test(line)) extras.push(line.replace(/\s+$/, ""));
  }
  return extras;
}

function quote(value: string): string {
  if (value === "") return '""';
  const needsQuote =
    /^[\s]|[\s]$/.test(value) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
    /: | #|[\n"\\]/.test(value) ||
    /^(true|false|yes|no|null|~|-?\d+(\.\d+)?)$/i.test(value);
  return needsQuote ? `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"` : value;
}

function tagList(tags: string[]): string {
  const unique = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 10);
  return `[${unique.map(quote).join(", ")}]`;
}

export function serializeFrontmatter(input: FrontmatterInput): string {
  const lines = ["---"];

  lines.push(`title: ${quote(input.title)}`);
  lines.push(`description: ${quote(input.description)}`);
  lines.push(`published: ${input.published}`);
  if (input.updated) lines.push(`updated: ${input.updated}`);
  lines.push(`tags: ${tagList(input.tags)}`);
  if (input.cover) lines.push(`cover: ${quote(input.cover)}`);
  for (const line of input.extras ?? []) {
    if (line.trim()) lines.push(line);
  }
  lines.push("---");
  return lines.join("\n");
}

export function documentBody(frontmatter: FrontmatterInput, body: string): string {
  return `${serializeFrontmatter(frontmatter)}\n\n${body.trim()}\n`;
}

export function isEmbedOnlyLine(line: string): boolean {
  const text = line.trim();
  if (/^https?:\/\/\S+$/.test(text)) return true;
  if (/^<https?:\/\/\S+>$/.test(text)) return true;
  if (/^!\[[^\]]*\]\(\S*\)$/.test(text)) return true;
  if (/^!\[\[[^\]]+\]\]$/.test(text)) return true;
  const link = text.match(/^\[([^\]]+)\]\((\S+)\)$/);
  return link ? link[1] === link[2] : false;
}

export function deriveTitle(title: string | undefined, body: string): string {
  const given = (title ?? "").trim();
  if (given && given !== "無題") return given;
  const firstLine =
    body
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !isEmbedOnlyLine(line)) ?? "";
  const text = (firstLine.match(/^#{1,6}\s+(.+?)\s*$/)?.[1] ?? firstLine).trim();
  const chars = [...(text || "無題")];
  return chars.length > 40 ? `${chars.slice(0, 39).join("")}…` : chars.join("");
}
