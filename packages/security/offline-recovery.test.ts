import assert from "node:assert/strict";
import test from "node:test";
import { createOfflineRecoverySecret, decodeOfflineRecoverySecret } from "./offline-recovery.ts";
import { enrollOfflineKey, unlockOfflineKey } from "./offline-key-wrap.ts";

test("recovery text restores key material and refuses truncated or invented formats", async () => {
  const secret = createOfflineRecoverySecret();
  assert.notEqual(secret, createOfflineRecoverySecret());
  const material = decodeOfflineRecoverySecret(secret);
  const repeated = decodeOfflineRecoverySecret(` ${secret.toLowerCase()} `);
  try {
    const context = {
      keyVersion: 1 as const,
      keyMethod: "recovery" as const,
      householdBinding: "synthetic",
      deviceId: "device",
    };
    const enrolled = await enrollOfflineKey(material, context);
    const key = await unlockOfflineKey(repeated, enrolled.wrapped, context);
    assert.equal(key.extractable, false);
    for (const invalid of [
      secret.slice(0, -1),
      secret + "0",
      secret.replace("YC1", "YC2"),
      "memorable-password",
    ])
      assert.throws(() => decodeOfflineRecoverySecret(invalid), /recovery key/);
  } finally {
    material.fill(0);
    repeated.fill(0);
  }
});
