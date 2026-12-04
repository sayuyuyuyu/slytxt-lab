import type { LikeCount, LikeRow, LikesDatabase } from "./types.ts";

const COUNT_SQL = `SELECT COUNT(*) AS count,
  COALESCE(SUM(CASE WHEN visitor = ?2 THEN 1 ELSE 0 END), 0) AS mine
FROM article_likes
WHERE slug = ?1`;

const INSERT_SQL = `INSERT OR IGNORE INTO article_likes (slug, visitor, created_at)
VALUES (?1, ?2, ?3)`;

function toCount(value: unknown): number {
  const count = Number(value ?? 0);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

export async function readLikeCount(
  db: LikesDatabase,
  slug: string,
  visitor: string
): Promise<LikeCount> {
  const { results } = await db.prepare(COUNT_SQL).bind(slug, visitor).all<LikeRow>();
  const row = results?.[0];
  return { count: toCount(row?.count), liked: toCount(row?.mine) > 0 };
}

export async function addLike(
  db: LikesDatabase,
  slug: string,
  visitor: string,
  now: string
): Promise<LikeCount> {
  await db.prepare(INSERT_SQL).bind(slug, visitor, now).run();
  return readLikeCount(db, slug, visitor);
}
