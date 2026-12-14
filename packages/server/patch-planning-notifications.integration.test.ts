import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openStorage } from "../storage/index.ts";
import { createPushDeliveryService } from "./push-delivery.ts";
import { createPatchPlanningNotificationService } from "./patch-planning-notifications.ts";

const owner = { issuer: "https://access.synthetic.test", subject: "owner" };
const editor = { issuer: "https://access.synthetic.test", subject: "editor" };
const reader = { issuer: "https://access.synthetic.test", subject: "reader" };
const nowMs = Date.parse("2026-10-12T12:00:00.000Z");
const now = new Date(nowMs).toISOString();
const sourceRevisions = { goalPolicy: 1, householdStrategy: 2, setup: 3 };
const crypto = {
  seal: (value: object) => JSON.stringify(value),
  open: (value: string) => JSON.parse(value) as { endpoint: string; p256dh: string; auth: string },
};

function setup() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-planning-notification-"));
  const path = join(directory, "household.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "h1", name: "Synthetic household" });
  storage.bootstrapMembership({ householdId: "h1", ...owner, role: "owner", actor: owner });
  storage.bootstrapMembership({ householdId: "h1", ...editor, role: "editor", actor: owner });
  storage.bootstrapMembership({ householdId: "h1", ...reader, role: "read-only", actor: owner });
  const subscriptions = storage.pushSubscriptions(crypto);
  for (const [actor, deviceId] of [
    [owner, "owner-device"],
    [editor, "editor-device"],
    [reader, "reader-device"],
  ] as const) {
    subscriptions.register({
      householdId: "h1",
      actor,
      deviceId,
      endpoint: `https://push.synthetic.test/${deviceId}`,
      p256dh: Buffer.alloc(65, 1).toString("base64url"),
      auth: Buffer.alloc(16, 2).toString("base64url"),
      enabled: true,
      privacyMode: "minimal",
      requestId: `subscription-${deviceId}`,
      now,
    });
  }
  const proposals = storage.patchPlanning();
  proposals.createProposal({
    proposalId: "goal-proposal",
    requestId: "request-goal",
    householdId: "h1",
    proposer: reader,
    sessionId: "synthetic-session",
    sourceRevisions,
    action: {
      kind: "goal",
      operation: "create",
      resourceId: "goal-a",
      record: {
        id: "goal-a",
        label: "Synthetic reserve",
        target: { currency: "USD", minor: "10000" },
        targetOn: null,
        priority: 1,
        source: "household-proposal",
      },
    },
    createdAt: now,
  });
  proposals.createProposal({
    proposalId: "budget-proposal",
    requestId: "request-budget",
    householdId: "h1",
    proposer: reader,
    sessionId: "synthetic-session",
    sourceRevisions,
    action: {
      kind: "budget-category",
      operation: "create",
      resourceId: "category-a",
      record: {
        category: { id: "category-a", label: "Synthetic category" },
        allocation: {
          id: "allocation-a",
          label: "Synthetic allocation",
          target: { kind: "budget-category", id: "category-a" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "100" } },
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
          startsOn: "2026-10-12",
          endsOn: null,
        },
      },
    },
    createdAt: now,
  });
  return { directory, path, storage, proposals };
}

test("proposal review notifications use durable receipts, exact roles, stale checks, and fake transport", async () => {
  const f = setup();
  const database = new DatabaseSync(f.path);
  try {
    const deliveryStore = f.storage.pushDelivery(crypto);
    const notifications = createPatchPlanningNotificationService({
      proposals: f.proposals,
      recipients: f.storage,
      memberships: f.storage,
      canMutate: ({ role, resource }) =>
        role === "owner" || (role === "editor" && resource.kind !== "goal"),
      enqueue: (input) => deliveryStore.enqueue({ ...input, nowMs }),
      now: () => new Date(nowMs),
    });
    assert.deepEqual(await notifications.reconcile("h1"), { intents: 3, skipped: 0 });
    assert.deepEqual(await notifications.reconcile("h1"), { intents: 3, skipped: 0 });
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM push_notification_intents").get()?.count,
      3,
    );
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM push_notification_deliveries").get()?.count,
      3,
    );
    f.proposals.decideProposal({
      householdId: "h1",
      proposalId: "goal-proposal",
      requestId: "reject-goal",
      decision: "reject",
      reviewer: owner,
      decidedAt: new Date(nowMs + 1).toISOString(),
      expectedSourceRevisions: sourceRevisions,
    });
    const sent: unknown[] = [];
    const service = createPushDeliveryService({
      memberships: f.storage,
      store: {
        enqueue: deliveryStore.enqueue.bind(deliveryStore),
        claim: deliveryStore.claim.bind(deliveryStore),
        refreshClaim: deliveryStore.refreshClaim.bind(deliveryStore),
        finish: deliveryStore.finish.bind(deliveryStore),
        isCurrent: async (claim) =>
          f.storage.isPushReviewCurrent(claim, nowMs + 2) && (await notifications.isCurrent(claim)),
      },
      sender: {
        async send(_target, payload) {
          sent.push(payload);
          return { status: 201 };
        },
      },
      nowMs: () => nowMs + 2,
    });
    assert.deepEqual(await service.deliverPending(), {
      claimed: 3,
      succeeded: 2,
      retried: 0,
      disabled: 1,
    });
    assert.equal(sent.length, 2);
    assert.ok(sent.every((payload) => !JSON.stringify(payload).includes("Synthetic reserve")));
    assert.ok(sent.every((payload) => !JSON.stringify(payload).includes("Synthetic allocation")));
    assert.ok(
      sent.every((payload) => JSON.stringify(payload).includes("/plan-requests?proposal=")),
    );
    const states = database
      .prepare("SELECT state FROM push_notification_deliveries ORDER BY notification_id")
      .all()
      .map((row) => (row as { state: string }).state)
      .sort();
    assert.deepEqual(states, ["expired", "succeeded", "succeeded"]);
  } finally {
    database.close();
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
