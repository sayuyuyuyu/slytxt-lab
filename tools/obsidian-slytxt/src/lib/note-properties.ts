import { deriveTitle, isEmbedOnlyLine } from "./frontmatter.ts";
import { deriveDescription, firstImageSource } from "./publish-plan.ts";
import { isPublishCategory, type PublishCategory } from "./slug.ts";

export type PropertyPatch = Record<string, string | string[]>;

export type NotePropertiesInput = {
  frontmatter: Record<string, unknown> | null | undefined;

  body: string;

  inlineTags?: string[];
  defaultCategory: PublishCategory;
};

export function normalizeTags(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value.map((item) => String(item))
    : typeof value === "string"
      ? value.split(/[,、]/)
      : [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of raw) {
    const tag = item.trim().replace(/^#/, "");
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags.slice(0, 10);
}

export function missingProperties({
  frontmatter,
  body,
  inlineTags = [],
  defaultCategory
}: NotePropertiesInput): PropertyPatch {
  const front = frontmatter ?? {};
  const text = String(body ?? "").trim();
  const hasPublishValue = ["title", "category", "description", "cover", "tags"].some(
    (key) => front[key] !== undefined && front[key] !== null && String(front[key]).trim() !== ""
  );
  if (!text && !hasPublishValue) return {};

  const patch: PropertyPatch = {};
  const rawCategory = String(front.category ?? "").trim();
  if (!isPublishCategory(rawCategory)) patch.category = defaultCategory;

  const lines = text.split("\n");
  const titleLineIndex = lines.findIndex((line) => {
    const trimmed = line.trim();
    return Boolean(trimmed) && !isEmbedOnlyLine(trimmed);
  });
  const titleLine = titleLineIndex >= 0 ? (lines[titleLineIndex] ?? "") : "";
  const headingText = titleLine.match(/^#{1,6}\s+(.+?)\s*$/)?.[1]?.trim() ?? "";
  const title = String(front.title ?? "").trim();
  const titleFromBody = headingText || deriveTitle("", text);
  const usesTitleLine = !title && titleFromBody !== "";
  if (usesTitleLine) patch.title = titleFromBody;

  if (!String(front.description ?? "").trim()) {
    const rest = lines.filter((line, index) => {
      if (usesTitleLine && index === titleLineIndex) return false;
      return !/^\s*(#[^\s#]+\s*)+$/.test(line);
    });
    patch.description = deriveDescription(rest.join("\n"));
  }

  const tags = normalizeTags(front.tags);
  if (tags.length === 0) {
    const derived = normalizeTags(inlineTags);
    if (derived.length > 0) patch.tags = derived;
  }

  if (!String(front.cover ?? "").trim()) {
    const image = text.match(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/)?.[1] ?? "";
    if (/^https?:\/\//.test(image)) patch.cover = image;
  }

  return patch;
}

export type CoverMode = "auto" | "none" | "set";

export type PanelValues = {
  title: string;
  description: string;
  category: PublishCategory;
  tags: string[];

  cover: string;
  coverMode: CoverMode;
};

export function panelValues(input: NotePropertiesInput): PanelValues {
  const front = input.frontmatter ?? {};
  const missing = missingProperties(input);
  const text = (value: unknown, fallback: string | undefined) => {
    const given = String(value ?? "").trim();
    return given || (fallback ?? "");
  };

  const rawCategory = String(front.category ?? "").trim();
  const cover = String(front.cover ?? "").trim();
  return {
    title: text(front.title, missing.title as string | undefined),
    description: text(front.description, missing.description as string | undefined),
    category: isPublishCategory(rawCategory)
      ? rawCategory
      : ((missing.category as PublishCategory | undefined) ?? input.defaultCategory),
    tags: normalizeTags(front.tags).length > 0 ? normalizeTags(front.tags) : normalizeTags(missing.tags),
    cover,
    coverMode: cover ? "set" : firstImageSource(input.body) ? "auto" : "none"
  };
}
