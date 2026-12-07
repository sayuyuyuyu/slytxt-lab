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
  return [...entries].sort((a, b) => {
    const diff = articleDate(b).getTime() - articleDate(a).getTime();
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

export function sortProjects<T extends ProjectEntry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    const diff = projectDate(b).getTime() - projectDate(a).getTime();
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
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
  const post = /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[A-Za-z0-9_]+\/status\/\d+/i;
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let fence = "";
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (fenceMatch[1][0] === fence) fence = "";
      continue;
    }
    if (fence || !trimmed) continue;
    const prevBlank = index === 0 || lines[index - 1].trim() === "";
    const nextBlank = index === lines.length - 1 || lines[index + 1].trim() === "";
    if (!prevBlank || !nextBlank) continue;
    const link = trimmed.match(/^\[([^\]]+)\]\((\S+)\)$/);
    if (link) {
      if (link[1] === link[2] && post.test(link[2])) return true;
      continue;
    }
    const autolink = trimmed.match(/^<(\S+)>$/);
    if (autolink) {
      if (post.test(autolink[1])) return true;
      continue;
    }
    if (/^\S+$/.test(trimmed) && post.test(trimmed)) return true;
  }
  return false;
}
