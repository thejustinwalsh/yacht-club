import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, writeFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readModelConfig } from "./model-config.ts";
const env = {
  YACHT_MODEL_BASE_URL: "https://inference.example.invalid/v1",
  YACHT_MODEL_ID: "test-model",
  YACHT_MODEL_API_KEY_FILE: "/run/secrets/model-key",
};
test("model is disabled until fully configured; secret is read only server side", () => {
  assert.equal(readModelConfig({}), null);
  assert.equal(
    readModelConfig({ ...env, YACHT_MODEL_CONFIG_FILE: "" }, () => "test")?.model,
    "test-model",
  );
  assert.throws(() => readModelConfig({ YACHT_MODEL_ID: "test" }), /together/);
  assert.deepEqual(
    readModelConfig(env, (path) => {
      assert.equal(path, env.YACHT_MODEL_API_KEY_FILE);
      return "test-secret\n";
    }),
    {
      baseUrl: env.YACHT_MODEL_BASE_URL,
      model: "test-model",
      apiKey: "test-secret",
    },
  );
});
test("private HTTP requires explicit operator choice and credential errors are redacted", () => {
  const http = {
    ...env,
    YACHT_MODEL_BASE_URL: "http://inference.example.invalid/v1",
  };
  assert.throws(() => readModelConfig(http, () => "test"), /private-network/);
  assert.ok(readModelConfig({ ...http, YACHT_MODEL_ALLOW_PRIVATE_HTTP: "true" }, () => "test"));
  for (const url of [
    "https://user:secret@example.invalid/v1",
    "https://example.invalid/v1?key=secret",
    "file:///private/secret",
  ])
    assert.throws(() => readModelConfig({ ...env, YACHT_MODEL_BASE_URL: url }), /Model URL/);
  assert.throws(
    () =>
      readModelConfig(env, () => {
        throw Error("sensitive path or contents");
      }),
    (error) => error instanceof Error && !error.message.includes("sensitive"),
  );
  assert.throws(() => readModelConfig(env, () => "key\nInjected"), /invalid/);
});

test("reasoning effort is explicit and validated without guessing a provider default", () => {
  assert.equal(
    readModelConfig({ ...env, YACHT_MODEL_REASONING_EFFORT: "low" }, () => "test")?.reasoningEffort,
    "low",
  );
  assert.throws(
    () => readModelConfig({ ...env, YACHT_MODEL_REASONING_EFFORT: "invalid" }, () => "test"),
    /reasoning effort/,
  );
});

test("managed household settings win over ambient credentials and disconnect does not revive them", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-model-config-"));
  chmodSync(directory, 0o700);
  const file = join(directory, "patch-model.json");
  const managed = { ...env, YACHT_MODEL_CONFIG_FILE: file };
  try {
    assert.equal(readModelConfig(managed), null);
    const settings = {
      baseUrl: "https://household-model.invalid/v1",
      model: "home-model",
      allowPrivateHttp: false,
      temperature: 0.3,
      maxTokens: 512,
      contextWindow: 4096,
    };
    writeFileSync(file, JSON.stringify({ settings, apiKey: "synthetic-managed-key" }), {
      mode: 0o600,
    });
    assert.deepEqual(readModelConfig(managed), {
      baseUrl: settings.baseUrl,
      model: settings.model,
      reasoning: false,
      apiKey: "synthetic-managed-key",
    });
    unlinkSync(file);
    assert.equal(readModelConfig(managed), null);
    writeFileSync(file, "sensitive invalid contents", { mode: 0o600 });
    assert.throws(
      () => readModelConfig(managed),
      (error) =>
        error instanceof Error && error.message === "Patch model settings could not be read.",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
