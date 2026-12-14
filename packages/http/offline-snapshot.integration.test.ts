import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { enrollOfflineKey } from "../security/offline-key-wrap.ts";
import { sealOfflineEnvelope } from "../security/offline-envelope.ts";
import { OfflinePlanSession } from "../security/offline-plan-session.ts";
import type { OfflineAuthorizedPlan } from "../security/offline-authorization.ts";
import { encodeOfflineAuthorizedPlan } from "../security/offline-authorized-plan-codec.ts";
import { createOfflineSnapshotCrypto } from "../server/offline-snapshot-crypto.ts";
import { createOfflineSnapshotService } from "../server/offline-snapshot-service.ts";
import { openStorage } from "../storage/index.ts";
import { createOfflineSnapshotHandler } from "./offline-snapshots.ts";

const origin = "https://yacht.test";
const householdId = "household-synthetic";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const reader = { issuer, subject: "reader" };
const other = { issuer, subject: "other" };
const deviceId = "ABCDEFGHIJKLMNOPQRSTUV";
const now = new Date("2026-09-30T12:00:00.000Z");

const known = <T>(value: T) => ({ status: "known" as const, value });
const completeDraft = (): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2026-09-29"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([
    {
      id: "income",
      label: "Synthetic paycheck",
      schedule: { kind: "fortnightly", anchorOn: "2026-09-30" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "5000" }) },
    },
  ]),
  obligations: known([]),
  emptyObligationsAcknowledged: true,
});

function request(token: string, body: unknown) {
  return new Request(`${origin}/api/offline-snapshots`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: `CF_Authorization=${token}`,
    },
    body: JSON.stringify(body),
  });
}

async function body(response: Response): Promise<Record<string, any>> {
  return (await response.json()) as Record<string, any>;
}

test("issues a real signed snapshot, encrypts it, and unlocks only for members", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-offline-snapshot-http-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: householdId, name: "Synthetic household" });
    storage.bootstrapMembership({ householdId, ...owner, role: "owner", actor: owner });
    storage.bootstrapMembership({ householdId, ...reader, role: "read-only", actor: owner });
    const saved = storage.saveSetupDraft({
      householdId,
      expectedRevision: 0,
      draft: completeDraft(),
      actor: owner,
    });
    storage.completeSetup({ householdId, expectedRevision: saved.revision, actor: owner });

    const signing = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
      "sign",
      "verify",
    ]);
    const cryptoServices = createOfflineSnapshotCrypto({
      bindingKey: new Uint8Array(32).fill(4),
      signingKey: signing.privateKey,
      keyId: "synthetic-owner-key",
    });
    const verifier = {
      async authenticate(token: string) {
        if (token === "owner") return owner;
        if (token === "reader") return reader;
        if (token === "other") return other;
        throw new Error("unverified");
      },
    };
    const service = createOfflineSnapshotService({
      verifier,
      store: storage,
      ...cryptoServices,
      keyId: "synthetic-owner-key",
      ttlSeconds: 3600,
      clock: () => new Date(now),
    });
    const handler = createOfflineSnapshotHandler({
      applicationOrigin: origin,
      householdId,
      service,
    });

    const ownerResponse = await handler(request("owner", { deviceId }));
    assert.equal(ownerResponse.status, 200);
    const snapshot = (await body(ownerResponse)) as OfflineAuthorizedPlan;
    assert.equal(snapshot.context.deviceId, deviceId);
    assert.equal(snapshot.plan.setupRevision, 1);
    assert.equal("householdId" in snapshot.plan, false);
    assert.equal("sourceDraft" in snapshot.plan, false);
    assert.equal(JSON.stringify(snapshot.plan).includes("owner"), false);

    const readerResponse = await handler(request("reader", { deviceId }));
    assert.equal(readerResponse.status, 200);
    assert.equal((await body(readerResponse)).plan.setupRevision, 1);
    assert.equal((await handler(request("other", { deviceId }))).status, 403);

    const keyContext = {
      householdBinding: snapshot.context.householdBinding,
      deviceId,
      keyVersion: 1 as const,
      keyMethod: "recovery" as const,
    };
    const envelopeContext = snapshot.context;
    const enrolled = await enrollOfflineKey(new Uint8Array(32).fill(7), keyContext);
    const envelope = await sealOfflineEnvelope(
      encodeOfflineAuthorizedPlan(snapshot),
      enrolled.key,
      envelopeContext,
      now,
    );
    const session = new OfflinePlanSession({
      keyContext,
      envelopeContext,
      authorizationPublicKey: signing.publicKey,
      now: () => new Date(now),
    });
    const unlocked = await session.unlock({
      unlockMaterial: new Uint8Array(32).fill(7),
      wrappedKey: enrolled.wrapped,
      envelope,
    });
    assert.equal(unlocked.setupRevision, 1);
    assert.equal(unlocked.source.asOf, "2026-09-29");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
