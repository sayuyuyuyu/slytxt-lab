import assert from "node:assert/strict";
import test from "node:test";
import {
  externalLinkData,
  externalLinkProperties,
  markExternalLink
} from "../src/lib/remark-external-link.mjs";

const SITE = "slytxt.dev";

test("external-link: 外部リンクだけホストを取り出し、アイコンの URL を作る", () => {
  assert.deepEqual(externalLinkData("https://example.com/a/b", SITE), {
    host: "example.com",
    icon: "https://www.google.com/s2/favicons?domain=example.com&sz=32"
  });
  assert.equal(externalLinkData("https://blog.example.com/", SITE)?.host, "blog.example.com");
  assert.equal(externalLinkData("HTTPS://Example.COM/x", SITE)?.host, "example.com");
});

test("external-link: 内部リンク・相対・メール・アンカーは対象外", () => {
  for (const href of [
    "/articles/tech/2026-11-04/",
    "../misc/note/",
    "#heading",
    "mailto:someone@example.com",
    "https://slytxt.dev/articles/",
    "https://www.slytxt.dev/",
    "",
    "not a url"
  ]) {
    assert.equal(externalLinkData(href, SITE), null, href);
  }
});

test("external-link: class とアイコンの CSS 変数を足す", () => {
  const properties = externalLinkProperties("https://example.com/", SITE);

  assert.deepEqual(properties?.className, ["external-link"]);
  assert.equal(
    properties?.style,
    '--link-icon:url("https://www.google.com/s2/favicons?domain=example.com&sz=32")'
  );
});

function fakeContext() {
  const calls = [];
  return {
    calls,
    setField(node, key, value) {
      calls.push({ node, key, value });
      node.data = value;
    }
  };
}

test("external-link: 外向きリンクの data.hProperties を書き換える", () => {
  const ctx = fakeContext();
  const node = { type: "link", url: "https://example.com/", children: [] };

  markExternalLink(node, ctx, SITE);

  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].key, "data");
  assert.deepEqual(node.data.hProperties.className, ["external-link"]);
});

test("external-link: 既存の class を保ち、内部リンクは触らない", () => {
  const ctx = fakeContext();
  const external = {
    type: "link",
    url: "https://example.com/",
    data: { hProperties: { className: ["already"] } },
    children: []
  };
  markExternalLink(external, ctx, SITE);
  assert.deepEqual(external.data.hProperties.className, ["already", "external-link"]);

  const internal = { type: "link", url: "/articles/", children: [] };
  markExternalLink(internal, ctx, SITE);
  assert.equal(internal.data, undefined);
  assert.equal(ctx.calls.length, 1);
});
