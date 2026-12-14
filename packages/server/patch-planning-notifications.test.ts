import assert from "node:assert/strict";
import { test } from "node:test";
import type { PushDeliveryClaim } from "../storage/push-delivery.ts";
import type { PatchPlanningProposal } from "../storage/patch-planning.ts";
import {
  createPatchPlanningNotificationService,
  type PatchPlanningNotificationEnqueuer,
} from "./patch-planning-notifications.ts";

const owner = { issuer: "issuer", subject: "owner" };
const editor = { issuer: "issuer", subject: "editor" };
const reader = { issuer: "issuer", subject: "reader" };
const now = new Date("2026-10-12T12:00:00.000Z");

function proposal(
  id: string,
  kind: PatchPlanningProposal["action"]["kind"],
  resourceId: string,
  status: PatchPlanningProposal["status"] = "pending",
  expiresAt: string | null = null,
): PatchPlanningProposal {
  return {
    id,
    householdId: "h1",
    proposer: owner,
    sessionId: "session-private",
    action: {
      kind,
      operation: "update",
      resourceId,
      record: {} as PatchPlanningProposal["action"]["record"],
    },
    sourceRevisions: { goalPolicy: 1, householdStrategy: 2, setup: 3 },
    status,
    createdAt: now.toISOString(),
    expiresAt,
    decidedAt: status === "pending" ? undefined : now.toISOString(),
    ...(status === "pending" ? {} : { decidedBy: owner }),
  };
}

function fixture(items: readonly PatchPlanningProposal[]) {
  const members = [
    { identity: owner, role: "owner" as const, deviceIds: ["owner-phone"] },
    { identity: editor, role: "editor" as const, deviceIds: ["editor-phone"] },
    { identity: reader, role: "read-only" as const, deviceIds: ["reader-phone"] },
  ];
  const enqueued: Parameters<PatchPlanningNotificationEnqueuer>[0][] = [];
  const rights: string[] = [];
  const service = createPatchPlanningNotificationService({
    proposals: {
      listProposals: async (_householdId, status) => items.filter((item) => item.status === status),
      getProposal: async (householdId, proposalId) =>
        items.find((item) => item.householdId === householdId && item.id === proposalId) ?? null,
    },
    recipients: { listPatchPlanningReviewRecipients: async () => members },
    memberships: {
      getMembership: async ({ issuer, subject, householdId }) => {
        const member = members.find(
          (item) => item.identity.issuer === issuer && item.identity.subject === subject,
        );
        return member ? { householdId, role: member.role } : null;
      },
    },
    canMutate: ({ identity, householdId, role, resource, operation }) => {
      rights.push(
        `${identity.subject}:${householdId}:${role}:${resource.kind}:${resource.id}:${operation}`,
      );
      return identity.subject === "owner" || (role === "editor" && resource.kind !== "goal");
    },
    enqueue: (input) => {
      enqueued.push(input);
    },
    now: () => now,
  });
  return { service, enqueued, rights, members };
}

test("planning notifications use exact current rights and minimal proposal review hints", async () => {
  const f = fixture([
    proposal("goal-proposal", "goal", "goal-1"),
    proposal("budget-proposal", "budget-category", "category-1"),
    proposal("obligation-proposal", "obligation", "obligation-1"),
  ]);
  assert.deepEqual(await f.service.reconcile("h1"), { intents: 5, skipped: 0 });
  assert.deepEqual(
    f.enqueued.map((item) => `${item.notificationId.split(":")[0]}:${item.recipient.subject}`),
    [
      "patch-planning-review:owner",
      "patch-planning-review:owner",
      "patch-planning-review:editor",
      "patch-planning-review:owner",
      "patch-planning-review:editor",
    ],
  );
  assert.ok(f.enqueued.every((item) => item.title === "Household plan proposal ready"));
  assert.ok(f.enqueued.every((item) => item.body === "Review a proposed household plan change."));
  assert.ok(f.enqueued.every((item) => item.path.startsWith("/plan-requests?proposal=")));
  assert.ok(
    f.enqueued.every(
      (item) =>
        !JSON.stringify({
          notificationId: item.notificationId,
          title: item.title,
          body: item.body,
          path: item.path,
        }).includes("private") &&
        !JSON.stringify({
          notificationId: item.notificationId,
          title: item.title,
          body: item.body,
          path: item.path,
        }).includes("session-private"),
    ),
  );
  assert.ok(f.rights.some((entry) => entry.includes("editor:h1:editor:goal:goal-1:update")));
  assert.ok(
    f.rights.some((entry) => entry.includes("editor:h1:editor:budget-category:category-1:update")),
  );
});

test("reconciliation reuses permanent IDs and excludes decided or expired proposals", async () => {
  const f = fixture([
    proposal("pending", "budget-category", "category-1"),
    proposal("done", "budget-category", "category-2", "applied"),
    proposal("expired", "obligation", "obligation-1", "pending", "2026-10-12T11:59:59.000Z"),
  ]);
  assert.deepEqual(await f.service.reconcile("h1"), { intents: 2, skipped: 0 });
  const firstIds = f.enqueued.map((item) => item.notificationId);
  f.enqueued.length = 0;
  assert.deepEqual(await f.service.reconcile("h1"), { intents: 2, skipped: 0 });
  assert.deepEqual(
    f.enqueued.map((item) => item.notificationId),
    firstIds,
  );
});

test("delivery check retires a proposal when status, membership, or exact rights change", async () => {
  const pending = proposal("proposal-1", "goal", "goal-1");
  const f = fixture([pending]);
  await f.service.reconcile("h1");
  const intent = f.enqueued.find((item) => item.recipient.subject === "owner")!;
  const claim = {
    ...intent,
    deviceId: "owner-phone",
    leaseToken: "lease",
    leaseUntil: now.getTime() + 1000,
    attemptCount: 1,
    target: {
      householdId: "h1",
      deviceId: "owner-phone",
      enabled: true,
      privacyMode: "minimal",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      endpoint: "https://push.example/device",
      p256dh: "p",
      auth: "a",
    },
  } as PushDeliveryClaim;
  assert.equal(await f.service.isCurrent(claim), true);
  const revoked = createPatchPlanningNotificationService({
    proposals: {
      listProposals: async () => [pending],
      getProposal: async () => pending,
    },
    recipients: { listPatchPlanningReviewRecipients: async () => [] },
    memberships: { getMembership: async () => null },
    canMutate: () => true,
    enqueue: () => {},
    now: () => now,
  });
  assert.equal(await revoked.isCurrent(claim), false);
});

test("delivery check reevaluates rights and refuses a now-rejected proposal", async () => {
  const pending = proposal("proposal-2", "goal", "goal-2");
  const f = fixture([pending]);
  await f.service.reconcile("h1");
  const intent = f.enqueued[0]!;
  const claim = {
    ...intent,
    deviceId: "owner-phone",
    leaseToken: "lease",
    leaseUntil: now.getTime() + 1000,
    attemptCount: 1,
    target: {
      householdId: "h1",
      deviceId: "owner-phone",
      enabled: true,
      privacyMode: "minimal",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      endpoint: "https://push.example/device",
      p256dh: "p",
      auth: "a",
    },
  } as PushDeliveryClaim;
  const changed = createPatchPlanningNotificationService({
    proposals: {
      listProposals: async () => [],
      getProposal: async () => proposal("proposal-2", "goal", "goal-2", "rejected"),
    },
    recipients: { listPatchPlanningReviewRecipients: async () => [] },
    memberships: { getMembership: async () => ({ householdId: "h1", role: "owner" }) },
    canMutate: () => false,
    enqueue: () => {},
    now: () => now,
  });
  assert.equal(await changed.isCurrent(claim), false);
});
