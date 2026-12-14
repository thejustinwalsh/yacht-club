import assert from "node:assert/strict";
import test from "node:test";
import { createOfflineSnapshotCrypto } from "./offline-snapshot-crypto.ts";

test("opaque offline bindings are stable, scoped to actor/role/device, and keyed", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
    "verify",
  ]);
  const material = new Uint8Array(32).fill(4);
  const adapter = createOfflineSnapshotCrypto({
    bindingKey: material,
    signingKey: pair.privateKey,
    keyId: "key-1",
  });
  const input = {
    issuer: "https://synthetic.example.test",
    subject: "synthetic-subject",
    householdId: "synthetic-household",
    role: "owner" as const,
    deviceId: "synthetic-device",
  };
  const original = await adapter.bindDevice(input);
  assert.match(original, /^[A-Za-z0-9_-]{43}$/);
  material.fill(9);
  assert.equal(await adapter.bindDevice(input), original);
  for (const changed of [
    { ...input, subject: "other" },
    { ...input, role: "read-only" as const },
    { ...input, deviceId: "other" },
    { ...input, householdId: "other" },
  ])
    assert.notEqual(await adapter.bindDevice(changed), original);
  const other = createOfflineSnapshotCrypto({
    bindingKey: material,
    signingKey: pair.privateKey,
    keyId: "key-1",
  });
  assert.notEqual(await other.bindDevice(input), original);
});
