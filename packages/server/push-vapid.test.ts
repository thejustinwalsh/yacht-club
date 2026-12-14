import assert from "node:assert/strict";
import test from "node:test";
import { createECDH } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPushVapidConfig } from "./push-vapid.ts";

function fixedWidthPrivateKey(pair: ReturnType<typeof createECDH>): Buffer {
  const privateKey = pair.getPrivateKey();
  assert.equal(privateKey.length <= 32, true);
  return Buffer.concat([Buffer.alloc(32 - privateKey.length), privateKey]);
}

test("VAPID config is optional and only accepts a private, matching mounted identity", () => {
  assert.equal(readPushVapidConfig({}), null);
  const dir = mkdtempSync(join(tmpdir(), "yacht-push-vapid-"));
  const file = join(dir, "vapid.json");
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const config = {
    subject: "mailto:operator@example.test",
    publicKey: pair.getPublicKey().toString("base64url"),
    privateKey: fixedWidthPrivateKey(pair).toString("base64url"),
  };
  try {
    writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
    assert.deepEqual(readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: file }), config);
    assert.throws(
      () => readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: file }, dir),
      /private mounted file/,
    );
    chmodSync(file, 0o644);
    assert.throws(
      () => readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: file }),
      /private mounted file/,
    );
    chmodSync(file, 0o600);
    const other = createECDH("prime256v1");
    other.generateKeys();
    writeFileSync(
      file,
      JSON.stringify({ ...config, publicKey: other.getPublicKey().toString("base64url") }),
    );
    assert.throws(
      () => readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: file }),
      /private mounted file/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("VAPID config accepts a deterministic P-256 private scalar with a leading zero", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-push-vapid-leading-zero-"));
  const file = join(dir, "vapid.json");
  const pair = createECDH("prime256v1");
  const privateKey = Buffer.alloc(32);
  privateKey[31] = 1;
  pair.setPrivateKey(privateKey);
  const config = {
    subject: "mailto:operator@example.test",
    publicKey: pair.getPublicKey().toString("base64url"),
    privateKey: privateKey.toString("base64url"),
  };
  try {
    writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
    assert.deepEqual(readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: file }), config);
  } finally {
    privateKey.fill(0);
    rmSync(dir, { recursive: true, force: true });
  }
});
