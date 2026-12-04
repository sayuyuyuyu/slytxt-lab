import assert from "node:assert/strict";
import test from "node:test";
import worker, { route } from "../worker/index.ts";

const SHELL = `<!doctype html><html><body><!--feed:start--><!--feed:end--></body></html>`;

function assetsStub(pages = {}) {
  const calls = [];
  return {
    calls,
    fetch(input) {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      );
      calls.push(url.pathname);
      const body = pages[url.pathname] ?? `asset:${url.pathname}`;
      return Promise.resolve(new Response(body, { status: 200 }));
    }
  };
}

function feedStub(rows = []) {
  const queries = [];
  return {
    queries,
    prepare(sql) {
      const statement = {
        bind(...values) {
          queries.push({ sql, values });
          return statement;
        },
        async all() {
          return { results: rows };
        },
        async run() {
          return {};
        }
      };
      return statement;
    }
  };
}

function env(overrides = {}) {
  return {
    ASSETS: assetsStub(),
    FEED: feedStub(),
    ...overrides
  };
}

function context(request, workerEnv = env()) {
  return {
    request,
    env: workerEnv,
    params: {},
    next: () => workerEnv.ASSETS.fetch(request),
    waitUntil: () => {}
  };
}

test("worker: 記事ページは静的アセットをそのまま返す", async () => {
  const workerEnv = env();
  const request = new Request("https://slytxt.dev/articles/game/in-2026/");

  const response = await route(context(request, workerEnv));

  assert.equal(await response.text(), "asset:/articles/game/in-2026/");
  assert.deepEqual(workerEnv.ASSETS.calls, ["/articles/game/in-2026/"]);
  assert.equal(workerEnv.FEED.queries.length, 0);
});

test("worker: /api/likes はいいねの件数を返す", async () => {
  const workerEnv = env({
    FEED: feedStub([{ count: 2, mine: 0 }])
  });
  const request = new Request("https://slytxt.dev/api/likes?slug=tech/2026-11-04");

  const response = await route(context(request, workerEnv));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { count: 2, liked: false });
  assert.deepEqual(workerEnv.ASSETS.calls, []);
});

test("worker: /api/likes は壊れた slug を 400 で返す", async () => {
  const workerEnv = env();

  const response = await route(
    context(new Request("https://slytxt.dev/api/likes?slug=nope"), workerEnv)
  );

  assert.equal(response.status, 400);
  assert.equal(workerEnv.FEED.queries.length, 0);
});

test("worker: /feed/ と / は D1 の内容を雛形へ差し込む", async () => {
  const workerEnv = env({
    ASSETS: assetsStub({ "/feed/index.html": SHELL, "/index.html": SHELL })
  });

  const feed = await route(context(new Request("https://slytxt.dev/feed/"), workerEnv));
  const home = await route(context(new Request("https://slytxt.dev/"), workerEnv));

  assert.equal(feed.status, 200);
  assert.match(await feed.text(), /<!--feed:start-->.*feed-empty.*<!--feed:end-->/);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<!--feed:start-->/);
});

test("worker: /bm/<secret>/<format> を format ごとに返す", async () => {
  const workerEnv = env({ BOOKMARKS_SECRET: "local-secret", X_CLIENT_ID: "" });
  for (const [path, type] of [
    ["/bm/local-secret/", "text/html"],
    ["/bm/local-secret/rss.xml", "application/rss+xml"],
    ["/bm/local-secret/bookmarks.json", "application/json"],
    ["/bm/local-secret/embed.js", "text/javascript"]
  ]) {
    const response = await route(context(new Request(`https://slytxt.dev${path}`), workerEnv));
    assert.equal(response.status, 200, path);
    assert.ok(
      (response.headers.get("content-type") ?? "").includes(type),
      `${path}: ${response.headers.get("content-type")}`
    );
  }
});

test("worker: /bm/ は秘密文字列が違えば 404、format が無ければ 404", async () => {
  const workerEnv = env({ BOOKMARKS_SECRET: "local-secret" });

  const wrong = await route(context(new Request("https://slytxt.dev/bm/other/"), workerEnv));
  assert.equal(wrong.status, 404);

  const unknown = await route(
    context(new Request("https://slytxt.dev/bm/local-secret/unknown.txt"), workerEnv)
  );
  assert.equal(unknown.status, 404);
});

test("worker: ブックマークの接続は管理トークンが違えば 404", async () => {
  const workerEnv = env({ BOOKMARKS_ADMIN_TOKEN: "admin" });

  const response = await route(
    context(new Request("https://slytxt.dev/api/bookmarks/connect?key=wrong"), workerEnv)
  );

  assert.equal(response.status, 404);
});

test("worker: default export は ctx.waitUntil を受けて同じ経路を通る", async () => {
  const workerEnv = env();
  const request = new Request("https://slytxt.dev/about/");

  const response = await worker.fetch(request, workerEnv, { waitUntil: () => {} });

  assert.equal(await response.text(), "asset:/about/");
});
