import type {
  BookmarkAuthor,
  BookmarkErrorKind,
  BookmarkItem,
  BookmarkSnapshot,
  KeyValueStore
} from "./types.ts";
import { XApiError, type XClient } from "./x.ts";

export function classifyError(error: unknown): BookmarkErrorKind {
  const message = error instanceof Error ? error.message : "";
  const body = error instanceof XApiError ? error.body : "";
  if (
    (error instanceof XApiError && error.status === 401) ||
    body.includes("invalid_grant") ||
    message.includes("再認可") ||
    message.includes("接続していません")
  ) {
    return "auth";
  }
  return "temporary";
}

export const SNAPSHOT_KEY = "snapshot:v3";
export const AUTHORS_KEY = "authors:v2";
export const LOCK_KEY = "refresh-lock";

const AUTHOR_CACHE_LIMIT = 1000;

type CachedAuthor = BookmarkAuthor & { seenAt: string };

export type RefreshPolicy = {

  retryMinutes: number;
};

export function shouldRefresh(
  snapshot: BookmarkSnapshot | null,
  now: Date,
  boundary: Date,
  policy: RefreshPolicy
): boolean {
  if (!snapshot) return true;
  const attempted = new Date(snapshot.attemptedAt).getTime();
  if (Number.isNaN(attempted)) return true;
  if (now.getTime() - attempted < policy.retryMinutes * 60_000) return false;

  if (snapshot.error) return true;
  return attempted < boundary.getTime();
}

export function postUrl(author: BookmarkAuthor, id: string): string {
  return author.username
    ? `https://x.com/${author.username}/status/${id}`
    : `https://x.com/i/status/${id}`;
}

async function readJson<T>(store: KeyValueStore, key: string): Promise<T | null> {
  const raw = await store.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readAuthorCache(store: KeyValueStore): Promise<Record<string, CachedAuthor>> {
  return (await readJson<Record<string, CachedAuthor>>(store, AUTHORS_KEY)) ?? {};
}

function pruneAuthors(authors: Record<string, CachedAuthor>): Record<string, CachedAuthor> {
  const entries = Object.entries(authors);
  if (entries.length <= AUTHOR_CACHE_LIMIT) return authors;

  entries.sort((a, b) => b[1].seenAt.localeCompare(a[1].seenAt));
  return Object.fromEntries(entries.slice(0, AUTHOR_CACHE_LIMIT));
}

export type FeedDeps = {
  store: KeyValueStore;
  x: XClient;
  now: Date;
  boundary: Date;
  count: number;
  policy: RefreshPolicy;
};

export async function readSnapshot(store: KeyValueStore): Promise<BookmarkSnapshot | null> {
  return readJson<BookmarkSnapshot>(store, SNAPSHOT_KEY);
}

async function buildItems(deps: FeedDeps, posts: Awaited<ReturnType<XClient["bookmarks"]>>) {
  const store = deps.store;
  const authors = await readAuthorCache(store);
  const nowIso = deps.now.toISOString();
  const missing = [...new Set(posts.map((post) => post.authorId))].filter((id) => !Object.hasOwn(authors, id));

  if (missing.length > 0) {
    const fetched = await deps.x.authors(missing).catch(() => [] as BookmarkAuthor[]);
    if (fetched.length > 0) {
      for (const post of posts) {
        if (Object.hasOwn(authors, post.authorId)) {
          authors[post.authorId] = { ...authors[post.authorId], seenAt: nowIso };
        }
      }
      for (const author of fetched) {
        authors[author.id] = { ...author, seenAt: nowIso };
      }
      await store.put(AUTHORS_KEY, JSON.stringify(pruneAuthors(authors)));
    }
  }

  const items: BookmarkItem[] = [];
  for (const post of posts) {
    const author = authors[post.authorId] ?? {
      id: post.authorId,
      username: "",
      name: "不明なアカウント"
    };
    items.push({
      id: post.id,
      text: post.text,
      createdAt: post.createdAt,
      url: postUrl(author, post.id),
      author,
      ...(post.media && post.media.length > 0 ? { media: post.media } : {})
    });
  }
  return items;
}

export async function refreshSnapshot(deps: FeedDeps): Promise<BookmarkSnapshot> {
  const previous = await readSnapshot(deps.store);
  const attemptedAt = deps.now.toISOString();

  try {
    const posts = await deps.x.bookmarks(deps.count);
    const snapshot: BookmarkSnapshot = {
      updatedAt: attemptedAt,
      attemptedAt,
      items: await buildItems(deps, posts)
    };
    await deps.store.put(SNAPSHOT_KEY, JSON.stringify(snapshot));
    return snapshot;
  } catch (error) {
    const snapshot: BookmarkSnapshot = {
      updatedAt: previous?.updatedAt ?? attemptedAt,
      attemptedAt,
      items: previous?.items ?? [],
      error: error instanceof Error ? error.message : "取得に失敗しました。",
      errorKind: classifyError(error)
    };
    await deps.store.put(SNAPSHOT_KEY, JSON.stringify(snapshot));
    return snapshot;
  }
}

async function withLock<T>(store: KeyValueStore, run: () => Promise<T>): Promise<T | null> {
  if ((await store.get(LOCK_KEY)) !== null) return null;
  await store.put(LOCK_KEY, "1", { expirationTtl: 60 });
  try {
    return await run();
  } finally {
    await store.delete(LOCK_KEY);
  }
}

export async function readFeed(
  deps: FeedDeps
): Promise<{ snapshot: BookmarkSnapshot | null; refreshed: boolean }> {
  const current = await readSnapshot(deps.store);
  if (!shouldRefresh(current, deps.now, deps.boundary, deps.policy)) {
    return { snapshot: current, refreshed: false };
  }

  const refreshed = await withLock(deps.store, () => refreshSnapshot(deps));
  if (refreshed) return { snapshot: refreshed, refreshed: true };

  return { snapshot: await readSnapshot(deps.store), refreshed: false };
}
