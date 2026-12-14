import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOfflineSigningConfig } from "./offline-signing-config.ts";

test("loads persistent offline keys only from a private external file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-offline-key-test-"));
  const path = join(dir, "key.json");
  try {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    writeFileSync(
      path,
      JSON.stringify({
        keyId: "synthetic-key",
        bindingKey: Buffer.alloc(32, 7).toString("base64"),
        privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
      }),
      { mode: 0o600 },
    );
    const first = await readOfflineSigningConfig(path);
    const second = await readOfflineSigningConfig(path);
    assert.equal(first.keyId, "synthetic-key");
    assert.equal("d" in first.publicKey, false);
    assert.deepEqual(first.publicKey, second.publicKey);
    await assert.rejects(readOfflineSigningConfig(path, dir), /private mounted/);
    chmodSync(path, 0o644);
    await assert.rejects(readOfflineSigningConfig(path), /private mounted/);
    chmodSync(path, 0o600);
    writeFileSync(path, "x".repeat(4097));
    await assert.rejects(readOfflineSigningConfig(path), /private mounted/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
