import assert from "node:assert/strict";
import test from "node:test";
import { VISITOR_COOKIE, handleLikes } from "../src/lib/likes/api.ts";

const SLUG = "tech/2026-11-04";

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare() {
      let values = [];
      const statement = {
        bind(...args) {
          values = args;
          return statement;
        },
        async all() {
          const [slug, visitor] = values;
          const hits = [...rows.values()].filter((row) => row.slug === slug);
          return {
            results: [
              { count: hits.length, mine: hits.filter((row) => row.visitor === visitor).length }
            ]
          };
        },
        async run() {
          const [slug, visitor, createdAt] = values;
          rows.set(`${slug}\u0000${visitor}`, { slug, visitor, createdAt });
          return {};
        }
      };
      return statement;
    }
  };
}

function read(slug = SLUG, cookie) {
  const headers = cookie ? { cookie } : {};
  return new Request(`https://slytxt.dev/api/likes?slug=${encodeURIComponent(slug)}`, { headers });
}

function write(slug = SLUG, options = {}) {
  const { cookie, origin = "https://slytxt.dev", host = "slytxt.dev", contentType = "application/json" } = options;
  const headers = { host, "content-type": contentType };
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  return new Request("https://slytxt.dev/api/likes", {
    method: "POST",
    headers,
    body: JSON.stringify({ slug })
  });
}

function visitorCookieOf(response) {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0];
}

test("likes: 初回の GET は 0 件で、cookie を配らない", async () => {
  const response = await handleLikes({ request: read(), env: { FEED: fakeDb() } });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { count: 0, liked: false });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("likes: POST で 1 件になり、visitor の cookie を配る", async () => {
  const db = fakeDb();
  const response = await handleLikes({ request: write(), env: { FEED: db } });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { count: 1, liked: true });
  const header = response.headers.get("set-cookie") ?? "";
  assert.ok(header.startsWith(`${VISITOR_COOKIE}=`));
  assert.match(header, /Path=\/api\/likes/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
});

test("likes: 同じ cookie からの 2 回目は増えず、cookie も配り直さない", async () => {
  const db = fakeDb();
  const first = await handleLikes({ request: write(), env: { FEED: db } });
  const cookie = visitorCookieOf(first);

  const second = await handleLikes({ request: write(SLUG, { cookie }), env: { FEED: db } });

  assert.deepEqual(await second.json(), { count: 1, liked: true });
  assert.equal(second.headers.get("set-cookie"), null);
});

test("likes: 別の visitor は別の 1 件として数える", async () => {
  const db = fakeDb();
  const first = await handleLikes({ request: write(), env: { FEED: db } });
  const cookie = visitorCookieOf(first);

  await handleLikes({
    request: write(SLUG, { cookie: `${VISITOR_COOKIE}=11111111-1111-4111-8111-111111111111` }),
    env: { FEED: db }
  });
  const response = await handleLikes({ request: read(SLUG, cookie), env: { FEED: db } });

  assert.deepEqual(await response.json(), { count: 2, liked: true });
});

test("likes: 押していない visitor には liked=false を返す", async () => {
  const db = fakeDb();
  await handleLikes({ request: write(), env: { FEED: db } });
  const response = await handleLikes({
    request: read(SLUG, `${VISITOR_COOKIE}=22222222-2222-4222-8222-222222222222`),
    env: { FEED: db }
  });

  assert.deepEqual(await response.json(), { count: 1, liked: false });
});

test("likes: 記事以外や壊れた slug は 400", async () => {
  const db = fakeDb();
  for (const slug of ["tech", "projects/e2e-project", "tech/../../etc", "tech/2026-11-04/extra"]) {
    const response = await handleLikes({ request: read(slug), env: { FEED: db } });
    assert.equal(response.status, 400, slug);
  }
});

test("likes: 別のサイトからの POST は 403", async () => {
  const response = await handleLikes({
    request: write(SLUG, { origin: "https://example.com" }),
    env: { FEED: fakeDb() }
  });

  assert.equal(response.status, 403);
});

test("likes: JSON 以外の POST は 415", async () => {
  const response = await handleLikes({
    request: write(SLUG, { contentType: "text/plain" }),
    env: { FEED: fakeDb() }
  });

  assert.equal(response.status, 415);
});

test("likes: D1 が無いときは 500、書き込みに失敗したら 503", async () => {
  const missing = await handleLikes({ request: read(), env: {} });
  assert.equal(missing.status, 500);

  const broken = {
    prepare() {
      throw new Error("no such table: article_likes");
    }
  };
  const failed = await handleLikes({ request: read(), env: { FEED: broken } });
  assert.equal(failed.status, 503);
});

test("likes: GET と POST 以外は 405", async () => {
  const response = await handleLikes({
    request: new Request("https://slytxt.dev/api/likes", { method: "DELETE" }),
    env: { FEED: fakeDb() }
  });

  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, POST");
});

test("likes: スキーム違いの Origin は 403、Host 欠落でも同一 Origin なら 200", async () => {
  const downgrade = await handleLikes({
    request: write(SLUG, { origin: "http://slytxt.dev" }),
    env: { FEED: fakeDb() }
  });
  assert.equal(downgrade.status, 403);

  const noHost = await handleLikes({
    request: new Request("https://slytxt.dev/api/likes", {
      method: "POST",
      headers: { origin: "https://slytxt.dev", "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ slug: SLUG })
    }),
    env: { FEED: fakeDb() }
  });
  assert.equal(noHost.status, 200);
});

test("likes: 偽装 Content-Type は 415、不正 JSON や配列は 400、過大ボディは 413、POST の D1 失敗は 503", async () => {
  const spoofed = await handleLikes({
    request: write(SLUG, { contentType: "text/plain; x=application/json" }),
    env: { FEED: fakeDb() }
  });
  assert.equal(spoofed.status, 415);

  for (const raw of ["null", "[]", "{bad"]) {
    const bad = await handleLikes({
      request: new Request("https://slytxt.dev/api/likes", {
        method: "POST",
        headers: { origin: "https://slytxt.dev", "content-type": "application/json" },
        body: raw
      }),
      env: { FEED: fakeDb() }
    });
    assert.equal(bad.status, 400, raw);
  }

  const huge = await handleLikes({
    request: new Request("https://slytxt.dev/api/likes", {
      method: "POST",
      headers: { origin: "https://slytxt.dev", "content-type": "application/json" },
      body: JSON.stringify({ slug: SLUG, pad: "x".repeat(2048) })
    }),
    env: { FEED: fakeDb() }
  });
  assert.equal(huge.status, 413);

  const broken = {
    prepare() {
      throw new Error("D1 unavailable");
    }
  };
  const failed = await handleLikes({ request: write(), env: { FEED: broken } });
  assert.equal(failed.status, 503);

  let chunksEmitted = 0;
  const stream = new ReadableStream({
    pull(controller) {
      chunksEmitted += 1;
      controller.enqueue(new Uint8Array(1024));
    }
  });
  const streamedHuge = await handleLikes({
    request: new Request("https://slytxt.dev/api/likes", {
      method: "POST",
      headers: { origin: "https://slytxt.dev", "content-type": "application/json" },
      body: stream,
      duplex: "half"
    }),
    env: { FEED: fakeDb() }
  });
  assert.equal(streamedHuge.status, 413);
  assert.ok(chunksEmitted <= 3, `chunksEmitted=${chunksEmitted}`);
});
