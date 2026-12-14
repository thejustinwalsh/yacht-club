import assert from "node:assert/strict";
import { test } from "node:test";
import { createPushCredentialCrypto } from "./push-secrets.ts";

const identity = { householdId: "h1", deviceId: "d1" };
const credentials = { endpoint: "https://push.example.test/token", p256dh: "public", auth: "auth" };

test("push credential envelope round trips with domain-bound identity", () => {
  const crypto = createPushCredentialCrypto(Buffer.alloc(32, 7));
  const envelope = crypto.seal(credentials, identity);
  assert.match(envelope, /^yc1\./);
  assert.deepEqual(crypto.open(envelope, identity), credentials);
  assert.throws(
    () => crypto.open(envelope, { ...identity, deviceId: "d2" }),
    /could not be opened/,
  );
});

test("rejects malformed or wrong-key envelopes", () => {
  assert.throws(() => createPushCredentialCrypto(Buffer.alloc(31)), /32-byte/);
  const crypto = createPushCredentialCrypto(Buffer.alloc(32, 7));
  const envelope = crypto.seal(credentials, identity);
  assert.throws(
    () => crypto.open(envelope.replace(/^yc1/, "bad"), identity),
    /could not be opened/,
  );
  assert.throws(
    () => createPushCredentialCrypto(Buffer.alloc(32, 8)).open(envelope, identity),
    /could not be opened/,
  );
});
