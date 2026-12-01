import type { CollectionEntry } from "astro:content";

export type TaggedEntry =
  | CollectionEntry<"tech">
  | CollectionEntry<"misc">
  | CollectionEntry<"comic">
  | CollectionEntry<"game">
  | CollectionEntry<"anime">
  | CollectionEntry<"projects">;

const symbolNames = new Map([
  ["+", "plus"],
  ["#", "sharp"],
]);

export function slugifyTag(tag: string): string {
  const normalized = tag
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "-");
  let slug = "";
  for (const char of normalized) {
    if (/[\p{Letter}\p{Number}_-]/u.test(char)) {
      slug += char;
    } else if (symbolNames.has(char)) {
      slug += symbolNames.get(char);
    } else if (char === ".") {

      if (slug === "") slug += "dot";
    } else {
      slug += `~${char.codePointAt(0)?.toString(16)}~`;
    }
  }
  return slug;
}

export function tagFilterPath(basePath: string, tag: string): string {
  const base = basePath.endsWith("/") ? basePath : `${basePath}/`;
  return `${base}?tag=${encodeURIComponent(slugifyTag(tag))}`;
}

export function tagCounts(entries: TaggedEntry[]): { slug: string; label: string; count: number }[] {
  const counts = new Map<string, { slug: string; label: string; count: number }>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const tag of entry.data.tags) {
      const slug = slugifyTag(tag);
      if (slug === "" || seen.has(slug)) continue;
      seen.add(slug);
      const current = counts.get(slug);
      if (current) current.count += 1;
      else counts.set(slug, { slug, label: tag, count: 1 });
    }
  }
  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label, "ja"),
  );
}
