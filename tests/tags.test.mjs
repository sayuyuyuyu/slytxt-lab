import assert from "node:assert/strict";
import test from "node:test";
import { slugifyTag, tagCounts, tagFilterPath } from "../src/lib/tags.ts";

test("タグの絞り込み URL は一覧と slug で決まる", () => {
  assert.equal(slugifyTag("ジャンプ感想"), "ジャンプ感想");
  assert.equal(tagFilterPath("/articles", "ジャンプ感想"), "/articles/?tag=%E3%82%B8%E3%83%A3%E3%83%B3%E3%83%97%E6%84%9F%E6%83%B3");
  assert.equal(tagFilterPath("/projects/", "hello world"), "/projects/?tag=hello-world");
  assert.equal(slugifyTag("hello world"), "hello-world");
});

test("tags that differ only in symbols get different slugs", () => {
  assert.equal(slugifyTag("C++"), "c~2b~~2b~");
  assert.equal(slugifyTag("C#"), "c~23~");
  assert.equal(slugifyTag("C"), "c");
  assert.equal(slugifyTag(".NET"), "~2e~net");
  assert.equal(slugifyTag("NET"), "net");
  assert.equal(slugifyTag("Node.js"), "node~2e~js");
});

test("symbol-only tags do not produce an empty slug", () => {
  assert.notEqual(slugifyTag("!!!"), "");
  assert.equal(tagFilterPath("/articles", "!!!"), "/articles/?tag=~21~~21~~21~");
});

const symbols = ["+", "#", ".", "!", "~", "%", "&", "*", "?", "/", ":", ";", ",", "@", "^", "|", "\\", "\"", "'", "`", "$", "<", ">", "=", "-", "_", "(", ")", "[", "]", "{", "}"];

test("slugifyTag never returns an empty slug", () => {
  const inputs = ["", " ", "  ", "\t", "\n", "　", ...symbols];
  for (const input of inputs) {
    assert.notEqual(slugifyTag(input), "", JSON.stringify(input));
  }
});

test("slugifyTag maps distinct symbol tags to distinct slugs", () => {
  const roots = ["c", "node", "net", "js", "a1", "x", "cplusplus", "csharp", "dotnet", "nodejs"];
  const tags = new Set();
  for (const symbol of symbols) {
    tags.add(symbol);
    tags.add(`${symbol}${symbol}`);
  }
  for (const root of roots) {
    tags.add(root);
    for (const symbol of symbols) {
      tags.add(`${root}${symbol}`);
      tags.add(`${root}${symbol}${symbol}`);
      tags.add(`${symbol}${root}`);
    }
    for (const tail of roots) {
      for (const symbol of symbols) {
        tags.add(`${root}${symbol}${tail}`);
        tags.add(`${root}${symbol}${symbol}${tail}`);
      }
    }
  }
  const tagList = [...tags];
  const slugs = tagList.map(slugifyTag);
  assert.equal(new Set(slugs).size, tagList.length);
});

test("tagCounts counts each entry once per tag and sorts by count", () => {
  const entries = [
    { data: { tags: ["漫画", "漫画", "技術"] } },
    { data: { tags: ["漫画"] } },
    { data: { tags: ["技術"] } },
    { data: { tags: ["技術"] } },
  ];

  assert.deepEqual(tagCounts(entries), [
    { slug: "技術", label: "技術", count: 3 },
    { slug: "漫画", label: "漫画", count: 2 },
  ]);
});
