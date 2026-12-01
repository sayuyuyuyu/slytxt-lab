import assert from "node:assert/strict";
import test from "node:test";
import { formatDate, getYear } from "../src/lib/format.ts";

test("formatDate formats a date-only value as the same calendar day in JST", () => {


  assert.equal(formatDate(new Date("2026-11-06T00:00:00Z")), "2026/11/06");
  assert.equal(formatDate(new Date("2026-01-01T00:00:00Z")), "2026/01/01");
});

test("formatDate uses the JST calendar day for timestamps near midnight UTC", () => {

  assert.equal(formatDate(new Date("2026-01-01T15:30:00Z")), "2026/01/02");

  assert.equal(formatDate(new Date("2026-01-01T14:59:00Z")), "2026/01/01");

  assert.equal(formatDate(new Date("2026-11-06T00:30:00+09:00")), "2026/11/06");
});

test("getYear uses the JST year at the year boundary", () => {
  assert.equal(getYear(new Date("2026-06-15T00:00:00Z")), "2026");

  assert.equal(getYear(new Date("2025-12-31T15:30:00Z")), "2026");
  assert.equal(formatDate(new Date("2025-12-31T15:30:00Z")), "2026/01/01");

  assert.equal(getYear(new Date("2025-12-31T14:59:00Z")), "2025");
});
