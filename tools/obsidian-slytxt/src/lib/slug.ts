export type PublishCategory = "tech" | "misc" | "comic" | "game" | "anime";

export const PUBLISH_CATEGORIES: PublishCategory[] = ["tech", "misc", "comic", "game", "anime"];

export function isPublishCategory(value: string): value is PublishCategory {
  return (PUBLISH_CATEGORIES as string[]).includes(value);
}

export function normalizeSlug(raw: string, fallbackDate: string): string {
  const cleaned = String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  if (cleaned) return cleaned;
  const datePart = String(fallbackDate ?? "")
    .trim()
    .match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (datePart && datePart[1] && datePart[2] && datePart[3]) {
    const suffix = `${datePart[1]}${datePart[2].padStart(2, "0")}${datePart[3].padStart(2, "0")}`;
    return `post-${suffix}`;
  }
  const safeFallback = String(fallbackDate ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
  return safeFallback ? `post-${safeFallback}` : "post";
}

export function contentPath(category: PublishCategory, slug: string): string {
  return `src/content/${category}/${slug}.md`;
}

export function branchName(_category: PublishCategory, slug: string): string {
  return `write/${slug}`;
}

export function publicUrl(category: PublishCategory, slug: string): string {
  return `https://slytxt.dev/articles/${category}/${slug}/`;
}

export function todayInTokyo(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  return parts;
}
