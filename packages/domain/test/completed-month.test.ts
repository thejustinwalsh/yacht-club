import assert from "node:assert/strict";
import test from "node:test";
import { completedMonthInTimeZone } from "../src/completed-month.ts";
test("completed month follows household-local boundaries and January rollover", () => {
  assert.equal(
    completedMonthInTimeZone("America/Los_Angeles", new Date("2026-10-01T01:00:00Z")),
    "2026-08",
  );
  assert.equal(completedMonthInTimeZone("Asia/Tokyo", new Date("2026-10-01T01:00:00Z")), "2026-09");
  assert.equal(completedMonthInTimeZone("UTC", new Date("2026-01-15T00:00:00Z")), "2025-12");
});
test("unknown zones or invalid instants never assume UTC", () => {
  for (const zone of [null, "", "Invalid/Zone"])
    assert.equal(completedMonthInTimeZone(zone, new Date()), null);
  assert.equal(completedMonthInTimeZone("UTC", new Date("invalid")), null);
});
