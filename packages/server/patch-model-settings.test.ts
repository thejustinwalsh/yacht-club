import assert from "node:assert/strict";
import {
  mkdtempSync,
  chmodSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPatchModelSettingsService, readPatchModelSettings } from "./patch-model-settings.ts";

const settings = {
  baseUrl: "https://models.example/v1",
  model: "small-model",
  allowPrivateHttp: false,
};
function setup(role: string = "owner", fetcher?: typeof fetch) {
  const directory = mkdtempSync(join(tmpdir(), "patch-settings-"));
  chmodSync(directory, 0o700);
  const filePath = join(directory, "settings.json");
  const verifier = {
    authenticate: async (token: string) => ({ issuer: "issuer", subject: token }),
  };
  const storage = {
    getMembership: ({ householdId, subject }: { householdId: string; subject: string }) =>
      householdId === "home" && subject === "owner"
        ? {
            householdId,
            issuer: "issuer",
            subject,
            role: role as "owner" | "editor" | "read-only",
            createdAt: "1970-01-01T00:00:00.000Z",
            createdBy: { issuer: "issuer", subject: "owner" },
          }
        : null,
  };
  const service = createPatchModelSettingsService({
    verifier,
    storage,
    filePath,
    environment: {},
    ...(fetcher ? { fetch: fetcher } : {}),
  });
  return { directory, filePath, service };
}

test("owner saves a manual model with a private atomic file; reads redact the API key and omitted key preserves it", async () => {
  const { directory, filePath, service } = setup();
  try {
    const first = await service.save({
      accessToken: "owner",
      householdId: "home",
      settings,
      apiKey: "private-key-value",
    });
    assert.deepEqual(first, { configured: true, settings, models: [] });
    assert.equal(statSync(filePath).mode & 0o777, 0o600);
    assert.deepEqual(await service.read({ accessToken: "owner", householdId: "home" }), {
      configured: true,
      settings,
      models: [],
    });
    assert.equal(
      JSON.stringify(await service.read({ accessToken: "owner", householdId: "home" })).includes(
        "private-key-value",
      ),
      false,
    );
    await service.save({
      accessToken: "owner",
      householdId: "home",
      settings: { ...settings, model: "next-model" },
    });
    assert.equal(readPatchModelSettings(filePath)?.apiKey, "private-key-value");
    assert.deepEqual(readdirSync(directory), ["settings.json"]);
    assert.equal(readFileSync(filePath, "utf8").includes("private-key-value"), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("owner authorization denies read-only, missing, and cross-household access", async () => {
  const { directory, service } = setup("read-only");
  try {
    await assert.rejects(
      service.read({ accessToken: "owner", householdId: "home" }),
      /owner access/i,
    );
    await assert.rejects(
      service.save({ accessToken: "owner", householdId: "home", settings, apiKey: "key" }),
      /owner access/i,
    );
    await assert.rejects(
      service.clear({ accessToken: "owner", householdId: "other" }),
      /owner access/i,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("discovery sends bearer auth, returns bounded IDs only, and reauthorizes after fetch", async () => {
  const seen: string[] = [];
  let authCalls = 0;
  const directory = mkdtempSync(join(tmpdir(), "patch-settings-"));
  chmodSync(directory, 0o700);
  const filePath = join(directory, "settings.json");
  const service = createPatchModelSettingsService({
    filePath,
    environment: {},
    verifier: {
      authenticate: async (token) => {
        authCalls++;
        return { issuer: "i", subject: token };
      },
    },
    storage: {
      getMembership: () => ({
        householdId: "home",
        issuer: "i",
        subject: "owner",
        role: "owner",
        createdAt: "1970-01-01T00:00:00.000Z",
        createdBy: { issuer: "i", subject: "owner" },
      }),
    },
    fetch: async (input, init) => {
      seen.push(
        String(input),
        new Headers(init?.headers).get("authorization") ?? "",
        String(init?.redirect),
      );
      return Response.json({
        data: [
          {
            id: "alpha",
            reasoning_efforts: ["minimal", "xhigh"],
            reasoning: true,
            context_length: 2_000_000,
            top_provider: { max_completion_tokens: 65_536 },
            temperature: 0.1,
          },
          {
            id: "beta",
            supported_parameters: ["reasoning_effort"],
            context_window: 8_192,
            max_tokens: 2_048,
          },
        ],
      });
    },
  });
  try {
    const result = await service.discover({
      accessToken: "owner",
      householdId: "home",
      baseUrl: "https://models.example/v1",
      allowPrivateHttp: false,
      apiKey: "secret",
    });
    assert.deepEqual(result, {
      models: [
        {
          id: "alpha",
          reasoningEfforts: ["minimal", "xhigh"],
          reasoning: true,
          contextWindow: 2_000_000,
          maxTokens: 65_536,
        },
        { id: "beta", reasoning: true, contextWindow: 8_192, maxTokens: 2_048 },
      ],
    });
    assert.deepEqual(seen, ["https://models.example/v1/models", "Bearer secret", "error"]);
    assert.deepEqual(await service.read({ accessToken: "owner", householdId: "home" }), {
      configured: false,
      models: result.models,
      discovery: { baseUrl: "https://models.example/v1", allowPrivateHttp: false },
    });
    assert.equal(readFileSync(filePath, "utf8").includes("secret"), false);
    assert.equal(authCalls, 3);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("save validates effort against discovered metadata and pins server-authoritative model capabilities", async () => {
  const { directory, filePath, service } = setup("owner", async () =>
    Response.json({
      data: [
        {
          id: "reasoning-model",
          supported_reasoning_efforts: ["low", "xhigh"],
          context_window: 1_000_000,
          max_output_tokens: 32_768,
          reasoning: true,
        },
      ],
    }),
  );
  try {
    await service.discover({
      accessToken: "owner",
      householdId: "home",
      baseUrl: settings.baseUrl,
      allowPrivateHttp: false,
      apiKey: "catalog-key",
    });
    await assert.rejects(
      service.save({
        accessToken: "owner",
        householdId: "home",
        settings: { ...settings, model: "reasoning-model", reasoningEffort: "medium" },
        apiKey: "catalog-key",
      }),
      /advertised/i,
    );
    await assert.rejects(
      service.save({
        accessToken: "owner",
        householdId: "home",
        settings: {
          ...settings,
          model: "reasoning-model",
          reasoning: false,
          contextWindow: 128_000,
        },
        apiKey: "catalog-key",
      }),
      /invalid/i,
    );
    const saved = await service.save({
      accessToken: "owner",
      householdId: "home",
      settings: { ...settings, model: "reasoning-model", reasoningEffort: "xhigh" },
      apiKey: "catalog-key",
    });
    assert.deepEqual(saved, {
      configured: true,
      settings: { ...settings, model: "reasoning-model", reasoningEffort: "xhigh" },
      models: [
        {
          id: "reasoning-model",
          reasoningEfforts: ["low", "xhigh"],
          reasoning: true,
          contextWindow: 1_000_000,
          maxTokens: 32_768,
        },
      ],
      modelMetadata: {
        id: "reasoning-model",
        reasoningEfforts: ["low", "xhigh"],
        reasoning: true,
        contextWindow: 1_000_000,
        maxTokens: 32_768,
      },
    });
    const stored = JSON.parse(readFileSync(filePath, "utf8"));
    assert.deepEqual(stored.settings, {
      ...settings,
      model: "reasoning-model",
      reasoningEffort: "xhigh",
    });
    assert.deepEqual(stored.modelMetadata, saved.modelMetadata);
    const publicState = await service.read({ accessToken: "owner", householdId: "home" });
    assert.deepEqual(publicState.modelMetadata, saved.modelMetadata);
    assert.equal(JSON.stringify(publicState).includes("catalog-key"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("catalog and pinned metadata are invalidated by a credential change while manual saving remains available", async () => {
  const { directory, service } = setup("owner", async () =>
    Response.json({ data: [{ id: "manual-capable", reasoning_efforts: ["low"] }] }),
  );
  try {
    await service.discover({
      accessToken: "owner",
      householdId: "home",
      baseUrl: settings.baseUrl,
      allowPrivateHttp: false,
      apiKey: "old-key",
    });
    await service.save({
      accessToken: "owner",
      householdId: "home",
      settings: { ...settings, model: "manual-capable", reasoningEffort: "low" },
      apiKey: "old-key",
    });
    await assert.rejects(
      service.save({
        accessToken: "owner",
        householdId: "home",
        settings: { ...settings, model: "manual-capable", reasoningEffort: "low" },
        apiKey: "new-key",
      }),
      /advertised/i,
    );
    const saved = await service.save({
      accessToken: "owner",
      householdId: "home",
      settings: { ...settings, model: "manual-capable" },
      apiKey: "new-key",
    });
    assert.deepEqual(saved.settings, { ...settings, model: "manual-capable" });
    assert.deepEqual(saved.models, []);
    assert.equal("modelMetadata" in saved, false);
    assert.deepEqual(
      (await service.read({ accessToken: "owner", householdId: "home" })).models,
      [],
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("discovery rejects redirects, oversized replies, and invalid endpoint URLs without exposing details", async () => {
  const { directory, service } = setup(
    "owner",
    async () => new Response("redirect destination secret", { status: 302 }),
  );
  try {
    await assert.rejects(
      service.discover({
        accessToken: "owner",
        householdId: "home",
        baseUrl: "https://models.example/v1",
        allowPrivateHttp: false,
        apiKey: "secret",
      }),
      /discovery-failed/,
    );
    await assert.rejects(
      service.discover({
        accessToken: "owner",
        householdId: "home",
        baseUrl: "http://models.example/v1",
        allowPrivateHttp: false,
        apiKey: "secret",
      }),
      /Private HTTP/,
    );
    await assert.rejects(
      service.discover({
        accessToken: "owner",
        householdId: "home",
        baseUrl: "https://user:pass@models.example/v1?api_key=leak",
        allowPrivateHttp: false,
        apiKey: "secret",
      }),
      /credentials/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const oversized = setup("owner", async () => new Response("x".repeat(256 * 1024 + 1)));
  try {
    await assert.rejects(
      oversized.service.discover({
        accessToken: "owner",
        householdId: "home",
        baseUrl: "https://models.example",
        allowPrivateHttp: false,
        apiKey: "secret",
      }),
      /discovery-failed/,
    );
  } finally {
    rmSync(oversized.directory, { recursive: true, force: true });
  }
});

test("clear removes saved secrets; malformed or unsafe persisted files fail closed", async () => {
  const { directory, filePath, service } = setup();
  try {
    await service.save({ accessToken: "owner", householdId: "home", settings, apiKey: "secret" });
    assert.deepEqual(await service.clear({ accessToken: "owner", householdId: "home" }), {
      configured: false,
    });
    assert.equal(readPatchModelSettings(filePath), null);
    assert.equal(readdirSync(directory).length, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("corrupt and overly permissive persisted files fail closed", () => {
  const { directory, filePath } = setup();
  try {
    writeFileSync(filePath, "not-json", { mode: 0o600 });
    assert.throws(() => readPatchModelSettings(filePath), /unavailable/);
    writeFileSync(
      filePath,
      JSON.stringify({
        settings: {
          ...settings,
          temperature: 0.5,
          maxTokens: 768,
          contextWindow: 999_999,
          reasoning: true,
          reasoningEffort: "high",
        },
        apiKey: "secret",
      }),
      { mode: 0o600 },
    );
    assert.deepEqual(readPatchModelSettings(filePath)?.settings, settings);
    chmodSync(filePath, 0o644);
    assert.throws(() => readPatchModelSettings(filePath), /unavailable/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
