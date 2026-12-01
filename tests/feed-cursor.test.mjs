import assert from "node:assert/strict";
import test from "node:test";
import { decodeFeedCursor, encodeFeedCursor } from "../src/lib/feed/store.ts";

const times = [
  "2026-01-01T00:00:00Z",
  "2026-11-16T10:00:00.000Z",
  "2026-12-31T23:59:59.999Z",
];

const ids = [
  "a",
  "Z",
  "0",
  "a-b_c",
  "01JC0000000000000000000001",
  "x".repeat(64),
];

test("encode and decode feed cursors roundtrip for valid times and ids", () => {
  for (const createdAt of times) {
    for (const id of ids) {
      assert.deepEqual(decodeFeedCursor(encodeFeedCursor({ createdAt, id })), {
        before: createdAt,
        beforeId: id,
      });
    }
  }
});

test("decode accepts a time-only cursor and a null cursor", () => {
  assert.deepEqual(decodeFeedCursor("2026-11-16T10:00:00.000Z"), {
    before: "2026-11-16T10:00:00.000Z",
    beforeId: null,
  });
  assert.deepEqual(decodeFeedCursor(null), {
    before: null,
    beforeId: null,
  });
});

function stringsOver(alphabet, maxLength) {
  const result = [];
  const walk = (prefix) => {
    result.push(prefix);
    if (prefix.length < maxLength) {
      for (const char of alphabet) walk(prefix + char);
    }
  };
  walk("");
  return result;
}

test("decode returns null for every short string over cursor symbols", () => {
  const alphabet = ["~", "a", "1", "-", "_", ".", ":", "Z", " "];
  for (const raw of stringsOver(alphabet, 4)) {
    assert.equal(decodeFeedCursor(raw), null, JSON.stringify(raw));
  }
});

test("decode returns null for malformed full-length cursors", () => {
  const malformed = [
    "",
    "~",
    "~abc",
    "2026-11-16T10:00:00.000Z~",
    "2026-11-16T10:00:00.000Z~!",
    "2026-11-16T10:00:00.000Z~-abc",
    "2026-11-16T10:00:00.000Z~_abc",
    "2026-11-16T10:00:00.000Z~abc~extra",
    "2026-11-16 10:00:00.000Z~abc",
    "2026-11-16T10:00:00.000~abc",
    "2026-11-16T10:00:00.00Z~abc",
    "2026-11-16T10:00:00.0000Z~abc",
    "2026-11-16T10:00:00Z+09:00~abc",
    "2026-11-16T10:00:00.000z~abc",
    "2026-11-16T10:00:00.000Zabc",
  ];
  for (const raw of malformed) {
    assert.equal(decodeFeedCursor(raw), null, JSON.stringify(raw));
  }
});
