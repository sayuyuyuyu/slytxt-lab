import { FEED_PAGE_SIZE } from "./types.ts";
import type { FeedDatabase, FeedImage, FeedLink, FeedPost, FeedRow } from "./types.ts";

const LIST_SQL = `SELECT id, body, created_at, images, link
FROM feed_posts
WHERE deleted_at IS NULL
  AND (?1 IS NULL OR created_at < ?1 OR (created_at = ?1 AND id < ?3))
ORDER BY created_at DESC, id DESC
LIMIT ?2`;

const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

const CURSOR_ID = /^[0-9A-Za-z][0-9A-Za-z_-]{0,63}$/;

const CURSOR_SEPARATOR = "~";

export type FeedCursor = { before: string | null; beforeId: string | null };

export function encodeFeedCursor(post: { createdAt: string; id: string }): string {
  return `${post.createdAt}${CURSOR_SEPARATOR}${post.id}`;
}

function normalizeCursorTime(raw: string): string | null {
  if (!CURSOR_TIME.test(raw)) return null;
  const normalized = raw.includes(".") ? raw : `${raw.slice(0, -1)}.000Z`;
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString() === normalized ? normalized : null;
}

export function decodeFeedCursor(raw: string | null): FeedCursor | null {
  if (raw === null) return { before: null, beforeId: null };
  const at = raw.lastIndexOf(CURSOR_SEPARATOR);
  if (at < 0) {
    const before = normalizeCursorTime(raw);
    return before ? { before, beforeId: null } : null;
  }
  const before = normalizeCursorTime(raw.slice(0, at));
  const beforeId = raw.slice(at + 1);
  if (!before || !CURSOR_ID.test(beforeId)) return null;
  return { before, beforeId };
}

function parseImages(raw: string): FeedImage[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.key === "string")
      .map((item) => ({
        key: item.key,
        alt: typeof item.alt === "string" ? item.alt : "",
        ...(Number.isFinite(item.width) ? { width: item.width } : {}),
        ...(Number.isFinite(item.height) ? { height: item.height } : {})
      }));
  } catch {
    return [];
  }
}

function parseLink(raw: string | null): FeedLink | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.url !== "string") return undefined;
    return {
      url: parsed.url,
      ...(typeof parsed.title === "string" ? { title: parsed.title } : {}),
      ...(typeof parsed.description === "string" ? { description: parsed.description } : {}),
      ...(typeof parsed.image === "string" ? { image: parsed.image } : {}),
      ...(typeof parsed.site === "string" ? { site: parsed.site } : {})
    };
  } catch {
    return undefined;
  }
}

export function rowToPost(row: FeedRow): FeedPost {
  const link = parseLink(row.link);
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    images: parseImages(row.images),
    ...(link ? { link } : {})
  };
}

export type ListOptions = {

  before?: string | null;

  beforeId?: string | null;
  limit?: number;
};

export async function listFeedPosts(
  db: FeedDatabase,
  { before = null, beforeId = null, limit }: ListOptions = {}
): Promise<FeedPost[]> {
  const size = limit ?? FEED_PAGE_SIZE;
  const { results } = await db
    .prepare(LIST_SQL)
    .bind(before, size + 1, beforeId)
    .all<FeedRow>();
  return (results ?? []).map(rowToPost);
}

export async function readFeedPage(
  db: FeedDatabase | undefined,
  options: ListOptions = {}
): Promise<{ posts: FeedPost[]; nextBefore: string | null }> {
  if (!db) return { posts: [], nextBefore: null };
  const rows = await listFeedPosts(db, options);
  const size = options.limit ?? FEED_PAGE_SIZE;
  const posts = rows.slice(0, size);

  const last = posts[posts.length - 1];
  const nextBefore = rows.length > size && last ? encodeFeedCursor(last) : null;
  return { posts, nextBefore };
}

export async function deleteFeedPost(db: FeedDatabase, id: string, at: string): Promise<boolean> {
  const result = (await db
    .prepare(
      `UPDATE feed_posts SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL`
    )
    .bind(id, at)
    .run()) as { meta?: { changes?: number } } | undefined;
  const changes = result?.meta?.changes;

  return changes === undefined ? true : changes > 0;
}

export async function createFeedPost(
  db: FeedDatabase,
  post: FeedPost
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO feed_posts (id, body, created_at, images, link)
VALUES (?1, ?2, ?3, ?4, ?5)`
    )
    .bind(
      post.id,
      post.body,
      post.createdAt,
      JSON.stringify(post.images),
      post.link ? JSON.stringify(post.link) : null
    )
    .run();
}
