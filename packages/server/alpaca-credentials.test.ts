import assert from "node:assert/strict";
import { chmodSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  alpacaCredentialsConfigured,
  loadAlpacaCredentials,
  saveAlpacaCredentials,
} from "./alpaca-credentials.ts";

test("stores Alpaca credentials atomically with private permissions and loads them server-side", () => {
  const directory = mkdtempSync(join(tmpdir(), "yc-alpaca-fixture-"));
  chmodSync(directory, 0o700);
  const filePath = join(directory, "market-credentials.json");
  const environment = { YACHT_ENVIRONMENT: "private" };
  try {
    assert.equal(alpacaCredentialsConfigured({ filePath, environment }), false);
    saveAlpacaCredentials({
      filePath,
      environment,
      credentials: { keyId: "synthetic-key", secretKey: "synthetic-secret" },
    });
    assert.equal(alpacaCredentialsConfigured({ filePath, environment }), true);
    assert.deepEqual(loadAlpacaCredentials({ filePath, environment }), {
      keyId: "synthetic-key",
      secretKey: "synthetic-secret",
    });
    assert.equal(lstatSync(filePath).mode & 0o777, 0o600);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("synthetic environments fail closed even when a credential file exists", () => {
  const directory = mkdtempSync(join(tmpdir(), "yc-alpaca-synthetic-"));
  chmodSync(directory, 0o700);
  const filePath = join(directory, "market-credentials.json");
  const environment = { YACHT_ENVIRONMENT: "synthetic" };
  try {
    assert.equal(alpacaCredentialsConfigured({ filePath, environment }), false);
    assert.throws(() => loadAlpacaCredentials({ filePath, environment }), /unavailable/);
    assert.throws(
      () =>
        saveAlpacaCredentials({
          filePath,
          environment,
          credentials: { keyId: "synthetic-key", secretKey: "synthetic-secret" },
        }),
      /unavailable/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("refuses a credential file under the application repository", () => {
  const environment = { YACHT_ENVIRONMENT: "private" };
  const filePath = join(process.cwd(), ".alpaca-test-credentials");
  assert.throws(() => loadAlpacaCredentials({ filePath, environment }), /unavailable/);
  assert.throws(() => alpacaCredentialsConfigured({ filePath, environment }), /unavailable/);
});
