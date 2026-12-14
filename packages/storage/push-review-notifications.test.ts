import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PushReviewNotificationReconciler,
  pushInvestmentNotificationId,
  pushMonthEndNotificationId,
} from "./push-review-notifications.ts";

const review = {
  householdId: "h1",
  sourceId: "source-1",
  accountId: "a1",
  postedAt: "2026-09-30",
  amount: { currency: "USD", minor: "100" },
  classification: "paycheck" as const,
  postingStatus: "posted" as const,
  revision: 1 as const,
  createdAt: "2026-09-30",
};
test("derives stable redacted intents for active recipient devices", () => {
  const calls: any[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  const recipients = [{ actor: { issuer: "i", subject: "s" }, deviceIds: ["d2", "d1", "d1"] }];
  const first = reconciler.reconcile({
    householdId: "h1",
    pendingReviews: [review],
    recipients,
    nowMs: 1_000,
  });
  const second = reconciler.reconcile({
    householdId: "h1",
    pendingReviews: [review],
    recipients,
    nowMs: 2_000,
  });
  assert.deepEqual(first, { intents: 2, devices: 2, skipped: 0 });
  assert.notEqual(calls[0].notificationId, calls[1].notificationId);
  assert.deepEqual(
    calls.map((call) => call.deviceIds),
    [["d1"], ["d2"], ["d1"], ["d2"]],
  );
  assert.equal(calls[0].title, "Paycheck review ready");
  assert.equal(calls[0].body.includes("100"), false);
  assert.match(calls[0].path, /^\/paycheck-reviews\?source=source-1$/);
});
test("skips recipients without active devices", () => {
  const calls: unknown[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  assert.deepEqual(
    reconciler.reconcile({
      householdId: "h1",
      pendingReviews: [review],
      recipients: [{ actor: { issuer: "i", subject: "s" }, deviceIds: [] }],
      nowMs: 1_000,
    }),
    { intents: 0, devices: 0, skipped: 1 },
  );
  assert.equal(calls.length, 0);
});

test("month-end intents are stable across reconciliation time and contain no amounts", () => {
  const calls: any[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  const input = {
    householdId: "h1",
    pendingReviews: [],
    pendingMonthEnd: "2026-09",
    recipients: [{ actor: { issuer: "i", subject: "s" }, deviceIds: ["d1"] }],
  };
  assert.deepEqual(reconciler.reconcile({ ...input, nowMs: 1_000 }), {
    intents: 1,
    devices: 1,
    skipped: 0,
  });
  assert.deepEqual(reconciler.reconcile({ ...input, nowMs: 2_000 }), {
    intents: 1,
    devices: 1,
    skipped: 0,
  });
  assert.equal(calls[0].notificationId, calls[1].notificationId);
  assert.match(calls[0].notificationId, /^month-end-review:[a-f0-9]{64}$/);
  assert.equal(calls[0].title, "Month-end review ready");
  assert.equal(calls[0].body, "Review your completed month.");
  assert.match(calls[0].path, /^\/month-end-reviews\?month=2026-09$/);
  assert.equal(`${calls[0].title} ${calls[0].body} ${calls[0].path}`.includes("100"), false);
});

test("month-end notification identifiers vary by month, device, and household", () => {
  const actor = { issuer: "i", subject: "s" };
  const base = pushMonthEndNotificationId("h1", "2026-09", actor, "d1");
  assert.notEqual(pushMonthEndNotificationId("h1", "2026-10", actor, "d1"), base);
  assert.notEqual(pushMonthEndNotificationId("h1", "2026-09", actor, "d2"), base);
  assert.notEqual(pushMonthEndNotificationId("h2", "2026-09", actor, "d1"), base);
});

test("rejects malformed month-end notification months before enqueue", () => {
  const calls: unknown[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  assert.throws(
    () =>
      reconciler.reconcile({
        householdId: "h1",
        pendingReviews: [],
        pendingMonthEnd: "2026-13",
        recipients: [{ actor: { issuer: "i", subject: "s" }, deviceIds: ["d1"] }],
        nowMs: 1_000,
      }),
    /Month is invalid/,
  );
  assert.equal(calls.length, 0);
});

test("investment review intents are stable, redacted, and point to the holding review", () => {
  const calls: any[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  const input = {
    householdId: "h1",
    pendingReviews: [],
    pendingInvestments: [{ ruleId: "rule / one", ruleRevision: 3, lotId: "lot & two", episode: 7 }],
    recipients: [{ actor: { issuer: "i", subject: "s" }, deviceIds: ["d1"] }],
  };
  reconciler.reconcile({ ...input, nowMs: 1_000 });
  reconciler.reconcile({ ...input, nowMs: 2_000 });
  assert.equal(calls[0].notificationId, calls[1].notificationId);
  assert.match(calls[0].notificationId, /^investment-review:[a-f0-9]{64}$/);
  assert.equal(calls[0].title, "Investment review ready");
  assert.equal(calls[0].body, "A saved investment condition is ready to review.");
  assert.equal(calls[0].path, "/investments?lot=lot%20%26%20two&rule=rule%20%2F%20one&signal=7");
  assert.doesNotMatch(
    `${calls[0].title} ${calls[0].body} ${calls[0].path}`,
    /amount|asset|100|MSFT/i,
  );
});

test("investment identifiers vary by rule revision and episode and validate positive safe integers", () => {
  const actor = { issuer: "i", subject: "s" };
  const base = pushInvestmentNotificationId("h1", "r1", 1, 1, actor, "d1");
  assert.equal(pushInvestmentNotificationId("h1", "r1", 1, 1, actor, "d1"), base);
  assert.notEqual(pushInvestmentNotificationId("h1", "r1", 2, 1, actor, "d1"), base);
  assert.notEqual(pushInvestmentNotificationId("h1", "r1", 1, 2, actor, "d1"), base);
  for (const bad of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    assert.throws(
      () => pushInvestmentNotificationId("h1", "r1", bad, 1, actor, "d1"),
      /Rule revision is invalid/,
    );
    assert.throws(
      () => pushInvestmentNotificationId("h1", "r1", 1, bad, actor, "d1"),
      /Episode is invalid/,
    );
  }
});

test("rejects invalid investment signal metadata before enqueue", () => {
  const calls: unknown[] = [];
  const reconciler = new PushReviewNotificationReconciler({
    enqueue(input) {
      calls.push(input);
    },
  });
  assert.throws(
    () =>
      reconciler.reconcile({
        householdId: "h1",
        pendingReviews: [],
        pendingInvestments: [{ ruleId: "r1", ruleRevision: 0, lotId: "l1", episode: 1 }],
        recipients: [{ actor: { issuer: "i", subject: "s" }, deviceIds: ["d1"] }],
        nowMs: 1,
      }),
    /Rule revision is invalid/,
  );
  assert.equal(calls.length, 0);
});
