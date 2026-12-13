import assert from "node:assert/strict";
import test from "node:test";
import {
  IMAGE_TYPES,
  MAX_IMAGES,
  feedMediaKey,
  feedPostId,
  firstUrl,
  isPublicHttpUrl,
  normalizeCompose,
  parseOgp
} from "../src/lib/feed/compose.ts";
import { handleFeedApi, writeAllowed } from "../src/lib/feed/api.ts";



test("compose: ID は時刻順に並ぶ26文字", () => {
  const early = feedPostId(Date.parse("2026-11-16T09:00:00.000Z"), () => 0);
  const late = feedPostId(Date.parse("2026-11-16T10:00:00.000Z"), () => 0);
  assert.equal(early.length, 26);
  assert.match(early, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.ok(early < late, "遅い時刻の ID が後に並ぶ");
});

test("compose: 画像キーは media Worker が配信できる形になる", () => {
  const key = feedMediaKey("image/jpeg", () => 0.5);
  assert.match(key, /^[0-9a-f]{32}\.jpg$/);
  assert.equal(feedMediaKey("image/webp", () => 0), `${"0".repeat(32)}.webp`);
  assert.equal(feedMediaKey("image/svg+xml"), null);
  assert.equal(feedMediaKey("text/plain"), null);
  assert.equal(feedMediaKey("constructor"), null);
  assert.equal(feedMediaKey("__proto__"), null);
  assert.equal(feedMediaKey("toString"), null);
  assert.deepEqual(Object.keys(IMAGE_TYPES), ["image/jpeg", "image/png", "image/gif", "image/webp"]);
});

test("compose: 本文から最初の URL を取る", () => {
  assert.equal(firstUrl("見てこれ https://example.com/a あとで"), "https://example.com/a");
  assert.equal(firstUrl("URL なし"), null);
  assert.equal(firstUrl("https://example.com/a）"), "https://example.com/a");
  assert.equal(firstUrl("詳しくは「https://example.com/article」を見てね"), "https://example.com/article");
  assert.equal(firstUrl("https://example.com/a。次の文"), "https://example.com/a");
});

test("compose: ローカルや私有アドレスは取りに行かない", () => {
  for (const bad of [
    "http://localhost:8787/",
    "http://localhost./",
    "http://sub.localhost./",
    "http://metadata.google.internal./",
    "http://printer.local./",
    "http://127.0.0.1/",
    "http://127.0.0.2/",
    "http://0.0.0.1/",
    "http://10.0.0.5/",
    "http://100.64.0.1/",
    "http://192.0.0.1/",
    "http://192.168.1.10/",
    "http://198.18.0.1/",
    "http://172.20.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[::]/",
    "http://[::0.0.0.2]/",
    "http://[fe80::1]/",
    "http://[fec0::1]/",
    "http://[fc00::1]/",
    "http://[100::1]/",
    "http://[2002:7f00:0001::]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:0:0:127.0.0.1]/",
    "http://[::127.0.0.1]/",
    "http://[::ffff:0:127.0.0.1]/",
    "http://[64:ff9b::127.0.0.1]/",
    "http://printer.local/",
    "ftp://example.com/"
  ]) {
    assert.equal(isPublicHttpUrl(bad), false, bad);
  }
  assert.equal(isPublicHttpUrl("https://example.com/"), true);
  assert.equal(isPublicHttpUrl("https://[2606:4700:4700::1111]/"), true);
});

test("compose: OGP を読み、相対 URL を解決し、実体参照を戻す", () => {
  const html = `<html><head>
    <meta property="og:title" content="タイトル &amp; サブ" />
    <meta property="og:description" content="説明" />
    <meta property="og:image" content="/og.png" />
    <meta property="og:site_name" content="Example" />
  </head></html>`;
  assert.deepEqual(parseOgp(html, "https://example.com/post/1"), {
    url: "https://example.com/post/1",
    title: "タイトル & サブ",
    description: "説明",
    image: "https://example.com/og.png",
    site: "Example"
  });
});

test("compose: 数値参照も文字に戻す（埋め込みカードと同じ結果にする）", () => {
  const html = `<html><head>
    <meta property="og:title" content="&#169; 2026 &#x2014; 表題" />
    <meta property="og:description" content="説明" />
  </head></html>`;
  assert.equal(parseOgp(html, "https://example.com/a").title, "© 2026 — 表題");
});

test("compose: OGP が無ければ title / description で代替し、site はホスト名", () => {
  const html = `<html><head><title>ページ題名</title>
    <meta name="description" content="要約です" /></head></html>`;
  const link = parseOgp(html, "https://www.example.com/a");
  assert.equal(link.title, "ページ題名");
  assert.equal(link.description, "要約です");
  assert.equal(link.site, "example.com");
  assert.equal(link.image, undefined);
});

test("compose: OGP は引用符内のアポストロフィを切らず、非 HTTP の og:image を捨てる", () => {
  const html = `<html><head>
    <meta property="og:title" content="Don't stop believing" />
    <meta property="og:image" content="javascript:alert(1)" />
  </head></html>`;
  const link = parseOgp(html, "https://example.com/post");
  assert.equal(link.title, "Don't stop believing");
  assert.equal(link.image, undefined);
});

test("compose: null や配列は例外にせず失敗を返す", () => {
  assert.equal(normalizeCompose(null).ok, false);
  assert.equal(normalizeCompose([]).ok, false);
});

test("compose: 本文と画像の検証", () => {
  assert.deepEqual(normalizeCompose({ body: "  こんにちは  " }), {
    ok: true,
    body: "こんにちは",
    images: []
  });
  assert.equal(normalizeCompose({ body: "   " }).ok, false);
  assert.equal(normalizeCompose({ body: "あ".repeat(2001) }).ok, false);
  assert.equal(normalizeCompose({ body: "x", images: "no" }).ok, false);
  assert.equal(
    normalizeCompose({ body: "x", images: Array.from({ length: MAX_IMAGES + 1 }, () => ({})) }).ok,
    false
  );
  assert.equal(normalizeCompose({ body: "x", images: [{ key: "abc.jpg" }] }).ok, false);
  const ok = normalizeCompose({
    body: "x",
    images: [{ key: `${"a".repeat(32)}.png`, alt: "  説明  " }]
  });
  assert.deepEqual(ok, {
    ok: true,
    body: "x",
    images: [{ key: `${"a".repeat(32)}.png`, alt: "説明" }]
  });
  assert.equal(
    normalizeCompose({ body: "x", images: [{ key: `${"a".repeat(32)}.png`, alt: "あ".repeat(201) }] })
      .ok,
    false
  );
});



function fakeDb(rows = []) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, params: [] };
      const statement = {
        bind(...params) {
          call.params = params;
          return statement;
        },
        async all() {
          calls.push(call);
          return { results: rows };
        },
        async first() {
          calls.push(call);
          return rows[0] ?? null;
        },
        async run() {
          calls.push(call);
          return { success: true };
        }
      };
      return statement;
    }
  };
}

function fakeMedia(existing = []) {
  const puts = [];
  const store = new Set(existing);
  return {
    puts,
    store,
    async put(key, _body, options) {
      puts.push({ key, contentType: options?.httpMetadata?.contentType });
      store.add(key);
    },
    async head(key) {
      return store.has(key) ? { key } : null;
    }
  };
}

const PNG_KEY = `${"a".repeat(32)}.png`;

function request(path, init = {}) {
  return new Request(`https://feed.slytxt.dev${path}`, init);
}

const writeHeaders = { "x-slytxt-client": "1", "content-type": "application/json" };

test("api: 書き込みは独自ヘッダと同一オリジンを要求する", () => {
  assert.equal(writeAllowed(request("/api/posts", { method: "POST" })), false);
  assert.equal(
    writeAllowed(request("/api/posts", { method: "POST", headers: { "x-slytxt-client": "1" } })),
    true
  );
  assert.equal(
    writeAllowed(
      request("/api/posts", {
        method: "POST",
        headers: { "x-slytxt-client": "1", origin: "https://evil.example", host: "feed.slytxt.dev" }
      })
    ),
    false
  );
});

test("api: ガードを通らない POST は 403", async () => {
  const response = await handleFeedApi({
    request: request("/api/posts", { method: "POST" }),
    env: { FEED: fakeDb(), MEDIA: fakeMedia() }
  });
  assert.equal(response.status, 403);
});

test("api: 画像は R2 の pub/ に置き、キーと URL を返す", async () => {
  const media = fakeMedia();
  const response = await handleFeedApi({
    request: request("/api/media", {
      method: "POST",
      headers: { "x-slytxt-client": "1", "content-type": "image/png" },
      body: new Uint8Array([1, 2, 3])
    }),
    env: { FEED: fakeDb(), MEDIA: media }
  });
  assert.equal(response.status, 201);
  const payload = await response.json();
  assert.match(payload.key, /^[0-9a-f]{32}\.png$/);
  assert.equal(payload.url, `https://media.slytxt.dev/${payload.key}`);
  assert.equal(media.puts.length, 1);
  assert.equal(media.puts[0].key, `pub/${payload.key}`);
  assert.equal(media.puts[0].contentType, "image/png");
});

test("api: 画像の種類違いと空・大きすぎは受け付けない", async () => {
  const media = fakeMedia();
  const unsupported = await handleFeedApi({
    request: request("/api/media", {
      method: "POST",
      headers: { "x-slytxt-client": "1", "content-type": "image/svg+xml" },
      body: new Uint8Array([1])
    }),
    env: { FEED: fakeDb(), MEDIA: media }
  });
  assert.equal(unsupported.status, 415);

  const empty = await handleFeedApi({
    request: request("/api/media", {
      method: "POST",
      headers: { "x-slytxt-client": "1", "content-type": "image/png" },
      body: new Uint8Array()
    }),
    env: { FEED: fakeDb(), MEDIA: media }
  });
  assert.equal(empty.status, 400);
  assert.equal(media.puts.length, 0);
});

test("api: 投稿は本文と画像を保存し、リンクカードを作る", async () => {
  const db = fakeDb();
  const media = fakeMedia([`pub/${PNG_KEY}`]);
  const fetched = [];
  const response = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({
        body: "リンクです https://example.com/post",
        images: [{ key: PNG_KEY, alt: "写真の説明" }]
      })
    }),
    env: {
      FEED: db,
      MEDIA: media,
      FETCH: async (url) => {
        fetched.push(String(url));
        return new Response(
          `<html><head><meta property="og:title" content="例の記事" /><meta property="og:site_name" content="Example" /></head></html>`,
          { status: 200 }
        );
      }
    }
  });
  assert.equal(response.status, 201);
  assert.deepEqual(fetched, ["https://example.com/post"]);
  const { post } = await response.json();
  assert.equal(post.body, "リンクです https://example.com/post");
  assert.deepEqual(post.images, [{ key: PNG_KEY, alt: "写真の説明" }]);
  assert.equal(post.link.title, "例の記事");
  assert.equal(post.link.site, "Example");
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /INSERT INTO feed_posts/);
  assert.equal(db.calls[0].params[1], "リンクです https://example.com/post");
});

test("api: リンク先が取れなくても投稿は成功し、カードを付けない", async () => {
  const db = fakeDb();
  const response = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ body: "https://example.com/down" })
    }),
    env: {
      FEED: db,
      MEDIA: fakeMedia(),
      FETCH: async () => {
        throw new Error("network down");
      }
    }
  });
  assert.equal(response.status, 201);
  const { post } = await response.json();
  assert.equal(post.link, undefined);
});

test("api: 未アップロードの画像キーでは投稿しない", async () => {
  const db = fakeDb();
  const response = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ body: "x", images: [{ key: PNG_KEY, alt: "" }] })
    }),
    env: { FEED: db, MEDIA: fakeMedia() }
  });
  assert.equal(response.status, 400);
  assert.equal(db.calls.length, 0);
});

test("api: 本文が空・長すぎる投稿は 400", async () => {
  for (const body of ["", "あ".repeat(2001)]) {
    const response = await handleFeedApi({
      request: request("/api/posts", {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ body })
      }),
      env: { FEED: fakeDb(), MEDIA: fakeMedia() }
    });
    assert.equal(response.status, 400, body.slice(0, 4));
  }
});

test("api: 一覧は before を検証して返す", async () => {
  const db = fakeDb([
    {
      id: "01JC0000000000000000000001",
      body: "投稿",
      created_at: "2026-11-16T10:00:00.000Z",
      images: "[]",
      link: null
    }
  ]);
  const ok = await handleFeedApi({ request: request("/api/posts"), env: { FEED: db } });
  assert.equal(ok.status, 200);
  const payload = await ok.json();
  assert.equal(payload.posts.length, 1);
  assert.equal(payload.posts[0].body, "投稿");

  const bad = await handleFeedApi({
    request: request("/api/posts?before=yesterday"),
    env: { FEED: db }
  });
  assert.equal(bad.status, 400);
});

test("api: 削除は論理削除で、公開一覧から外れる", async () => {
  const db = fakeDb();
  const response = await handleFeedApi({
    request: request("/api/posts/01JC0000000000000000000001", {
      method: "DELETE",
      headers: { "x-slytxt-client": "1" }
    }),
    env: { FEED: db }
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: "01JC0000000000000000000001", deleted: true });
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /UPDATE feed_posts SET deleted_at = \?2/);
  assert.equal(db.calls[0].params[0], "01JC0000000000000000000001");
  assert.match(db.calls[0].params[1], /^\d{4}-\d{2}-\d{2}T/);
});

test("api: 削除は ID の形を検証し、書き込みガードも通す", async () => {
  const guarded = await handleFeedApi({
    request: request("/api/posts/01JC0000000000000000000001", { method: "DELETE" }),
    env: { FEED: fakeDb() }
  });
  assert.equal(guarded.status, 403);

  const bad = await handleFeedApi({
    request: request("/api/posts/abc", {
      method: "DELETE",
      headers: { "x-slytxt-client": "1" }
    }),
    env: { FEED: fakeDb() }
  });
  assert.equal(bad.status, 400);
});

test("api: 未知のパスは 404", async () => {
  const response = await handleFeedApi({ request: request("/api/unknown"), env: {} });
  assert.equal(response.status, 404);
});

test("api: リダイレクト先の内部アドレスは追跡せず、非 HTML は本文を読まない", async () => {
  const seen = [];
  const ssrf = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ body: "https://example.com/redirect" })
    }),
    env: {
      FEED: fakeDb(),
      MEDIA: fakeMedia(),
      FETCH: async (url) => {
        seen.push(String(url));
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" }
        });
      }
    }
  });
  assert.equal(ssrf.status, 201);
  assert.deepEqual(seen, ["https://example.com/redirect"]);
  const ssrfPayload = await ssrf.json();
  assert.equal(ssrfPayload.post.link, undefined);

  const binary = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ body: "https://example.com/video.mp4" })
    }),
    env: {
      FEED: fakeDb(),
      MEDIA: fakeMedia(),
      FETCH: async () =>
        new Response("binary", { status: 200, headers: { "content-type": "video/mp4" } })
    }
  });
  assert.equal(binary.status, 201);
  const binPayload = await binary.json();
  assert.deepEqual(binPayload.post.link, { url: "https://example.com/video.mp4" });
});

test("api: JSON null は 400、過大ボディは 413、スキーム違い Origin は 403、D1 障害は 503", async () => {
  const nullBody = await handleFeedApi({
    request: request("/api/posts", { method: "POST", headers: writeHeaders, body: "null" }),
    env: { FEED: fakeDb(), MEDIA: fakeMedia() }
  });
  assert.equal(nullBody.status, 400);

  const huge = await handleFeedApi({
    request: request("/api/posts", {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ body: "a".repeat(120_000) })
    }),
    env: { FEED: fakeDb(), MEDIA: fakeMedia() }
  });
  assert.equal(huge.status, 413);

  assert.equal(
    writeAllowed(
      request("/api/posts", {
        method: "POST",
        headers: { "x-slytxt-client": "1", origin: "http://feed.slytxt.dev" }
      })
    ),
    false
  );
  assert.equal(
    writeAllowed(
      request("/api/posts", {
        method: "POST",
        headers: { "x-slytxt-client": "1", origin: "https://feed.slytxt.dev" }
      })
    ),
    true
  );

  const noDb = await handleFeedApi({ request: request("/api/posts"), env: {} });
  assert.equal(noDb.status, 500);

  const brokenDb = {
    prepare() {
      throw new Error("D1 down");
    }
  };
  const failedList = await handleFeedApi({ request: request("/api/posts"), env: { FEED: brokenDb } });
  assert.equal(failedList.status, 503);

  const zeroChangesDb = {
    prepare() {
      const statement = {
        bind() {
          return statement;
        },
        async run() {
          return { meta: { changes: 0 } };
        }
      };
      return statement;
    }
  };
  const missingDelete = await handleFeedApi({
    request: request("/api/posts/01JC0000000000000000000001", {
      method: "DELETE",
      headers: { "x-slytxt-client": "1" }
    }),
    env: { FEED: zeroChangesDb }
  });
  assert.equal(missingDelete.status, 404);
});

test("compose: OGP パーサーは data-content を誤読せず、クォート内の > や無引用属性を扱う", () => {
  const html = `<html><head>
    <meta data-content="wrong" property=og:title content="A > B &amp; &constructor;" />
    <meta data-property="og:description" content="ignored" />
    <meta name=description content="正しい説明" />
  </head></html>`;
  const link = parseOgp(html, "https://example.com/p");
  assert.equal(link.title, "A > B & &constructor;");
  assert.equal(link.description, "正しい説明");
});

test("api: prototype キーの Content-Type と Content-Length なしの超過ストリームを拒否する", async () => {
  const media = fakeMedia();
  const protoRes = await handleFeedApi({
    request: request("/api/media", {
      method: "POST",
      headers: { "x-slytxt-client": "1", "content-type": "constructor" },
      body: new Uint8Array([1, 2, 3])
    }),
    env: { FEED: fakeDb(), MEDIA: media }
  });
  assert.equal(protoRes.status, 415);
  assert.equal(media.store.size, 0);

  let chunksEmitted = 0;
  const stream = new ReadableStream({
    pull(controller) {
      chunksEmitted += 1;
      controller.enqueue(new Uint8Array(64 * 1024));
    }
  });
  const streamRes = await handleFeedApi({
    request: new Request("https://feed.slytxt.dev/api/posts", {
      method: "POST",
      headers: { "x-slytxt-client": "1", "content-type": "application/json" },
      body: stream,
      duplex: "half"
    }),
    env: { FEED: fakeDb(), MEDIA: media }
  });
  assert.equal(streamRes.status, 413);
  assert.ok(chunksEmitted <= 3, `chunksEmitted=${chunksEmitted}`);
});

test("feed worker: 静的画面と API の両方にセキュリティヘッダーを付与する", async () => {
  const { default: feedWorker } = await import("../tools/feed-cloudflare/src/index.mjs");
  const env = {
    FEED: fakeDb(),
    ASSETS: {
      async fetch() {
        return new Response("<html></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" }
        });
      }
    }
  };
  for (const path of ["/", "/api/posts"]) {
    const response = await feedWorker.fetch(new Request(`https://feed.slytxt.dev${path}`), env);
    assert.equal(response.headers.get("x-frame-options"), "DENY", path);
    assert.equal(response.headers.get("content-security-policy"), "frame-ancestors 'none'", path);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff", path);
    assert.match(response.headers.get("strict-transport-security") ?? "", /max-age=31536000/);
  }
});
