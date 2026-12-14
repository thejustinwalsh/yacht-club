import assert from "node:assert/strict";
import test from "node:test";
import { openOfflineEnvelope, sealOfflineEnvelope } from "./offline-envelope.ts";
import {
  enrollOfflineKey,
  OfflineKeyWrapError,
  unlockOfflineKey,
  type OfflineKeyWrapContext,
} from "./offline-key-wrap.ts";

const context: OfflineKeyWrapContext = {
  householdBinding: "household-binding-1",
  deviceId: "device-1",
  keyVersion: 1,
  keyMethod: "prf",
  prf: {
    version: 1,
    rpId: "yacht.example",
    credentialId: "c3ludGhldGlj",
    salt: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  },
};
const material = new Uint8Array(32).fill(7);

test("authenticates PRF credential metadata and snapshots it before async work", async () => {
  const prf = { ...context.prf! };
  const pending = enrollOfflineKey(material, { ...context, prf });
  prf.rpId = "changed.example";
  const enrolled = await pending;
  assert.equal(enrolled.wrapped.context.prf?.rpId, "yacht.example");
  for (const changed of [
    { ...context.prf!, rpId: "other.example" },
    { ...context.prf!, credentialId: "b3RoZXI" },
    { ...context.prf!, salt: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE" },
  ]) {
    const tamperedContext = { ...context, prf: changed };
    await assert.rejects(
      unlockOfflineKey(
        material,
        { ...enrolled.wrapped, context: tamperedContext },
        tamperedContext,
      ),
    );
  }
});

test("enrolls and unlocks a non-exportable operational key for envelope encryption", async () => {
  const enrolled = await enrollOfflineKey(material, context);
  assert.equal(enrolled.key.extractable, false);
  assert.deepEqual(enrolled.key.usages.slice().sort(), ["decrypt", "encrypt"]);
  const restored = await unlockOfflineKey(material, enrolled.wrapped, context);
  assert.equal(restored.extractable, false);
  const snapshotContext = {
    format: 1 as const,
    snapshotId: "snapshot-1",
    householdBinding: context.householdBinding,
    deviceId: context.deviceId,
    asOf: "2026-09-30T12:00:00Z",
    expiresAt: "2026-10-01T12:00:00Z",
    sourceRevision: "revision-1",
  };
  const envelope = await sealOfflineEnvelope(
    new Uint8Array([1, 2, 3]),
    restored,
    snapshotContext,
    new Date("2026-09-30T12:01:00Z"),
  );
  assert.deepEqual(
    await openOfflineEnvelope(
      envelope,
      enrolled.key,
      snapshotContext,
      new Date("2026-09-30T12:02:00Z"),
    ),
    new Uint8Array([1, 2, 3]),
  );
});

test("rejects wrong material, binding, method, tampering, and malformed material", async () => {
  const enrolled = await enrollOfflineKey(material, context);
  await assert.rejects(
    unlockOfflineKey(new Uint8Array(32).fill(8), enrolled.wrapped, context),
    OfflineKeyWrapError,
  );
  await assert.rejects(
    unlockOfflineKey(material, enrolled.wrapped, { ...context, deviceId: "other" }),
    OfflineKeyWrapError,
  );
  await assert.rejects(
    unlockOfflineKey(material, enrolled.wrapped, { ...context, keyMethod: "recovery" }),
    OfflineKeyWrapError,
  );
  await assert.rejects(
    unlockOfflineKey(
      material,
      { ...enrolled.wrapped, context: { ...enrolled.wrapped.context, keyMethod: "recovery" } },
      context,
    ),
    OfflineKeyWrapError,
  );
  const tampered = { ...enrolled.wrapped, ciphertext: new Uint8Array(enrolled.wrapped.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  await assert.rejects(unlockOfflineKey(material, tampered, context), OfflineKeyWrapError);
  await assert.rejects(enrollOfflineKey(new Uint8Array(31), context), OfflineKeyWrapError);
  await assert.rejects(enrollOfflineKey(new Uint8Array(33), context), OfflineKeyWrapError);
});

test("snapshots wrapped bytes before asynchronous unlock and supports recovery method", async () => {
  const recoveryContext: OfflineKeyWrapContext = {
    householdBinding: context.householdBinding,
    deviceId: context.deviceId,
    keyVersion: 1,
    keyMethod: "recovery",
  };
  const recovery = await enrollOfflineKey(material, recoveryContext);
  const mutable = {
    ...recovery.wrapped,
    salt: new Uint8Array(recovery.wrapped.salt),
    nonce: new Uint8Array(recovery.wrapped.nonce),
    ciphertext: new Uint8Array(recovery.wrapped.ciphertext),
  };
  const pending = unlockOfflineKey(material, mutable, recoveryContext);
  mutable.salt[0] ^= 1;
  mutable.nonce[0] ^= 1;
  mutable.ciphertext[0] ^= 1;
  const unlocked = await pending;
  assert.equal(unlocked.extractable, false);
  const second = await enrollOfflineKey(material, recoveryContext);
  assert.notDeepEqual(recovery.wrapped.salt, second.wrapped.salt);
  assert.notDeepEqual(recovery.wrapped.nonce, second.wrapped.nonce);
});
