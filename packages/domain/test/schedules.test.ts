import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidScheduleError,
  nextScheduledDateAfter,
  scheduledDatesBetween,
} from "../src/index.ts";

test("calendar schedules cross leap-day and month-end without timezone parsing", () => {
  assert.equal(
    nextScheduledDateAfter(
      { kind: "monthly", day: { policy: "last-day" } },
      "2028-02-28",
    ),
    "2028-02-29",
  );
  assert.deepEqual(
    scheduledDatesBetween(
      {
        kind: "semimonthly",
        firstDay: { policy: "exact-day", day: 15 },
        secondDay: { policy: "last-day" },
      },
      "2028-02-01",
      "2028-02-29",
    ),
    ["2028-02-15", "2028-02-29"],
  );
  assert.equal(
    nextScheduledDateAfter(
      { kind: "fortnightly", anchorOn: "2028-02-16" },
      "2028-02-29",
    ),
    "2028-03-01",
  );
});

test("ranges are inclusive, irregular dates never invent a future occurrence, and invalid policies fail", () => {
  assert.deepEqual(
    scheduledDatesBetween(
      { kind: "weekly", anchorOn: "2028-03-01" },
      "2028-03-01",
      "2028-03-15",
    ),
    ["2028-03-01", "2028-03-08", "2028-03-15"],
  );
  assert.equal(
    nextScheduledDateAfter(
      { kind: "irregular", expectedOn: ["2028-03-01"] },
      "2028-03-01",
    ),
    null,
  );
  assert.throws(
    () =>
      nextScheduledDateAfter(
        { kind: "monthly", day: { policy: "exact-day", day: 29 } },
        "2028-02-01",
      ),
    InvalidScheduleError,
  );
});
