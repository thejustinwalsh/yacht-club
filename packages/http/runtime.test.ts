import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApplicationRuntime, providerClaimsEnabledForEnvironment } from "./runtime.ts";
import { openStorage } from "../storage/index.ts";

test("synthetic runtime markers disable SimpleFIN claims; ordinary runtime remains enabled", () => {
  assert.equal(providerClaimsEnabledForEnvironment({}), true);
  assert.equal(providerClaimsEnabledForEnvironment({ YACHT_DISABLE_PROVIDER_CLAIMS: "1" }), false);
  assert.equal(providerClaimsEnabledForEnvironment({ YACHT_ENVIRONMENT: "synthetic" }), false);
  assert.equal(
    providerClaimsEnabledForEnvironment({ YACHT_LOCAL_FIXTURE_KEY: "/tmp/synthetic-key" }),
    false,
  );
});

test("operator bootstrap persists explicit owner and reopening never needs a first visitor", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-runtime-"));
  const env = {
    YACHT_DATABASE_PATH: join(dir, "ledger.sqlite"),
    YACHT_APPLICATION_ORIGIN: "https://finance.example",
    YACHT_ACCESS_ISSUER: "https://access.example",
    YACHT_ACCESS_AUDIENCE: "test",
    YACHT_HOUSEHOLD_ID: "test-household",
    YACHT_BOOTSTRAP_OWNER_SUBJECT: "test-owner",
  };
  try {
    await createApplicationRuntime(env).close();
    await createApplicationRuntime({ ...env, YACHT_BOOTSTRAP_OWNER_SUBJECT: undefined }).close();
    const db = openStorage({ path: env.YACHT_DATABASE_PATH });
    try {
      assert.equal(
        db.getMembership({
          householdId: "test-household",
          issuer: "https://access.example",
          subject: "test-owner",
        })?.role,
        "owner",
      );
      assert.equal(
        db.getMembership({
          householdId: "test-household",
          issuer: "https://access.example",
          subject: "visitor",
        }),
        null,
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("offline capability is false without a mounted key and true with a valid mounted key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-runtime-offline-capability-"));
  const env = {
    YACHT_DATABASE_PATH: join(dir, "ledger.sqlite"),
    YACHT_APPLICATION_ORIGIN: "https://finance.example",
    YACHT_ACCESS_ISSUER: "https://access.example",
    YACHT_ACCESS_AUDIENCE: "test",
    YACHT_HOUSEHOLD_ID: "test-household",
    YACHT_BOOTSTRAP_OWNER_SUBJECT: "test-owner",
  };
  try {
    const unavailable = createApplicationRuntime(env);
    try {
      assert.equal(await unavailable.getOfflineCapability(), false);
    } finally {
      await unavailable.close();
    }

    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = privateKey.export({ format: "jwk" });
    const keyPath = join(dir, "offline-signing.json");
    writeFileSync(
      keyPath,
      JSON.stringify({
        bindingKey: randomBytes(32).toString("base64"),
        keyId: "test-key",
        privateKey: jwk,
      }),
      { mode: 0o600 },
    );
    chmodSync(keyPath, 0o600);
    const configured = createApplicationRuntime({ ...env, YACHT_OFFLINE_KEY_FILE: keyPath });
    try {
      assert.equal(await configured.getOfflineCapability(), true);
    } finally {
      await configured.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
