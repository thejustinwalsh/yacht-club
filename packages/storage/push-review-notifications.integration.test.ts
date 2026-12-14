import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createPushDeliveryService } from "../server/push-delivery.ts";
import { join } from "node:path";
import { test } from "node:test";
import { openStorage, type StorageDatabase } from "./index.ts";

const actor = { issuer: "issuer", subject: "owner" };
const crypto = {
  seal: (value: object) => JSON.stringify(value),
  open: (value: string) => JSON.parse(value) as { endpoint: string; p256dh: string; auth: string },
};
function setup() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-push-"));
  const path = join(directory, "ledger.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "h1", name: "Synthetic" });
  storage.bootstrapMembership({
    householdId: "h1",
    issuer: actor.issuer,
    subject: actor.subject,
    role: "owner",
    actor,
  });
  storage
    .forHousehold("h1")
    .createAccount({ id: "a1", name: "Checking", kind: "asset", currency: "USD", actor });
  storage.importLedger({
    householdId: "h1",
    actor,
    requestId: "import-1",
    transactions: [
      {
        sourceId: "paycheck-source",
        accountId: "a1",
        postedAt: "2026-09-30",
        amount: { currency: "USD", minor: "100" },
        status: "posted",
        classification: "paycheck",
      },
    ],
    pairs: [],
  });
  storage.pushSubscriptions(crypto).register({
    householdId: "h1",
    actor,
    deviceId: "d1",
    endpoint: "https://fcm.googleapis.com/send/x",
    p256dh: Buffer.alloc(65, 1).toString("base64url"),
    auth: Buffer.alloc(16, 2).toString("base64url"),
    enabled: true,
    privacyMode: "minimal",
    requestId: "sub-1",
    now: "2026-09-30T00:00:00.000Z",
  });
  return { path, storage, directory };
}

test("reconciliation deduplicates across reopen and suppresses a completed review before send", async () => {
  const f = setup();
  let storage = f.storage;
  const database = new DatabaseSync(f.path);
  try {
    storage.reconcilePushReviews(crypto, 1000);
    storage.close();
    storage = openStorage({ path: f.path });
    storage.reconcilePushReviews(crypto, 2000);
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM push_notification_intents").get()?.count,
      1,
    );
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM push_notification_deliveries").get()?.count,
      1,
    );
    database.exec(
      "UPDATE paycheck_review_inbox SET status='reviewed' WHERE household_id='h1' AND source_id='paycheck-source'",
    );
    const delivery = storage.pushDelivery(crypto);
    let sends = 0;
    const service = createPushDeliveryService({
      memberships: storage,
      store: {
        enqueue: delivery.enqueue.bind(delivery),
        claim: delivery.claim.bind(delivery),
        refreshClaim: delivery.refreshClaim.bind(delivery),
        finish: delivery.finish.bind(delivery),
        isCurrent: storage.isPushReviewCurrent.bind(storage),
      },
      sender: {
        async send() {
          sends++;
          return { status: 201 };
        },
      },
      nowMs: () => 3000,
    });
    const result = await service.deliverPending();
    assert.equal(sends, 0);
    assert.equal(result.disabled, 1);
    assert.equal(
      database.prepare("SELECT state FROM push_notification_deliveries").get()?.state,
      "expired",
    );
  } finally {
    database.close();
    storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("reconciliation excludes disabled subscriptions and removed memberships", () => {
  const f = setup();
  const database = new DatabaseSync(f.path);
  try {
    database.exec("UPDATE push_subscriptions SET enabled=0");
    assert.equal(f.storage.reconcilePushReviews(crypto, 1000).intents, 0);
    database.exec("UPDATE push_subscriptions SET enabled=1; DELETE FROM household_memberships");
    assert.equal(f.storage.reconcilePushReviews(crypto, 2000).intents, 0);
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM push_notification_intents").get()?.count,
      0,
    );
  } finally {
    database.close();
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

async function staleAfterSend(senderResult: "return" | "throw") {
  const f = setup();
  const database = new DatabaseSync(f.path);
  try {
    f.storage.reconcilePushReviews(crypto, 1000);
    const delivery = f.storage.pushDelivery(crypto);
    let sends = 0;
    const service = createPushDeliveryService({
      memberships: f.storage,
      store: {
        enqueue: delivery.enqueue.bind(delivery),
        claim: delivery.claim.bind(delivery),
        refreshClaim: delivery.refreshClaim.bind(delivery),
        finish: delivery.finish.bind(delivery),
        isCurrent: f.storage.isPushReviewCurrent.bind(f.storage),
      },
      sender: {
        async send() {
          sends++;
          database.exec(
            "UPDATE paycheck_review_inbox SET status='reviewed' WHERE household_id='h1' AND source_id='paycheck-source'",
          );
          if (senderResult === "throw") throw new Error("synthetic transport failure");
          return { status: 201 };
        },
      },
      nowMs: () => 2000,
    });
    const result = await service.deliverPending();
    assert.equal(sends, 1);
    assert.deepEqual(result, { claimed: 1, succeeded: 0, retried: 0, disabled: 1 });
    assert.equal(
      database.prepare("SELECT state FROM push_notification_deliveries").get()?.state,
      "expired",
    );
  } finally {
    database.close();
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
}

test("suppresses stale review success after a provider response", async () => {
  await staleAfterSend("return");
});

test("suppresses stale review retry after a provider transport error", async () => {
  await staleAfterSend("throw");
});

test("monthly reminders use household-local months, survive reopen, and retire when saved", async () => {
  const f = setup();
  let storage = f.storage;
  const database = new DatabaseSync(f.path);
  const nowMs = Date.parse("2026-10-01T01:00:00Z");
  try {
    configureMonthlyHousehold(storage);
    storage.reconcilePushReviews(crypto, nowMs);
    storage.close();
    storage = openStorage({ path: f.path });
    storage.reconcilePushReviews(crypto, nowMs + 1000);
    const rows = database
      .prepare(
        "SELECT notification_id,path,title,body FROM push_notification_intents WHERE notification_id LIKE 'month-end-review:%'",
      )
      .all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].path, "/month-end-reviews?month=2026-08");
    assert.ok(!String(rows[0].body).includes("USD"));
    const delivery = storage.pushDelivery(crypto);
    const ref = { sourceId: "synthetic", revision: 1, provenance: "owner-reconciled:synthetic" };
    const zero = { currency: "USD", minor: "0" };
    storage.monthEndReviews().save({
      householdId: "h1",
      requestId: "august-reviewed",
      expectedRevision: 0,
      actor: { ...actor, role: "owner" },
      review: {
        reviewId: "august",
        goals: [],
        evidence: {
          status: "verified",
          month: "2026-08",
          closingOn: "2026-08-31",
          closingCash: zero,
          closingCashSource: "owner-reconciled:synthetic",
          obligations: zero,
          obligationsSource: "owner-reconciled:synthetic",
          requiredReserveBalance: zero,
          reserveSource: "synthetic",
          existingEarmarks: zero,
          earmarksSource: "owner-reconciled:synthetic",
          references: { cashAccounts: ref, obligations: ref, reserves: ref, earmarks: ref },
          coverage: {
            cashAccounts: "complete",
            obligations: "complete",
            reserves: "complete",
            earmarks: "complete",
          },
          reconciliationFlags: [],
        },
      },
    });
    let monthlySends = 0;
    const service = createPushDeliveryService({
      memberships: storage,
      store: {
        enqueue: delivery.enqueue.bind(delivery),
        claim: delivery.claim.bind(delivery),
        refreshClaim: delivery.refreshClaim.bind(delivery),
        finish: delivery.finish.bind(delivery),
        isCurrent: (claim) => storage.isPushReviewCurrent(claim, nowMs + 2000),
      },
      sender: {
        async send(_target, input) {
          if (input.notificationId.startsWith("month-end-review:")) monthlySends++;
          return { status: 201 };
        },
      },
      nowMs: () => nowMs + 2000,
    });
    await service.deliverPending();
    assert.equal(monthlySends, 0);
    assert.equal(
      database
        .prepare(
          "SELECT state FROM push_notification_deliveries WHERE notification_id LIKE 'month-end-review:%'",
        )
        .get()?.state,
      "expired",
    );
    storage.reconcilePushReviews(crypto, nowMs + 3000);
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM push_notification_intents WHERE notification_id LIKE 'month-end-review:%'",
        )
        .get()?.count,
      1,
    );
  } finally {
    database.close();
    storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

function configureMonthlyHousehold(storage: StorageDatabase) {
  const draft = storage.saveSetupDraft({
    householdId: "h1",
    expectedRevision: 0,
    actor,
    draft: {
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "known", value: "America/Los_Angeles" },
      asOfOn: { status: "known", value: "2026-08-01" },
      availableFunds: { status: "known", value: { currency: "USD", minor: "0" } },
      incomeSources: {
        status: "known",
        value: [
          {
            id: "pay",
            label: "Synthetic pay",
            schedule: { kind: "fortnightly", anchorOn: "2026-08-01" },
            pay: {
              mode: "net",
              takeHome: { status: "known", value: { currency: "USD", minor: "10000" } },
            },
          },
        ],
      },
      obligations: { status: "known", value: [] },
      emptyObligationsAcknowledged: true,
    },
  });
  storage.completeSetup({ householdId: "h1", expectedRevision: draft.revision, actor });
}

test("pending monthly reminder sends redacted hint once and does not replay after reopen", async () => {
  const f = setup();
  let storage = f.storage;
  const nowMs = Date.parse("2026-10-01T01:00:00Z");
  try {
    configureMonthlyHousehold(storage);
    let monthlySends = 0;
    const send = async () => {
      storage.reconcilePushReviews(crypto, nowMs);
      const delivery = storage.pushDelivery(crypto);
      const service = createPushDeliveryService({
        memberships: storage,
        store: {
          enqueue: delivery.enqueue.bind(delivery),
          claim: delivery.claim.bind(delivery),
          refreshClaim: delivery.refreshClaim.bind(delivery),
          finish: delivery.finish.bind(delivery),
          isCurrent: (claim) => storage.isPushReviewCurrent(claim, nowMs),
        },
        sender: {
          async send(_target, payload) {
            if (payload.notificationId.startsWith("month-end-review:")) {
              monthlySends++;
              assert.equal(payload.path, "/month-end-reviews?month=2026-08");
              assert.equal(payload.body, "A household review is ready.");
            }
            return { status: 201 };
          },
        },
        nowMs: () => nowMs,
      });
      await service.deliverPending();
    };
    await send();
    assert.equal(monthlySends, 1);
    storage.close();
    storage = openStorage({ path: f.path });
    await send();
    assert.equal(monthlySends, 1);
  } finally {
    storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
