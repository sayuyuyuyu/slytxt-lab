import { deriveTitle, documentBody, isEmbedOnlyLine, type FrontmatterInput } from "./frontmatter.ts";
import {
  branchName,
  contentPath,
  normalizeSlug,
  publicUrl,
  type PublishCategory
} from "./slug.ts";

export type NoteMeta = {

  name: string;
  category: PublishCategory;
  title?: string;
  description?: string;
  tags?: string[];
  cover?: string;

  published?: string;

  updated?: string;

  extras?: string[];
  body: string;
};

export type PublishPayload = {
  category: PublishCategory;
  title: string;
  slug: string;
  frontmatter: FrontmatterInput;
  content: string;
  path: string;
  branch: string;
  url: string;
};

export function deriveDescription(body: string, limit = 90): string {
  const text = body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !isEmbedOnlyLine(line))
    .join(" ")
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/[#>*_`~\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  if (chars.length <= limit) return text;
  const head = chars.slice(0, limit);
  const sentenceEnd = Math.max(
    head.lastIndexOf("。"),
    head.lastIndexOf("！"),
    head.lastIndexOf("？")
  );
  if (sentenceEnd >= limit * 0.4) return chars.slice(0, sentenceEnd + 1).join("");
  return `${chars.slice(0, limit - 1).join("").trimEnd()}…`;
}

export function resolveUpdated(
  meta: NoteMeta,
  published: string,
  today: string
): string | undefined {
  const given = String(meta.updated ?? "").trim();
  const hasPublished = Boolean(String(meta.published ?? "").trim());
  const republished = hasPublished && today > published;
  const values = [given, republished ? today : ""].filter(Boolean).sort();
  return values.length ? values[values.length - 1] : undefined;
}

export function splitHeadingTitle(body: string): { heading: string; body: string } | null {
  const lines = body.split("\n");
  const index = lines.findIndex((line) => line.trim() !== "");
  if (index === -1) return null;
  const first = lines[index];
  if (first === undefined) return null;
  const heading = first.match(/^#\s+(.+?)\s*$/)?.[1]?.trim();
  if (!heading) return null;
  const rest = lines
    .slice(index + 1)
    .join("\n")
    .replace(/^\n+/, "");
  return { heading, body: rest };
}

export function bodyImageSources(body: string): string[] {
  const pattern = /!\[[^\]]*\]\(\s*([^\s)]+)(?:\s+[^)]*)?\s*\)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
  const sources: string[] = [];
  for (const match of body.matchAll(pattern)) {
    const source = (match[1] ?? match[2] ?? "").trim();
    if (!source || sources.includes(source)) continue;
    sources.push(source);
  }
  return sources;
}

export function firstImageSource(body: string): string | null {
  return bodyImageSources(body)[0] ?? null;
}

export function preparePublish(meta: NoteMeta, today: string): PublishPayload {
  let body = meta.body;
  let givenTitle = (meta.title ?? "").trim();

  const heading = splitHeadingTitle(body);
  if (heading) {
    if (!givenTitle || givenTitle === "無題") {
      givenTitle = heading.heading;
      body = heading.body;
    } else if (givenTitle === heading.heading) {
      body = heading.body;
    }
  }
  const title = deriveTitle(givenTitle, body);
  const published = String(meta.published ?? "").trim() || today;
  const slug = normalizeSlug(meta.name, published);
  const description = (meta.description ?? "").trim() || deriveDescription(body);
  const updated = resolveUpdated(meta, published, today);
  const frontmatter: FrontmatterInput = {
    title,
    description,
    published,
    ...(updated ? { updated } : {}),
    tags: meta.tags ?? [],
    ...(meta.cover ? { cover: meta.cover } : {}),
    ...(meta.extras && meta.extras.length ? { extras: meta.extras } : {})
  };
  return {
    category: meta.category,
    title,
    slug,
    frontmatter,
    content: documentBody(frontmatter, body),
    path: contentPath(meta.category, slug),
    branch: branchName(meta.category, slug),
    url: publicUrl(meta.category, slug)
  };
}
