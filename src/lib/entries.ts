import type { CollectionEntry } from "astro:content";

export type ArticleCollection = "tech" | "misc" | "comic" | "game" | "anime";
export type ArticleEntry =
  | CollectionEntry<"tech">
  | CollectionEntry<"misc">
  | CollectionEntry<"comic">
  | CollectionEntry<"game">
  | CollectionEntry<"anime">;
export type ProjectEntry = CollectionEntry<"projects">;
export type SiteEntry = ArticleEntry | ProjectEntry;

const ARTICLE_BASE: Record<ArticleCollection, string> = {
  tech: "articles/tech",
  misc: "articles/misc",
  comic: "articles/comic",
  game: "articles/game",
  anime: "articles/anime"
};

function articleDate(entry: ArticleEntry): Date {
  return entry.data.updated ?? entry.data.published;
}

function projectDate(entry: ProjectEntry): Date {
  return entry.data.updated ?? entry.data.started;
}

export function sortArticles<T extends ArticleEntry>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) => articleDate(b).getTime() - articleDate(a).getTime()
  );
}

export function sortProjects<T extends ProjectEntry>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) => projectDate(b).getTime() - projectDate(a).getTime()
  );
}

export function getEntryDate(entry: SiteEntry): Date {
  return entry.collection === "projects" ? projectDate(entry) : articleDate(entry);
}

export function sortEntries<T extends SiteEntry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    const diff = getEntryDate(b).getTime() - getEntryDate(a).getTime();
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

function isEmbedOnlyLine(line: string): boolean {
  const text = line.trim();
  if (/^https?:\/\/\S+$/.test(text)) return true;
  if (/^<https?:\/\/\S+>$/.test(text)) return true;
  const link = text.match(/^\[([^\]]+)\]\((\S+)\)$/);
  return link ? link[1] === link[2] : false;
}

export function getEntryPreview(entry: SiteEntry, maxLength = 90): string {
  const lines = (entry.body ?? "")
    .trim()
    .split("\n")
    .filter((line) => line.trim() && !isEmbedOnlyLine(line));
  const text = toPlainText(lines.slice(0, 3).join("\n"));
  const chars = Array.from(text);
  return chars.length > maxLength ? `${chars.slice(0, maxLength).join("")}…` : text;
}

export function getEntryDisplayTitle(entry: SiteEntry): string {
  const title = entry.data.title?.trim();
  if (title) return title;
  return getEntryPreview(entry) || "（無題）";
}

export function getEntryDescription(entry: SiteEntry): string | undefined {
  const displayTitle = getEntryDisplayTitle(entry);
  const explicit = entry.data.description;
  if (explicit && explicit !== displayTitle) return explicit;
  const preview = getEntryPreview(entry, 200);
  return preview && preview !== displayTitle ? preview : undefined;
}

export function getEntrySlug(entry: SiteEntry): string {
  return entry.id.replace(/(\.sample)?\.md$/, "");
}

export function getEntryPath(entry: SiteEntry): string {
  if (entry.collection === "projects") return `/projects/${getEntrySlug(entry)}/`;
  return `/${ARTICLE_BASE[entry.collection]}/${getEntrySlug(entry)}/`;
}

export function getAdjacentArticles<T extends ArticleEntry>(entries: T[], currentId: string) {
  const index = entries.findIndex((entry) => entry.id === currentId);

  return {
    previous: index > 0 ? entries[index - 1] : undefined,
    next: index >= 0 && index < entries.length - 1 ? entries[index + 1] : undefined
  };
}

export function toPlainText(source: string): string {
  return String(source ?? "")
    .split("\n")
    .filter((line) => !isEmbedOnlyLine(line))
    .join("\n")
    .replace(/```[\s\S]*?```/g, " ")
    // 生の HTML（<br /> など）は表示用の記号なので、文字列として残さない。
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[A-Za-z][^>\n]*>/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasXEmbed(body: string | undefined): boolean {
  if (!body) return false;
  const post = /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[A-Za-z0-9_]+\/status\/\d+/;
  return body.split("\n").some((line) => {
    const text = line.trim();
    const link = text.match(/^\[([^\]]+)\]\((\S+)\)$/);
    if (link) return link[1] === link[2] && post.test(link[2]);
    const autolink = text.match(/^<(\S+)>$/);
    if (autolink) return post.test(autolink[1]);
    return /^\S+$/.test(text) && post.test(text);
  });
}
