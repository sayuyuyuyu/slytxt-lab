import assert from "node:assert/strict";
import test from "node:test";
import worker from "../tools/media-cloudflare/src/index.mjs";

const HASH_KEY = "0123456789abcdef0123456789abcdef.jpg";
const UUID_KEY = "11111111-2222-4333-8444-555555555555.png";

function memoryR2(objects = {}) {
  const requested = [];
  const puts = [];
  const store = new Map(Object.entries(objects));
  return {
    requested,
    puts,
    async get(key) {
      requested.push(key);
      const obj = store.get(key);
      if (!obj) return null;
      return { body: obj.body, size: obj.size, httpEtag: obj.httpEtag, httpMetadata: obj.httpMetadata };
    },
    async head(key) {
      requested.push(key);
      const obj = store.get(key);
      if (!obj) return null;
      return { size: obj.size, httpEtag: obj.httpEtag, httpMetadata: obj.httpMetadata };
    },
    async put(key, body, options = {}) {
      puts.push({ key, size: body.byteLength ?? body.length, contentType: options.httpMetadata?.contentType });
      store.set(key, { body, size: body.byteLength ?? body.length, httpEtag: '"def456"', httpMetadata: options.httpMetadata });
    }
  };
}

function stored(body = "image-bytes", overrides = {}) {
  return { body, size: body.length, httpEtag: '"abc123"', httpMetadata: { contentType: "image/jpeg" }, ...overrides };
}

function envWith(objects) {
  return { MEDIA: memoryR2(objects) };
}

function req(path, options = {}) {
  return new Request(`https://media.slytxt.dev${path}`, options);
}

test("media: valid hash key is fetched with pub/ prefix and returns 200", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored() });
  const res = await worker.fetch(req(`/${HASH_KEY}`), env);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "image-bytes");
  assert.deepEqual(env.MEDIA.requested, [`pub/${HASH_KEY}`]);
});

test("media: valid uuid key returns 200", async () => {
  const env = envWith({ [`pub/${UUID_KEY}`]: stored("png-bytes", { httpMetadata: { contentType: "image/png" } }) });
  const res = await worker.fetch(req(`/${UUID_KEY}`), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
});

test("media: draft/ objects are never served", async () => {
  const env = envWith({ [`draft/${HASH_KEY}`]: stored() });
  const res = await worker.fetch(req(`/${HASH_KEY}`), env);
  assert.equal(res.status, 404);
  assert.deepEqual(env.MEDIA.requested, [`pub/${HASH_KEY}`]);
});

test("media: malformed keys return 404 without touching R2", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored() });
  for (const path of ["/", "/not-a-key.jpg", "/0123456789abcdef.jpg", `/${HASH_KEY}.bak`, "/0123456789abcdef0123456789abcdef.svg", "/0123456789ABCDEF0123456789ABCDEF.jpg", "/../draft/0123456789abcdef0123456789abcdef.jpg", "/pub/0123456789abcdef0123456789abcdef.jpg"]) {
    const res = await worker.fetch(req(path), env);
    assert.equal(res.status, 404, path);
  }
  assert.deepEqual(env.MEDIA.requested, []);
});

test("media: invalid percent-encoding returns 404 without touching R2", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored() });
  for (const path of ["/%E0%A4%A", "/%zz.jpg", "/%"]) {
    const res = await worker.fetch(req(path), env);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get("cache-control"), "no-store", path);
  }
  assert.deepEqual(env.MEDIA.requested, []);
});

test("media: missing object returns 404", async () => {
  const env = envWith({});
  const res = await worker.fetch(req(`/${HASH_KEY}`), env);
  assert.equal(res.status, 404);
});

test("media: non GET/HEAD/PUT methods return 405", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored() });
  for (const method of ["POST", "DELETE"]) {
    const res = await worker.fetch(req(`/${HASH_KEY}`, { method }), env);
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("allow"), "GET, HEAD, PUT");
  }
});

test("media: PUT はトークン未設定なら 503、違うトークンなら 401", async () => {
  const body = new Uint8Array([1, 2, 3]);
  const noToken = envWith({});
  const res503 = await worker.fetch(
    req(`/${UUID_KEY}`, { method: "PUT", headers: { "content-type": "image/png" }, body }),
    noToken
  );
  assert.equal(res503.status, 503);

  const env = { ...envWith({}), UPLOAD_TOKEN: "secret-token" };
  const res401 = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: { "content-type": "image/png", authorization: "Bearer wrong" },
      body
    }),
    env
  );
  assert.equal(res401.status, 401);
  assert.deepEqual(env.MEDIA.puts, []);
});

test("media: PUT は正しいトークンで pub/ に保存し、公開 URL を返す", async () => {
  const env = { ...envWith({}), UPLOAD_TOKEN: "secret-token" };
  const res = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: { "content-type": "image/png", authorization: "Bearer secret-token" },
      body: new Uint8Array([1, 2, 3, 4])
    }),
    env
  );
  assert.equal(res.status, 201);
  const payload = await res.json();
  assert.equal(payload.url, `https://media.slytxt.dev/${UUID_KEY}`);
  assert.deepEqual(env.MEDIA.puts, [
    { key: `pub/${UUID_KEY}`, size: 4, contentType: "image/png" }
  ]);
});

test("media: PUT は形式の不一致と壊れたキーを弾く", async () => {
  const env = { ...envWith({}), UPLOAD_TOKEN: "secret-token" };
  const mismatch = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: { "content-type": "image/jpeg", authorization: "Bearer secret-token" },
      body: new Uint8Array([1])
    }),
    env
  );
  assert.equal(mismatch.status, 415);

  const badKey = await worker.fetch(
    req("/not-a-key.png", {
      method: "PUT",
      headers: { "content-type": "image/png", authorization: "Bearer secret-token" },
      body: new Uint8Array([1])
    }),
    env
  );
  assert.equal(badKey.status, 404);
  assert.deepEqual(env.MEDIA.puts, []);
});

test("media: HEAD returns content-length without body", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored("12345678") });
  const res = await worker.fetch(req(`/${HASH_KEY}`, { method: "HEAD" }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-length"), "8");
  assert.equal(await res.text(), "");
  assert.deepEqual(env.MEDIA.requested, [`pub/${HASH_KEY}`]);
});

test("media: ブラウザには長期、エッジには5分のキャッシュを返す", async () => {
  const env = envWith({ [`pub/${HASH_KEY}`]: stored() });
  const res = await worker.fetch(req(`/${HASH_KEY}`), env);


  assert.equal(
    res.headers.get("cache-control"),
    "public, max-age=31536000, s-maxage=300, immutable"
  );
  assert.equal(res.headers.get("etag"), '"abc123"');
  assert.equal(res.headers.get("content-type"), "image/jpeg");
});

test("media: content-type falls back to extension when metadata is missing", async () => {
  const env = envWith({ [`pub/${UUID_KEY}`]: stored("x", { httpMetadata: undefined, httpEtag: '"e1"' }) });
  const res = await worker.fetch(req(`/${UUID_KEY}`), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("media: HEAD も nosniff を返し、PUT は大文字 Content-Type・空ボディ・8MB 超過を正しく扱う", async () => {
  const env = { ...envWith({ [`pub/${HASH_KEY}`]: stored("1234") }), UPLOAD_TOKEN: "secret-token" };
  const head = await worker.fetch(req(`/${HASH_KEY}`, { method: "HEAD" }), env);
  assert.equal(head.headers.get("x-content-type-options"), "nosniff");

  const upper = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: { "content-type": "Image/Png; charset=binary", authorization: "Bearer secret-token" },
      body: new Uint8Array([1, 2])
    }),
    env
  );
  assert.equal(upper.status, 201);

  const empty = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: { "content-type": "image/png", authorization: "Bearer secret-token" },
      body: new Uint8Array(0)
    }),
    env
  );
  assert.equal(empty.status, 400);

  const oversized = await worker.fetch(
    req(`/${UUID_KEY}`, {
      method: "PUT",
      headers: {
        "content-type": "image/png",
        "content-length": String(8 * 1024 * 1024 + 1),
        authorization: "Bearer secret-token"
      },
      body: new Uint8Array([1])
    }),
    env
  );
  assert.equal(oversized.status, 413);

  let chunksEmitted = 0;
  const stream = new ReadableStream({
    pull(controller) {
      chunksEmitted += 1;
      controller.enqueue(new Uint8Array(2 * 1024 * 1024));
    }
  });
  const streamedOversized = await worker.fetch(
    new Request(`https://media.slytxt.dev/${UUID_KEY}`, {
      method: "PUT",
      headers: {
        "content-type": "image/png",
        authorization: "Bearer secret-token"
      },
      body: stream,
      duplex: "half"
    }),
    env
  );
  assert.equal(streamedOversized.status, 413);
  assert.ok(chunksEmitted <= 6, `chunksEmitted=${chunksEmitted}`);
});
