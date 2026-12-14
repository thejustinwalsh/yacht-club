import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  sealProviderSecret,
  openProviderSecret,
  readProviderSecretKey,
} from "./provider-secrets.ts";
const identity = {
  householdId: "household-test",
  connectionId: "connection-test",
  provider: "simplefin" as const,
};
test("credentials round-trip with randomized envelopes and cannot move between identities", () => {
  const key = randomBytes(32),
    secret = "synthetic-private-credential";
  const first = sealProviderSecret(secret, identity, key),
    second = sealProviderSecret(secret, identity, key);
  assert.notEqual(first, second);
  assert.ok(!first.includes(secret));
  assert.equal(openProviderSecret(first, identity, key), secret);
  assert.throws(
    () => openProviderSecret(first, { ...identity, householdId: "other" }, key),
    /could not be opened/,
  );
  assert.throws(
    () =>
      openProviderSecret(first, { ...identity, connectionId: "other" }, key),
    /could not be opened/,
  );
  assert.throws(
    () => openProviderSecret(first, identity, randomBytes(32)),
    /could not be opened/,
  );
});
test("tampering, truncation, unknown versions and invalid sizes fail without credential disclosure", () => {
  const key = randomBytes(32),
    envelope = sealProviderSecret("secret-value", identity, key);
  const parts = envelope.split(".");
  const cipher = Buffer.from(parts[2], "base64url");
  cipher[0] ^= 1;
  parts[2] = cipher.toString("base64url");
  for (const value of [
    parts.join("."),
    envelope.slice(0, -10),
    envelope.replace("yc1", "yc2"),
    "secret-value",
  ])
    assert.throws(() => openProviderSecret(value, identity, key), {
      message: "Provider credential could not be opened.",
    });
  assert.throws(() => sealProviderSecret("x".repeat(16385), identity, key));
  assert.throws(() => sealProviderSecret("x", identity, new Uint8Array(31)));
});
test("key loader rejects in-app keys and uses an explicit private mounted key", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-provider-key-"));
  try {
    const path = join(dir, "key");
    const key = randomBytes(32);
    writeFileSync(path, key.toString("base64"), { mode: 0o600 });
    assert.deepEqual(readProviderSecretKey(path), key);
    assert.throws(() => readProviderSecretKey(path, dir), /outside/);
    writeFileSync(path, "invalid");
    assert.throws(() => readProviderSecretKey(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
