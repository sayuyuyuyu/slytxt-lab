import assert from "node:assert/strict";
import test from "node:test";
import {
  astroComments,
  cssComments,
  hashComments,
  jsComments,
  scannerFor,
  sqlComments,
  stripComments
} from "../scripts/lib/comments.mjs";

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

test("check-comments: // 内の /* と別行の */ が重なっても実コードを消さない", () => {
  const code = [
    "const a = 1; // note /* start",
    "const important = 2;",
    "const b = 3; // end */",
    ""
  ].join("\n");

  const found = jsComments(code);
  assert.equal(found.length, 2);
  assert.equal(
    stripComments(code, found),
    "const a = 1;\nconst important = 2;\nconst b = 3;\n"
  );
});

test("check-comments: astroComments は frontmatter 内の文字列に含まれる <script> を誤検出しない", () => {
  const astro = [
    "---",
    'const snippet = "<script>// not a comment</script>";',
    "---",
    "<p>{snippet}</p>",
    "<script>",
    "const ok = 1;",
    "</script>"
  ].join("\n");

  assert.deepEqual(astroComments(astro), []);
});

test("check-comments: CSS・Hash・SQL の各スキャナと scannerFor が期待どおり動く", () => {
  assert.equal(cssComments('a { content: "/* keep */"; /* drop */ }').length, 1);
  assert.equal(hashComments("#!/bin/sh\necho '# keep' # drop\n", { shebang: true }).length, 1);
  assert.equal(sqlComments("SELECT '-- keep' -- drop\n/* block */").length, 2);
  assert.equal(scannerFor("a.astro"), astroComments);
  assert.equal(scannerFor("a.css"), cssComments);
  assert.equal(scannerFor("a.sql"), sqlComments);
  assert.equal(scannerFor("a.ts"), jsComments);
  assert.equal(scannerFor("a.md"), null);
});
