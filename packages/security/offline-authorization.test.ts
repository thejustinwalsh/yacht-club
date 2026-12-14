import assert from "node:assert/strict";
import test from "node:test";
import {
  signOfflineAuthorization,
  verifyOfflineAuthorization,
  type OfflineAuthorizedPlan,
} from "./offline-authorization.ts";

const context = {
  format: 1 as const,
  snapshotId: "synthetic-snapshot",
  householdBinding: "opaque-binding",
  deviceId: "synthetic-device",
  asOf: "2026-09-30T00:00:00Z",
  expiresAt: "2026-10-01T00:00:00Z",
  sourceRevision: "4",
};
const plan = {
  setupRevision: 4,
  completedAt: context.asOf,
  source: { asOf: "2026-09-30" },
  preview: {
    status: "estimated" as const,
    period: null,
    nextExpectedPaydayOn: null,
    reserved: null,
    safeToSpend: { currency: "USD", minor: "-125" },
  },
};
const now = new Date("2026-09-30T12:00:00Z");
const keys = () =>
  crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);

test("server signature verifies with independent key and binds plan, expiry and key ID", async () => {
  const key = await keys();
  const bundle: OfflineAuthorizedPlan = {
    context,
    plan,
    authorization: {
      keyId: "key-1",
      signature: await signOfflineAuthorization(context, plan, "key-1", key.privateKey),
    },
  };
  assert.deepEqual(await verifyOfflineAuthorization(bundle, key.publicKey, context, now), plan);
  await assert.rejects(
    verifyOfflineAuthorization(bundle, (await keys()).publicKey, context, now),
    /signature/,
  );
  await assert.rejects(
    verifyOfflineAuthorization(
      { ...bundle, plan: { ...plan, setupRevision: 5 } },
      key.publicKey,
      context,
      now,
    ),
    /signature/,
  );
  await assert.rejects(
    verifyOfflineAuthorization(
      { ...bundle, authorization: { ...bundle.authorization, keyId: "key-2" } },
      key.publicKey,
      context,
      now,
    ),
    /signature/,
  );
  const changed = { ...context, expiresAt: "2026-09-30T23:00:00Z" };
  await assert.rejects(
    verifyOfflineAuthorization({ ...bundle, context: changed }, key.publicKey, changed, now),
    /signature/,
  );
  await assert.rejects(
    verifyOfflineAuthorization(bundle, key.publicKey, context, new Date(context.expiresAt)),
    /expired/,
  );
});

test("verification owns its result while crypto is pending and rejects extra fields", async () => {
  const key = await keys();
  const mutable = structuredClone(plan);
  const bundle = {
    context,
    plan: mutable,
    authorization: {
      keyId: "key-1",
      signature: await signOfflineAuthorization(context, mutable, "key-1", key.privateKey),
    },
  };
  const pending = verifyOfflineAuthorization(bundle, key.publicKey, context, now);
  mutable.preview.safeToSpend.minor = "999";
  assert.equal((await pending).preview.safeToSpend?.minor, "-125");
  await assert.rejects(
    signOfflineAuthorization(
      context,
      { ...plan, secret: "not-allowed" } as typeof plan,
      "key-1",
      key.privateKey,
    ),
    /unexpected/,
  );
});
