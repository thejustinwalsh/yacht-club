import assert from "node:assert/strict";
import test from "node:test";
import { projectOfflinePlan } from "../../domain/src/offline-plan.ts";
import {
  signOfflineAuthorization,
  type OfflineAuthorizedPlan,
} from "../../security/offline-authorization.ts";
import type {
  OfflineDeviceRecord,
  OfflinePlanDeviceRepository,
} from "../src/offline-plan-controller.ts";
import {
  OfflinePlanController,
  OfflinePlanControllerError,
} from "../src/offline-plan-controller.ts";

const householdBinding = "synthetic-household-binding";
const deviceId = "ABCDEFGHIJKLMNOPQRSTUV";
const now = new Date("2026-09-30T12:00:00.000Z");
const context = {
  format: 1 as const,
  snapshotId: "snapshot-1",
  householdBinding,
  deviceId,
  asOf: "2026-09-30T11:00:00.000Z",
  expiresAt: "2026-09-30T13:00:00.000Z",
  sourceRevision: "revision-1",
};
const plan = projectOfflinePlan({
  setupRevision: 1,
  completedAt: "2026-09-30T11:00:00.000Z",
  source: { asOf: "2026-09-30" },
  preview: {
    status: "ready",
    period: { startsOn: "2026-09-30", endsOn: "2026-10-13" },
    nextExpectedPaydayOn: "2026-10-01",
    reserved: { currency: "USD", minor: "100" },
    safeToSpend: { currency: "USD", minor: "900" },
  },
});

function repository() {
  let record: OfflineDeviceRecord | null = null;
  let savedExpected: string | null | undefined;
  let failSave: Error | null = null;
  return {
    repo: {
      async saveDevice(value: OfflineDeviceRecord, expected: string | null) {
        if (failSave) throw failSave;
        savedExpected = expected;
        record = value;
      },
      async getDevice() {
        return record;
      },
      async deleteDevice() {
        record = null;
      },
    } satisfies OfflinePlanDeviceRepository,
    get record() {
      return record;
    },
    get savedExpected() {
      return savedExpected;
    },
    set failSave(value: Error | null) {
      failSave = value;
    },
  };
}

async function fixture() {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
    "verify",
  ]);
  const keyId = "synthetic-owner-key";
  const signature = await signOfflineAuthorization(context, plan, keyId, keyPair.privateKey);
  const snapshot: OfflineAuthorizedPlan = {
    context,
    plan,
    authorization: { keyId, signature },
  };
  return {
    snapshot,
    verificationKey: {
      keyId,
      publicKey: await crypto.subtle.exportKey("jwk", keyPair.publicKey),
    },
  };
}

function controller(repo: OfflinePlanDeviceRepository) {
  return new OfflinePlanController({
    householdBinding,
    deviceId,
    repository: repo,
    now: () => new Date(now),
  });
}

test("enrolls with real signatures, saves, and a new controller unlocks", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  const first = controller(storage.repo);
  await first.enroll({
    ...fixtureData,
    unlockMaterial: new Uint8Array(32).fill(7),
    keyMethod: "recovery",
    expectedSnapshotId: null,
  });
  assert.equal(storage.savedExpected, null);
  const second = controller(storage.repo);
  const unlocked = await second.unlock(new Uint8Array(32).fill(7));
  assert.equal(unlocked?.setupRevision, 1);
  assert.equal(second.read()?.preview.safeToSpend?.minor, "900");
});

test("rejects a tampered signed plan before repository save", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  await assert.rejects(
    controller(storage.repo).enroll({
      ...fixtureData,
      snapshot: {
        ...fixtureData.snapshot,
        plan: { ...fixtureData.snapshot.plan, setupRevision: 2 },
      },
      unlockMaterial: new Uint8Array(32).fill(7),
      keyMethod: "recovery",
      expectedSnapshotId: null,
    }),
  );
  assert.equal(storage.record, null);
});

test("persists authenticated PRF metadata alongside the wrapped device key", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  const prf = {
    version: 1 as const,
    rpId: "yacht.example",
    credentialId: "c3ludGhldGlj",
    salt: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  };
  const pending = controller(storage.repo).enroll({
    ...fixtureData,
    unlockMaterial: new Uint8Array(32).fill(7),
    keyMethod: "prf",
    prf,
    expectedSnapshotId: null,
  });
  prf.rpId = "changed.example";
  await pending;
  assert.equal(storage.record?.wrappedKey.context.prf?.rpId, "yacht.example");
  assert.equal(
    (await controller(storage.repo).unlock(new Uint8Array(32).fill(7)))?.setupRevision,
    1,
  );
});

test("lock supersedes a repository read and leaves no session", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  await controller(storage.repo).enroll({
    ...fixtureData,
    unlockMaterial: new Uint8Array(32).fill(7),
    keyMethod: "recovery",
    expectedSnapshotId: null,
  });
  let release!: (record: OfflineDeviceRecord | null) => void;
  const pendingRead = new Promise<OfflineDeviceRecord | null>((resolve) => {
    release = resolve;
  });
  const delayedRepo: OfflinePlanDeviceRepository = {
    ...storage.repo,
    getDevice: () => pendingRead,
  };
  const session = controller(delayedRepo);
  const pending = session.unlock(new Uint8Array(32).fill(7));
  session.lock();
  release(storage.record);
  await assert.rejects(pending, OfflinePlanControllerError);
  assert.equal(session.read(), null);
});

test("propagates an optimistic repository conflict", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  const conflict = new Error("snapshot conflict");
  storage.failSave = conflict;
  await assert.rejects(
    controller(storage.repo).enroll({
      ...fixtureData,
      unlockMaterial: new Uint8Array(32).fill(7),
      keyMethod: "recovery",
      expectedSnapshotId: "snapshot-old",
    }),
    conflict,
  );
});

test("locking during a durable enrollment commit does not report a rolled-back save", async () => {
  const fixtureData = await fixture();
  const storage = repository();
  let release!: () => void;
  let committed!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const written = new Promise<void>((resolve) => {
    committed = resolve;
  });
  const session = controller({
    ...storage.repo,
    async saveDevice(record, expected) {
      await storage.repo.saveDevice(record, expected);
      committed();
      await gate;
    },
  });
  const pending = session.enroll({
    ...fixtureData,
    unlockMaterial: new Uint8Array(32).fill(7),
    keyMethod: "recovery",
    expectedSnapshotId: null,
  });
  await written;
  session.lock();
  release();
  await pending;
  assert.equal(session.read(), null);
  assert.equal(storage.record?.envelope.context.snapshotId, "snapshot-1");
  const restored = await controller(storage.repo).unlock(new Uint8Array(32).fill(7));
  assert.equal(restored?.preview.safeToSpend?.minor, "900");
});
