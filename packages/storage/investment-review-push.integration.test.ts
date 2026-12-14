import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createPushDeliveryService } from "../server/push-delivery.ts";
import { join } from "node:path";
import { test } from "node:test";
import { openStorage } from "./index.ts";

const actor = { issuer: "synthetic-issuer", subject: "owner" };
const crypto = {
  seal: (value: object) => JSON.stringify(value),
  open: (value: string) => JSON.parse(value) as { endpoint: string; p256dh: string; auth: string },
};

test("investment review pushes persist by episode, stay household-scoped, and expire when evidence changes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-investment-push-"));
  const path = join(directory, "ledger.sqlite");
  let storage = openStorage({ path });
  const database = new DatabaseSync(path);
  const baseNow = Date.now();
  let freshnessNow = baseNow;
  let sends = 0;
  const sentPayloads: { notificationId: string; title: string; body: string; path: string }[] = [];
  try {
    for (const householdId of ["h1", "h2"]) {
      storage.createHousehold({ id: householdId, name: "Synthetic" });
      storage.bootstrapMembership({ householdId, ...actor, role: "owner", actor });
      storage.pushSubscriptions(crypto).register({
        householdId,
        actor,
        deviceId: "d1",
        endpoint: `https://fcm.googleapis.com/send/${householdId}`,
        p256dh: Buffer.alloc(65, 1).toString("base64url"),
        auth: Buffer.alloc(16, 2).toString("base64url"),
        enabled: true,
        privacyMode: "minimal",
        requestId: `sub-${householdId}`,
        now: new Date(baseNow).toISOString(),
      });
    }

    storage.saveInvestmentLot({
      householdId: "h1",
      actor,
      lot: {
        id: "lot-synthetic",
        assetId: "SYNTH",
        acquiredOn: "2025-01-01",
        quantity: { atoms: "1000", scale: 2 },
        costBasis: { currency: "USD", minor: "20000" },
      },
    });
    const rule = {
      id: "rule-synthetic",
      lotId: "lot-synthetic",
      kind: "price-above" as const,
      threshold: { currency: "USD", minorAtoms: "24000", scale: 2 },
      sellFractionBps: 2500,
    };
    storage.saveSellRule({ householdId: "h1", rule, expectedRevision: 0, actor });

    const appendQuote = (id: string, price: string, observedAt: number) =>
      storage.appendInvestmentQuote({
        householdId: "h1",
        id,
        actor,
        quote: {
          assetId: "SYNTH",
          unitPrice: { currency: "USD", minorAtoms: price, scale: 2 },
          observedAt: new Date(observedAt).toISOString(),
          source: "synthetic-observation",
          delayed: true,
        },
      });
    appendQuote("quote-met-1", "25000", baseNow - 1000);
    assert.equal(storage.reconcileInvestmentReviews(baseNow), 1);
    assert.deepEqual(storage.reconcilePushReviews(crypto, baseNow), {
      intents: 1,
      devices: 1,
      skipped: 0,
    });
    storage.close();
    storage = openStorage({ path });
    assert.deepEqual(storage.reconcilePushReviews(crypto, baseNow + 1000), {
      intents: 1,
      devices: 1,
      skipped: 0,
    });
    const firstRows = database
      .prepare(
        "SELECT notification_id,path FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%' ORDER BY notification_id",
      )
      .all() as { notification_id: string; path: string }[];
    assert.equal(firstRows.length, 1);
    assert.equal(firstRows[0]?.path, "/investments?lot=lot-synthetic&rule=rule-synthetic&signal=1");
    const firstId = firstRows[0]!.notification_id;

    const delivery = storage.pushDelivery(crypto);
    let nextClaimEvidence: (() => void) | null = null;
    const service = createPushDeliveryService({
      memberships: storage,
      store: {
        enqueue: delivery.enqueue.bind(delivery),
        claim(nowMs, limit) {
          const claims = delivery.claim(nowMs, limit);
          nextClaimEvidence?.();
          nextClaimEvidence = null;
          return claims;
        },
        refreshClaim: delivery.refreshClaim.bind(delivery),
        finish: delivery.finish.bind(delivery),
        isCurrent: (claim) => storage.isPushReviewCurrent(claim, freshnessNow),
      },
      sender: {
        async send(_target, payload) {
          sends++;
          sentPayloads.push(payload);
          return { status: 201 };
        },
      },
      nowMs: () => freshnessNow,
    });

    // A fresh below-threshold quote arrives after the row is leased but before
    // the delivery service evaluates whether it is still current.
    freshnessNow = baseNow + 2000;
    nextClaimEvidence = () => appendQuote("quote-not-met-1", "23000", freshnessNow - 500);
    const notMetResult = await service.deliverPending();
    assert.equal(sends, 0);
    assert.equal(notMetResult.disabled, 1);
    assert.equal(
      database
        .prepare("SELECT state FROM push_notification_deliveries WHERE notification_id=?")
        .get(firstId)?.state,
      "expired",
    );

    appendQuote("quote-met-2", "25000", freshnessNow + 100);
    freshnessNow += 200;
    assert.equal(storage.reconcilePushReviews(crypto, freshnessNow).intents, 1);
    const afterReentry = database
      .prepare(
        "SELECT notification_id FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%' ORDER BY notification_id",
      )
      .all() as { notification_id: string }[];
    assert.equal(afterReentry.length, 2);
    assert.notEqual(
      afterReentry.find((row) => row.notification_id !== firstId)?.notification_id,
      firstId,
    );

    // An expired quote also disables a leased notification before transport.
    const secondId = afterReentry.find((row) => row.notification_id !== firstId)!.notification_id;
    freshnessNow = baseNow + 1_000_000;
    nextClaimEvidence = () => appendQuote("quote-stale", "25000", freshnessNow - 901_000);
    const staleResult = await service.deliverPending();
    assert.equal(sends, 0);
    assert.equal(staleResult.disabled, 1);
    assert.equal(
      database
        .prepare("SELECT state FROM push_notification_deliveries WHERE notification_id=?")
        .get(secondId)?.state,
      "expired",
    );

    // Fresh met evidence re-enters after stale evidence; a decision against
    // this exact rule revision and quote makes the new pending claim obsolete.
    appendQuote("quote-not-met-2", "23000", freshnessNow + 100);
    freshnessNow += 200;
    storage.reconcilePushReviews(crypto, freshnessNow);
    appendQuote("quote-met-3", "25000", freshnessNow + 100);
    freshnessNow += 200;
    const idsBeforeThirdEpisode = new Set(
      (
        database
          .prepare(
            "SELECT notification_id FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%'",
          )
          .all() as { notification_id: string }[]
      ).map((row) => row.notification_id),
    );
    storage.reconcilePushReviews(crypto, freshnessNow);
    const thirdId = (
      database
        .prepare(
          "SELECT notification_id FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%'",
        )
        .all() as { notification_id: string }[]
    )
      .map((row) => row.notification_id)
      .find((notificationId) => !idsBeforeThirdEpisode.has(notificationId));
    assert.ok(thirdId);
    nextClaimEvidence = () => {
      storage.recordInvestmentDecision({
        householdId: "h1",
        requestId: "decision-current-quote",
        id: "decision-current-quote",
        ruleId: "rule-synthetic",
        expectedRuleRevision: 1,
        quoteId: "quote-met-3",
        choice: "keep",
        note: "Synthetic decision.",
        actor,
        maxQuoteAgeSeconds: 900,
        clock: () => new Date(freshnessNow).toISOString(),
      });
    };
    const decisionResult = await service.deliverPending();
    assert.equal(sends, 0);
    assert.equal(decisionResult.disabled, 1);
    assert.equal(
      database
        .prepare("SELECT state FROM push_notification_deliveries WHERE notification_id=?")
        .get(thirdId)?.state,
      "expired",
    );

    // Re-enter once more, lease that intent, then revise the rule. The old
    // claim must fail freshness even though the revised condition still holds.
    appendQuote("quote-not-met-3", "23000", freshnessNow + 100);
    freshnessNow += 200;
    storage.reconcilePushReviews(crypto, freshnessNow);
    appendQuote("quote-met-4", "25000", freshnessNow + 100);
    freshnessNow += 200;
    storage.reconcilePushReviews(crypto, freshnessNow);
    const oldClaim = storage.pushDelivery(crypto).claim(freshnessNow, 20)[0];
    assert.ok(oldClaim);
    storage.saveSellRule({
      householdId: "h1",
      rule: { ...rule, threshold: { currency: "USD", minorAtoms: "24500", scale: 2 } },
      expectedRevision: 1,
      actor,
    });
    assert.equal(storage.isPushReviewCurrent(oldClaim!, freshnessNow), false);
    assert.equal(sends, 0);

    // The revised rule creates a fresh current intent that can reach the fake
    // sender once. Reconciliation and reopen must not replay the completed send.
    delivery.finish({
      householdId: oldClaim!.householdId,
      notificationId: oldClaim!.notificationId,
      deviceId: oldClaim!.deviceId,
      leaseToken: oldClaim!.leaseToken,
      outcome: "expired",
      nowMs: freshnessNow,
    });
    assert.equal(storage.reconcilePushReviews(crypto, freshnessNow).intents, 1);
    const currentId = (
      database
        .prepare(
          "SELECT notification_id FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%' AND household_id='h1' ORDER BY created_at DESC LIMIT 1",
        )
        .get() as { notification_id: string }
    ).notification_id;
    const currentDelivery = storage.pushDelivery(crypto);
    const currentService = createPushDeliveryService({
      memberships: storage,
      store: {
        enqueue: currentDelivery.enqueue.bind(currentDelivery),
        claim: currentDelivery.claim.bind(currentDelivery),
        refreshClaim: currentDelivery.refreshClaim.bind(currentDelivery),
        finish: currentDelivery.finish.bind(currentDelivery),
        isCurrent: (claim) => storage.isPushReviewCurrent(claim, freshnessNow),
      },
      sender: {
        async send(_target, payload) {
          sends++;
          sentPayloads.push(payload);
          return { status: 201 };
        },
      },
      nowMs: () => freshnessNow,
    });
    const successful = await currentService.deliverPending();
    assert.equal(successful.succeeded, 1);
    assert.equal(sends, 1);
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0]?.notificationId, currentId);
    assert.equal(sentPayloads[0]?.title, "Yacht Club review");
    assert.equal(sentPayloads[0]?.body, "A household review is ready.");
    assert.equal(
      sentPayloads[0]?.path,
      "/investments?lot=lot-synthetic&rule=rule-synthetic&signal=5",
    );
    assert.doesNotMatch(JSON.stringify(sentPayloads[0]), /"assetId"|25000|20000|USD/);

    storage.close();
    storage = openStorage({ path });
    assert.equal(storage.reconcilePushReviews(crypto, freshnessNow).intents, 1);
    const reopenedDelivery = storage.pushDelivery(crypto);
    const reopenedService = createPushDeliveryService({
      memberships: storage,
      store: {
        enqueue: reopenedDelivery.enqueue.bind(reopenedDelivery),
        claim: reopenedDelivery.claim.bind(reopenedDelivery),
        refreshClaim: reopenedDelivery.refreshClaim.bind(reopenedDelivery),
        finish: reopenedDelivery.finish.bind(reopenedDelivery),
        isCurrent: (claim) => storage.isPushReviewCurrent(claim, freshnessNow),
      },
      sender: {
        async send(_target, payload) {
          sends++;
          sentPayloads.push(payload);
          return { status: 201 };
        },
      },
      nowMs: () => freshnessNow,
    });
    assert.equal((await reopenedService.deliverPending()).claimed, 0);
    assert.equal(sends, 1);

    const allInvestmentRows = database
      .prepare(
        "SELECT household_id,notification_id FROM push_notification_intents WHERE notification_id LIKE 'investment-review:%'",
      )
      .all() as { household_id: string; notification_id: string }[];
    assert.ok(allInvestmentRows.length >= 4);
    assert.ok(allInvestmentRows.every((row) => row.household_id === "h1"));
    assert.equal(
      allInvestmentRows.some((row) => row.notification_id.includes("SYNTH")),
      false,
    );
    assert.equal(
      database
        .prepare("SELECT count(*) AS count FROM push_notification_intents WHERE household_id='h2'")
        .get()?.count,
      0,
    );
  } finally {
    database.close();
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
