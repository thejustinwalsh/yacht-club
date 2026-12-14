import assert from "node:assert/strict";
import test from "node:test";
import { projectOfflinePlan } from "../domain/src/offline-plan.ts";
import {
  decodeOfflineAuthorizedPlan,
  encodeOfflineAuthorizedPlan,
} from "./offline-authorized-plan-codec.ts";

const context = {
  format: 1 as const,
  snapshotId: "snapshot-1",
  householdBinding: "household-1",
  deviceId: "device-1",
  asOf: "2026-09-30T12:00:00.000Z",
  expiresAt: "2026-10-01T12:00:00.000Z",
  sourceRevision: "revision-1",
};
const bundle = {
  context,
  plan: projectOfflinePlan({
    setupRevision: 1,
    completedAt: "2026-09-30T12:00:00.000Z",
    source: { asOf: "2026-09-30" },
    preview: {
      status: "incomplete" as const,
      period: null,
      nextExpectedPaydayOn: null,
      reserved: null,
      safeToSpend: null,
    },
  }),
  authorization: { keyId: "owner-key", signature: "a".repeat(86) },
};

test("strictly round-trips an authorized plan bundle", () => {
  assert.deepEqual(decodeOfflineAuthorizedPlan(encodeOfflineAuthorizedPlan(bundle)), bundle);
});

test("rejects unexpected nested fields and malformed UTF-8", () => {
  assert.throws(
    () =>
      decodeOfflineAuthorizedPlan(
        new TextEncoder().encode(JSON.stringify({ ...bundle, extra: true })),
      ),
    /unexpected/,
  );
  assert.throws(() => decodeOfflineAuthorizedPlan(new Uint8Array([0xff])), /JSON/);
});
