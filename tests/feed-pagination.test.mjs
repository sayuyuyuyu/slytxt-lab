import assert from "node:assert/strict";
import test from "node:test";
import { decodeFeedCursor, encodeFeedCursor, readFeedPage } from "../src/lib/feed/store.ts";

function byNewestFirst(a, b) {
  if (a.created_at !== b.created_at) return a.created_at > b.created_at ? -1 : 1;
  if (a.id !== b.id) return a.id > b.id ? -1 : 1;
  return 0;
}

function filterRows(rows, before, beforeId) {
  if (before === null) return rows;
  return rows.filter(
    (row) =>
      row.created_at < before ||
      (beforeId !== null && row.created_at === before && row.id < beforeId),
  );
}

function filteringDb(rows) {
  const sorted = [...rows].sort(byNewestFirst);
  return {
    prepare() {
      const call = { params: [] };
      const statement = {
        bind(...params) {
          call.params = params;
          return statement;
        },
        async all() {
          const [before, , beforeId] = call.params;
          return { results: filterRows(sorted, before, beforeId) };
        },
      };
      return statement;
    },
  };
}

async function collectFrom(rows, cursor, limit) {
  const db = filteringDb(rows);
  const posts = [];
  let current = cursor;
  while (true) {
    const page = await readFeedPage(db, {
      before: current?.before ?? null,
      beforeId: current?.beforeId ?? null,
      limit,
    });
    posts.push(...page.posts);
    if (page.nextBefore === null) break;
    const next = decodeFeedCursor(page.nextBefore);
    assert.ok(next, page.nextBefore);
    current = next;
  }
  return posts;
}

test("short feed pages have no duplicates or gaps from every cursor", async () => {
  const sets = [
    [
      { id: "a", body: "a", created_at: "2026-11-16T10:00:00.000Z", images: [] },
      { id: "b", body: "b", created_at: "2026-11-16T10:00:00.000Z", images: [] },
      { id: "c", body: "c", created_at: "2026-11-16T10:00:00.000Z", images: [] },
    ],
    [
      { id: "a", body: "a", created_at: "2026-11-16T10:00:00.000Z", images: [] },
      { id: "b", body: "b", created_at: "2026-11-16T10:00:00.000Z", images: [] },
      { id: "c", body: "c", created_at: "2026-11-15T10:00:00.000Z", images: [] },
      { id: "d", body: "d", created_at: "2026-11-15T10:00:00.000Z", images: [] },
    ],
  ];
  for (const rows of sets) {
    const sorted = [...rows].sort(byNewestFirst);
    const cursors = [null, ...sorted.map((post) => decodeFeedCursor(encodeFeedCursor(post)))];
    for (const limit of [1, 2, 3]) {
      for (const cursor of cursors) {
        const expected = cursor ? filterRows(sorted, cursor.before, cursor.beforeId) : sorted;
        const collected = await collectFrom(rows, cursor, limit);
        assert.deepEqual(
          collected.map((post) => post.id),
          expected.map((post) => post.id),
        );
        assert.equal(new Set(collected.map((post) => post.id)).size, collected.length);
      }
    }
  }
});
