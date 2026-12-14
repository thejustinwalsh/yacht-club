import assert from "node:assert/strict";
import test from "node:test";
import { projectOfflinePlan, type OfflinePlanProjection } from "../domain/src/offline-plan.ts";
import { signOfflineAuthorization, type OfflineAuthorizedPlan } from "./offline-authorization.ts";
import { encodeOfflineAuthorizedPlan } from "./offline-authorized-plan-codec.ts";
import { sealOfflineEnvelope, type OfflineEnvelopeContext } from "./offline-envelope.ts";
import {
  enrollOfflineKey,
  type OfflineKeyWrapContext,
  type WrappedOfflineKey,
} from "./offline-key-wrap.ts";
import { OfflinePlanSession, OfflinePlanSessionError } from "./offline-plan-session.ts";

const keyContext: OfflineKeyWrapContext = {
  householdBinding: "household-binding-1",
  deviceId: "device-1",
  keyVersion: 1,
  keyMethod: "recovery",
};
const envelopeContext: OfflineEnvelopeContext = {
  format: 1,
  snapshotId: "snapshot-1",
  householdBinding: keyContext.householdBinding,
  deviceId: keyContext.deviceId,
  asOf: "2026-09-30T12:00:00.000Z",
  expiresAt: "2026-10-01T12:00:00.000Z",
  sourceRevision: "revision-1",
};
const material = new Uint8Array(32).fill(7);
const unlockedAt = new Date("2026-09-30T12:02:00Z");
const projection: OfflinePlanProjection = projectOfflinePlan({
  setupRevision: 4,
  completedAt: "2026-09-30T12:00:00.000Z",
  source: { asOf: "2026-09-29" },
  preview: {
    status: "estimated",
    period: { startsOn: "2026-09-29", endsOn: "2026-10-08" },
    nextExpectedPaydayOn: "2026-10-09",
    reserved: { currency: "USD", minor: "12500" },
    safeToSpend: { currency: "USD", minor: "-125" },
  },
});

async function fixture() {
  const enrolled = await enrollOfflineKey(material, keyContext);
  const signing = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
    "verify",
  ]);
  const authorization = await signOfflineAuthorization(
    envelopeContext,
    projection,
    "owner-key",
    signing.privateKey,
  );
  const bundle: OfflineAuthorizedPlan = {
    context: envelopeContext,
    plan: projection,
    authorization: { keyId: "owner-key", signature: authorization },
  };
  const envelope = await sealOfflineEnvelope(
    encodeOfflineAuthorizedPlan(bundle),
    enrolled.key,
    envelopeContext,
    new Date("2026-09-30T12:01:00Z"),
  );
  return {
    wrappedKey: enrolled.wrapped,
    envelope,
    authorizationPublicKey: signing.publicKey,
    key: enrolled.key,
    bundle,
  };
}

test("unlocks an envelope, expires on read, and returns defensive copies", async () => {
  let now = new Date(unlockedAt);
  const prepared = await fixture();
  const session = new OfflinePlanSession({
    keyContext,
    envelopeContext,
    authorizationPublicKey: prepared.authorizationPublicKey,
    now: () => now,
  });
  const value = await session.unlock({ ...prepared, unlockMaterial: material });
  Object.assign(value.preview.safeToSpend!, { minor: "999" });
  assert.equal(session.read()?.preview.safeToSpend?.minor, "-125");
  now = new Date("2026-10-01T12:00:00Z");
  assert.equal(session.read(), null);
});

test("lock invalidates an unlock that is still in flight", async () => {
  const prepared = await fixture();
  const session = new OfflinePlanSession({
    keyContext,
    envelopeContext,
    authorizationPublicKey: prepared.authorizationPublicKey,
    now: () => unlockedAt,
  });
  const pending = session.unlock({ ...prepared, unlockMaterial: material });
  session.lock();
  await assert.rejects(pending, OfflinePlanSessionError);
  assert.equal(session.read(), null);
});

test("a superseded failed unlock cannot clear a newer successful state", async () => {
  const prepared = await fixture();
  const session = new OfflinePlanSession({
    keyContext,
    envelopeContext,
    authorizationPublicKey: prepared.authorizationPublicKey,
    now: () => unlockedAt,
  });
  const valid = prepared;
  const failed = session.unlock({ ...valid, unlockMaterial: new Uint8Array(32).fill(8) });
  const successful = session.unlock({ ...valid, unlockMaterial: material });
  await assert.rejects(failed);
  await successful;
  assert.equal(session.read()?.setupRevision, 4);
});

test("requires independently supplied contexts to share household and device binding", async () => {
  assert.throws(
    () =>
      new OfflinePlanSession({
        keyContext,
        envelopeContext: { ...envelopeContext, deviceId: "another-device" },
        authorizationPublicKey: {} as CryptoKey,
      }),
    /bindings/,
  );
  const valid = await fixture();
  const session = new OfflinePlanSession({
    keyContext,
    envelopeContext,
    authorizationPublicKey: valid.authorizationPublicKey,
    now: () => unlockedAt,
  });
  const mismatched = {
    ...valid,
    wrappedKey: {
      ...valid.wrappedKey,
      context: { ...valid.wrappedKey.context, deviceId: "another-device" },
    } as WrappedOfflineKey,
  };
  await assert.rejects(
    session.unlock({ ...mismatched, unlockMaterial: material }),
    OfflinePlanSessionError,
  );
});

test("rejects a signed-body tamper even when the envelope is re-sealed", async () => {
  const valid = await fixture();
  const tampered: OfflineAuthorizedPlan = {
    ...valid.bundle,
    plan: { ...valid.bundle.plan, setupRevision: 99 },
  };
  const tamperedEnvelope = await sealOfflineEnvelope(
    encodeOfflineAuthorizedPlan(tampered),
    valid.key,
    envelopeContext,
    new Date("2026-09-30T12:01:00Z"),
  );
  const session = new OfflinePlanSession({
    keyContext,
    envelopeContext,
    authorizationPublicKey: valid.authorizationPublicKey,
    now: () => unlockedAt,
  });
  await assert.rejects(
    session.unlock({ ...valid, envelope: tamperedEnvelope, unlockMaterial: material }),
  );
});
