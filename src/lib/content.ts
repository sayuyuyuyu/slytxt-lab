import { getCollection } from "astro:content";
import { sortArticles, sortEntries, sortProjects } from "./entries";
import type { ArticleCollection, ArticleEntry, ProjectEntry, SiteEntry } from "./entries";

export type { ArticleCollection, ArticleEntry, ProjectEntry, SiteEntry } from "./entries";
export {
  getAdjacentArticles,
  getEntryDate,
  getEntryDescription,
  getEntryDisplayTitle,
  getEntryPath,
  getEntryPreview,
  getEntrySlug,
  hasXEmbed,
  sortArticles,
  sortEntries,
  sortProjects,
  toPlainText
} from "./entries";

function isPublished<T extends SiteEntry>(entry: T): boolean {
  return !entry.data.draft;
}

export const ARTICLE_COLLECTIONS: ArticleCollection[] = [
  "tech",
  "misc",
  "comic",
  "game",
  "anime"
];

const articleCache = new Map<ArticleCollection, Promise<ArticleEntry[]>>();
let projectsCache: Promise<ProjectEntry[]> | null = null;

function shouldCache(): boolean {
  return Boolean(import.meta.env?.PROD);
}

export async function getArticles(
  collection: ArticleCollection
): Promise<ArticleEntry[]> {
  if (shouldCache()) {
    const cached = articleCache.get(collection);
    if (cached) return cached;
  }
  const promise = getCollection(collection, isPublished).then((entries) =>
    sortArticles(entries as ArticleEntry[])
  );
  if (shouldCache()) articleCache.set(collection, promise);
  return promise;
}

export async function getAllArticles(): Promise<ArticleEntry[]> {
  const perCategory = await Promise.all(
    ARTICLE_COLLECTIONS.map((collection) => getArticles(collection))
  );
  return sortArticles(perCategory.flat());
}

export async function getProjects(): Promise<ProjectEntry[]> {
  if (shouldCache() && projectsCache) return projectsCache;
  const promise = getCollection("projects", isPublished).then((entries) =>
    sortProjects(entries)
  );
  if (shouldCache()) projectsCache = promise;
  return promise;
}

export async function getAllEntries(): Promise<SiteEntry[]> {
  const [articles, projects] = await Promise.all([getAllArticles(), getProjects()]);
  return sortEntries([...articles, ...projects]);
}
