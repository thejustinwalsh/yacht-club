import assert from "node:assert/strict";
import test from "node:test";
import { createSetupPayPeriodPreview, type SetupDraftDto } from "../domain/src/setup.ts";
import {
  createOfflineSnapshotService,
  OfflineSnapshotAuthorizationError,
  OfflineSnapshotUnavailableError,
} from "./offline-snapshot-service.ts";
import { createOfflineSnapshotCrypto } from "./offline-snapshot-crypto.ts";
import { verifyOfflineAuthorization } from "../security/offline-authorization.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const deviceId = "A".repeat(43);
const draft: SetupDraftDto = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "known", value: "America/Detroit" },
  asOfOn: { status: "known", value: "2028-01-01" },
  availableFunds: { status: "known", value: { currency: "USD", minor: "10000" } },
  incomeSources: { status: "known", value: [] },
  obligations: { status: "known", value: [] },
  emptyObligationsAcknowledged: true,
};

function serviceFixture(
  overrides: Partial<{
    role: "owner" | "read-only" | null;
    signing: (payload: Uint8Array) => Promise<string>;
    crypto: ReturnType<typeof createOfflineSnapshotCrypto>;
  }> = {},
) {
  let role = overrides.role === undefined ? "owner" : overrides.role;
  const plan = {
    householdId: "household-a",
    setupRevision: 3,
    sourceDraft: draft,
    payPeriodPreview: createSetupPayPeriodPreview(draft),
    completedAt: "2028-01-01T12:00:00.000Z",
    completedBy: owner,
  };
  const service = createOfflineSnapshotService({
    verifier: {
      async authenticate() {
        return owner;
      },
    },
    store: {
      getMembership() {
        return role === null ? null : { householdId: "household-a", role };
      },
      getHouseholdPlan() {
        return plan;
      },
    },
    bindDevice:
      overrides.crypto?.bindDevice ??
      (({ issuer: inputIssuer, subject, householdId, role: inputRole, deviceId: inputDevice }) =>
        `binding:${inputIssuer}:${subject}:${householdId}:${inputRole}:${inputDevice}`),
    signer: overrides.crypto?.signer ?? {
      sign: ({ keyId: signingKeyId }) => {
        assert.equal(signingKeyId, "signing-v1");
        return overrides.signing?.(new Uint8Array()) ?? "signature";
      },
    },
    keyId: "signing-v1",
    clock: () => new Date("2028-01-02T12:00:00.000Z"),
    ttlSeconds: 3600,
  });
  return {
    service,
    setRole: (next: "owner" | "read-only") => {
      role = next;
    },
  };
}

test("issues a bounded sanitized snapshot for owner and read-only members", async () => {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
    "verify",
  ]);
  const cryptoAdapter = createOfflineSnapshotCrypto({
    bindingKey: new Uint8Array(32).fill(3),
    signingKey: keyPair.privateKey,
    keyId: "signing-v1",
  });
  const { service } = serviceFixture({ role: "read-only", crypto: cryptoAdapter });
  const snapshot = await service.issue({
    accessToken: "token",
    householdId: "household-a",
    deviceId,
  });
  assert.equal(snapshot.context.deviceId, deviceId);
  assert.equal(snapshot.context.sourceRevision, "3:2028-01-01T12:00:00.000Z");
  assert.equal(snapshot.plan.setupRevision, 3);
  assert.equal("householdId" in snapshot.plan, false);
  assert.equal("completedBy" in snapshot.plan, false);
  assert.equal(snapshot.authorization.keyId, "signing-v1");
  assert.deepEqual(
    await verifyOfflineAuthorization(
      snapshot,
      keyPair.publicKey,
      snapshot.context,
      new Date("2028-01-02T12:01:00.000Z"),
    ),
    snapshot.plan,
  );
  assert.equal(JSON.stringify(snapshot.plan).includes("owner"), false);
});

test("rechecks membership after signing and fails if role changes", async () => {
  let release!: () => void;
  let signingStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    signingStarted = resolve;
  });
  const signing = new Promise<string>((resolve) => {
    release = () => resolve("signature");
  });
  const { service, setRole } = serviceFixture({
    signing: async () => {
      signingStarted();
      return signing;
    },
  });
  const pending = service.issue({ accessToken: "token", householdId: "household-a", deviceId });
  await started;
  setRole("read-only");
  release();
  await assert.rejects(pending, OfflineSnapshotAuthorizationError);
});

test("denies missing plans, invalid devices, and invalid TTL configuration", async () => {
  assert.throws(
    () =>
      createOfflineSnapshotService({
        verifier: {
          async authenticate() {
            return owner;
          },
        },
        store: {
          getMembership: () => ({ householdId: "household-a", role: "owner" as const }),
          getHouseholdPlan: () => null,
        },
        bindDevice: () => "binding",
        signer: { sign: () => "signature" },
        keyId: "key",
        ttlSeconds: 0,
      }),
    TypeError,
  );
  const { service } = serviceFixture();
  await assert.rejects(
    service.issue({ accessToken: "token", householdId: "household-a", deviceId: "short" }),
    TypeError,
  );
  const noPlan = createOfflineSnapshotService({
    verifier: {
      async authenticate() {
        return owner;
      },
    },
    store: {
      getMembership: () => ({ householdId: "household-a", role: "owner" as const }),
      getHouseholdPlan: () => null,
    },
    bindDevice: () => "binding",
    signer: { sign: () => "signature" },
    keyId: "key",
    ttlSeconds: 1,
  });
  await assert.rejects(
    noPlan.issue({ accessToken: "token", householdId: "household-a", deviceId }),
    OfflineSnapshotUnavailableError,
  );
});

test("denies an identity without household membership before reading the plan", async () => {
  let readPlan = false;
  const { service } = serviceFixture({ role: null });
  const denied = createOfflineSnapshotService({
    verifier: {
      async authenticate() {
        return owner;
      },
    },
    store: {
      getMembership: () => null,
      getHouseholdPlan: () => {
        readPlan = true;
        return null;
      },
    },
    bindDevice: () => "binding",
    signer: { sign: () => "signature" },
    keyId: "key",
    ttlSeconds: 1,
  });
  await assert.rejects(
    denied.issue({ accessToken: "token", householdId: "household-a", deviceId }),
    OfflineSnapshotAuthorizationError,
  );
  assert.equal(readPlan, false);
  await assert.rejects(
    service.issue({ accessToken: "token", householdId: "household-a", deviceId }),
    OfflineSnapshotAuthorizationError,
  );
});
