import assert from "node:assert/strict";
import test from "node:test";
import { handleBookmarkFeed as feedRequest } from "../src/lib/bookmarks/route.ts";
import { handleCallback as callbackRequest, handleConnect as connectRequest } from "../src/lib/bookmarks/oauth-routes.ts";
import { STATE_KEY } from "../src/lib/bookmarks/oauth.ts";

function memoryStore() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function context({ url, params = {}, env, headers }) {
  return {
    request: new Request(url, headers ? { headers } : undefined),
    params,
    env,
  };
}

const SECRET = "test-secret-value";

function feedEnv(extra = {}) {
  return { BOOKMARKS: memoryStore(), BOOKMARKS_SECRET: SECRET, ...extra };
}

test("feed rejects a wrong secret for every format", async () => {
  for (const path of [[], ["rss.xml"], ["bookmarks.json"], ["embed.js"]]) {
    const response = await feedRequest(
      context({
        url: "https://slytxt.dev/bm/wrong/",
        params: { secret: "wrong", path },
        env: feedEnv(),
      }),
    );
    assert.equal(response.status, 404, `path=${path.join("/")}`);
  }
});

test("feed returns 404 for unknown paths under the secret", async () => {
  const response = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${SECRET}/nope.txt`,
      params: { secret: SECRET, path: ["nope.txt"] },
      env: feedEnv(),
    }),
  );
  assert.equal(response.status, 404);
});

test("feed serves all formats when X is not configured yet", async () => {
  const html = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${SECRET}/`,
      params: { secret: SECRET, path: [] },
      env: feedEnv(),
    }),
  );
  assert.equal(html.status, 200);
  assert.match(html.headers.get("content-type"), /text\/html/);
  assert.doesNotMatch(await html.text(), /まだXと接続していません/);

  const json = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${SECRET}/bookmarks.json`,
      params: { secret: SECRET, path: ["bookmarks.json"] },
      env: feedEnv(),
    }),
  );
  assert.equal(json.status, 200);
  const body = JSON.parse(await json.text());
  assert.deepEqual(body.items, []);
  assert.equal(body.errorKind, null);

  const rss = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${SECRET}/rss.xml`,
      params: { secret: SECRET, path: ["rss.xml"] },
      env: feedEnv(),
    }),
  );
  assert.equal(rss.status, 200);
  assert.match(rss.headers.get("content-type"), /application\/rss\+xml/);

  const embed = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${SECRET}/embed.js`,
      params: { secret: SECRET, path: ["embed.js"] },
      env: feedEnv(),
    }),
  );
  assert.equal(embed.status, 200);
  assert.match(embed.headers.get("content-type"), /text\/javascript/);
  assert.match(embed.headers.get("x-robots-tag"), /noindex/);
  assert.equal(json.headers.get("cache-control"), "private, max-age=300");
  assert.equal(rss.headers.get("cache-control"), "private, max-age=300");
  assert.equal(embed.headers.get("cache-control"), "private, max-age=300");
});

test("connect hides itself without the admin token", async () => {
  const env = {
    BOOKMARKS: memoryStore(),
    BOOKMARKS_ADMIN_TOKEN: "admin-token",
    X_CLIENT_ID: "client-id",
  };
  const noKey = await connectRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/connect", env }),
  );
  assert.equal(noKey.status, 404);

  const wrongKey = await connectRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/connect?key=nope", env }),
  );
  assert.equal(wrongKey.status, 404);
});

test("connect reports a missing X client id after the admin check", async () => {
  const env = { BOOKMARKS: memoryStore(), BOOKMARKS_ADMIN_TOKEN: "admin-token" };
  const response = await connectRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/connect?key=admin-token", env }),
  );
  assert.equal(response.status, 500);
  assert.match(response.headers.get("content-type"), /text\/html/);
  const html = await response.text();
  assert.match(html, /設定が足りません/);
  assert.match(html, /X_CLIENT_ID が設定されていません/);
  assert.ok(html.includes("skip-link"));
});

test("connect redirects to the X authorize page and stores the state", async () => {
  const store = memoryStore();
  const env = {
    BOOKMARKS: store,
    BOOKMARKS_ADMIN_TOKEN: "admin-token",
    X_CLIENT_ID: "client-id",
  };
  const response = await connectRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/connect?key=admin-token", env }),
  );
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.origin + location.pathname, "https://x.com/i/oauth2/authorize");
  assert.match(location.searchParams.get("scope"), /bookmark\.read/);
  const state = location.searchParams.get("state");
  assert.ok(state);

  assert.equal(STATE_KEY, "oauth:");
  assert.ok(await store.get(`${STATE_KEY}${state}`), "PKCE verifier is stored under the state");
});

test("callback answers 400 without a code", async () => {
  const env = { BOOKMARKS: memoryStore(), X_CLIENT_ID: "client-id" };
  const response = await callbackRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/callback", env }),
  );
  assert.equal(response.status, 400);
  assert.match(await response.text(), /接続できませんでした/);
});

test("callback surfaces the error X returned", async () => {
  const env = { BOOKMARKS: memoryStore(), X_CLIENT_ID: "client-id" };
  const response = await callbackRequest(
    context({
      url: "https://slytxt.dev/api/bookmarks/callback?error=access_denied",
      env,
    }),
  );
  assert.equal(response.status, 400);
  assert.match(await response.text(), /access_denied/);
});

test("callback rejects an expired or unknown state", async () => {
  const env = { BOOKMARKS: memoryStore(), X_CLIENT_ID: "client-id" };
  const response = await callbackRequest(
    context({
      url: "https://slytxt.dev/api/bookmarks/callback?code=abc&state=unknown",
      env,
    }),
  );
  assert.equal(response.status, 400);
  assert.match(await response.text(), /有効期限が切れています/);
});

test("callback page follows the stored site theme instead of the OS setting", async () => {
  const env = { BOOKMARKS: memoryStore() };
  const response = await callbackRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/callback?code=abc&state=x", env }),
  );
  const html = await response.text();

  assert.ok(html.includes('<meta name="theme-color" content="#1f2d40">'));
  assert.ok(html.includes('localStorage.getItem("theme")==="light"'));
  assert.ok(html.includes('classList.toggle("light",isLight)'));

  assert.ok(html.includes(":root.light body{background:#f2f2f2;color:#1f2d40}"));
  assert.ok(html.includes(":root.light a{color:#025959}"));
  assert.ok(!html.includes("prefers-color-scheme"));

  assert.ok(html.indexOf(":root.light a") < html.indexOf("@media print"));
});

test("callback page has a skip link to the main content", async () => {
  const env = { BOOKMARKS: memoryStore() };
  const response = await callbackRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/callback?code=abc&state=x", env }),
  );
  const html = await response.text();
  assert.ok(html.includes('<a class="skip-link" href="#main-content">Skip to content</a>'));
  assert.ok(html.includes('<main id="main-content" tabindex="-1">'));
  assert.ok(html.includes(".skip-link{"));
});

test("callback page has a meta description", async () => {
  const env = { BOOKMARKS: memoryStore() };
  const response = await callbackRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/callback?code=abc&state=x", env }),
  );
  const html = await response.text();
  assert.ok(
    html.includes(
      '<meta name="description" content="Xブックマーク連携の認可結果を表示する画面です。">',
    ),
  );
});

test("callback answers 500 when the X client id is missing", async () => {
  const env = { BOOKMARKS: memoryStore() };
  const response = await callbackRequest(
    context({ url: "https://slytxt.dev/api/bookmarks/callback?code=abc&state=x", env }),
  );
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("connect accepts x-admin-token header and disables caching on redirect", async () => {
  const store = memoryStore();
  const env = {
    BOOKMARKS: store,
    BOOKMARKS_ADMIN_TOKEN: "admin-token",
    X_CLIENT_ID: "client-id",
  };
  const response = await connectRequest(
    context({
      url: "https://slytxt.dev/api/bookmarks/connect",
      headers: { "x-admin-token": "admin-token" },
      env,
    }),
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("feed URL-encodes secrets with special characters in generated links", async () => {
  const special = "a+b/c";
  const response = await feedRequest(
    context({
      url: `https://slytxt.dev/bm/${encodeURIComponent(special)}/`,
      params: { secret: special, path: [] },
      env: feedEnv({ BOOKMARKS_SECRET: special }),
    }),
  );
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes(`/bm/${encodeURIComponent(special)}/rss.xml`));
});

test("feed returns 404 for Object.prototype property names under the secret", async () => {
  const env = feedEnv();
  for (const format of ["toString", "constructor", "__proto__", "valueOf"]) {
    const response = await feedRequest(
      context({
        url: `https://slytxt.dev/bm/top-secret/${format}`,
        params: { secret: "top-secret", path: [format] },
        env,
      }),
    );
    assert.equal(response.status, 404, format);
  }
});
