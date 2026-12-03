import assert from "node:assert/strict";
import test from "node:test";
import { jsComments, stripComments } from "../scripts/lib/comments.mjs";

test("check-comments: 式の連結の途中にある // を検出する", () => {
  const code = [
    "const slug = title",
    '  .toLowerCase()',
    "  // 空白をハイフンに寄せる",
    '  .replace(/\\s+/g, "-");',
  ].join("\n");

  const found = jsComments(code);

  assert.equal(found.length, 1);
  assert.equal(found[0].kind, "line");
  assert.equal(code.slice(found[0].start, found[0].end), "// 空白をハイフンに寄せる");
});

test("check-comments: テンプレートリテラルと文字列の中の // は検出しない", () => {
  const code = [
    "const url = `${origin}//${path}`;",
    'const label = "https://slytxt.dev//feed";',
    "const re = /^https?:\\/\\//;",
  ].join("\n");

  assert.deepEqual(jsComments(code), []);
});

test("check-comments: 行頭の /* */ を検出し、--fix で行ごと消える", () => {
  const code = ["const a = 1;", "/* 消える行 */", "const b = 2;", ""].join("\n");

  const found = jsComments(code);

  assert.equal(found.length, 1);
  assert.equal(found[0].kind, "block");
  assert.equal(code.slice(found[0].start, found[0].end), "/* 消える行 */");
  assert.equal(stripComments(code, found), "const a = 1;\nconst b = 2;\n");
});
