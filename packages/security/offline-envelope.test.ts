import assert from "node:assert/strict";
import test from "node:test";
import {
  OfflineEnvelopeError,
  openOfflineEnvelope,
  sealOfflineEnvelope,
  type OfflineEnvelopeContext,
} from "./offline-envelope.ts";

const context: OfflineEnvelopeContext = {
  format: 1,
  snapshotId: "snapshot-1",
  householdBinding: "household-binding-1",
  deviceId: "device-1",
  asOf: "2026-09-30T12:00:00.000Z",
  expiresAt: "2026-10-01T12:00:00.000Z",
  sourceRevision: "revision-1",
};

async function key(extractable = false) {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, extractable, [
    "encrypt",
    "decrypt",
  ]);
}

test("AES-GCM envelope round trips and uses a fresh nonce", async () => {
  const secret = await key();
  const first = await sealOfflineEnvelope(
    new TextEncoder().encode("synthetic plan"),
    secret,
    context,
    new Date("2026-09-30T12:01:00Z"),
  );
  const second = await sealOfflineEnvelope(
    new TextEncoder().encode("synthetic plan"),
    secret,
    context,
    new Date("2026-09-30T12:01:00Z"),
  );
  assert.notDeepEqual(first.nonce, second.nonce);
  assert.deepEqual(
    await openOfflineEnvelope(first, secret, context, new Date("2026-09-30T12:02:00Z")),
    new TextEncoder().encode("synthetic plan"),
  );
});

test("binding, key, expiry, and ciphertext tampering fail closed", async () => {
  const secret = await key();
  const wrongKey = await key();
  const envelope = await sealOfflineEnvelope(
    new Uint8Array([1, 2, 3]),
    secret,
    context,
    new Date("2026-09-30T12:01:00Z"),
  );
  await assert.rejects(
    openOfflineEnvelope(envelope, wrongKey, context, new Date("2026-09-30T12:02:00Z")),
    OfflineEnvelopeError,
  );
  await assert.rejects(
    openOfflineEnvelope(
      envelope,
      secret,
      { ...context, deviceId: "other-device" },
      new Date("2026-09-30T12:02:00Z"),
    ),
    OfflineEnvelopeError,
  );
  await assert.rejects(
    openOfflineEnvelope(envelope, secret, context, new Date("2026-10-01T12:00:00Z")),
    OfflineEnvelopeError,
  );
  const tampered = { ...envelope, ciphertext: new Uint8Array(envelope.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  await assert.rejects(
    openOfflineEnvelope(tampered, secret, context, new Date("2026-09-30T12:02:00Z")),
    OfflineEnvelopeError,
  );
});

test("rejects extractable keys and bounded-input violations", async () => {
  await assert.rejects(
    sealOfflineEnvelope(
      new Uint8Array([1]),
      await key(true),
      context,
      new Date("2026-09-30T12:01:00Z"),
    ),
    OfflineEnvelopeError,
  );
  const secret = await key();
  await assert.rejects(
    sealOfflineEnvelope(
      new Uint8Array(256 * 1024 + 1),
      secret,
      context,
      new Date("2026-09-30T12:01:00Z"),
    ),
    OfflineEnvelopeError,
  );
  const envelope = await sealOfflineEnvelope(
    new Uint8Array([1]),
    secret,
    context,
    new Date("2026-09-30T12:01:00Z"),
  );
  await assert.rejects(
    openOfflineEnvelope({ ...envelope, nonce: new Uint8Array(11) }, secret, context),
    OfflineEnvelopeError,
  );
});

test("requires explicit RFC3339 instants, issued snapshots, and immutable key policy", async () => {
  const secret = await key();
  await assert.rejects(
    sealOfflineEnvelope(
      new Uint8Array([1]),
      secret,
      { ...context, asOf: "2026-09-30" },
      new Date("2026-09-30T12:01:00Z"),
    ),
    OfflineEnvelopeError,
  );
  await assert.rejects(
    sealOfflineEnvelope(
      new Uint8Array([1]),
      secret,
      { ...context, asOf: "2026-09-30T13:00:00Z" },
      new Date("2026-09-30T12:01:00Z"),
    ),
    OfflineEnvelopeError,
  );
  const mutable = { ...context };
  const pending = sealOfflineEnvelope(
    new Uint8Array([1]),
    secret,
    mutable,
    new Date("2026-09-30T12:01:00Z"),
  );
  mutable.deviceId = "changed-before-completion";
  const envelope = await pending;
  assert.equal(envelope.context.deviceId, "device-1");
  const wrongLength = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, [
    "encrypt",
    "decrypt",
  ]);
  await assert.rejects(
    sealOfflineEnvelope(
      new Uint8Array([1]),
      wrongLength,
      context,
      new Date("2026-09-30T12:01:00Z"),
    ),
    OfflineEnvelopeError,
  );
});

test("expiry and identity metadata are authenticated, and invalid calendar instants are rejected", async () => {
  const secret = await key();
  const now = new Date("2026-09-30T12:01:00Z");
  const envelope = await sealOfflineEnvelope(new Uint8Array([1]), secret, context, now);
  for (const changed of [
    { ...context, expiresAt: "2026-10-02T12:00:00Z" },
    { ...context, householdBinding: "another-binding" },
    { ...context, sourceRevision: "revision-2" },
  ])
    await assert.rejects(
      openOfflineEnvelope({ ...envelope, context: changed }, secret, changed, now),
      /authentication failed/,
    );
  for (const asOf of [
    "2026-02-30T12:00:00Z",
    "2026-09-30T24:00:00Z",
    "2026-09-30T12:00:00",
    "2026-09-30T12:00:00+24:00",
  ])
    await assert.rejects(
      sealOfflineEnvelope(new Uint8Array([1]), secret, { ...context, asOf }, now),
      /dates/,
    );
});

test("sealing owns its plaintext copy without clearing caller memory", async () => {
  const secret = await key();
  const now = new Date("2026-09-30T12:01:00Z");
  const input = new Uint8Array([7, 8, 9]);
  const pending = sealOfflineEnvelope(input, secret, context, now);
  input.fill(4);
  const envelope = await pending;
  assert.deepEqual(input, new Uint8Array([4, 4, 4]));
  assert.deepEqual(
    await openOfflineEnvelope(envelope, secret, context, now),
    new Uint8Array([7, 8, 9]),
  );
});
