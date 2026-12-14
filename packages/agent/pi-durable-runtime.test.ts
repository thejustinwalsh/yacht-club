import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import {
  createPatchDurableRuntime,
  patchContextBudget,
  type PatchModelConfig,
} from "./pi-durable-runtime.ts";
import { parseDurableChatStream } from "./chat-stream.ts";
import type { HouseholdFactAnswer, HouseholdFactIntent } from "./household-facts.ts";
import { projectSemanticSpeech, projectSemanticText } from "./semantic-tokens.ts";

const origin = "https://yacht.example";
const modelConfig = {
  baseUrl: "http://stub.invalid/v1",
  model: "stub-model",
  apiKey: "synthetic-only",
};
function fixture(
  options: {
    replies?: ReturnType<typeof fauxAssistantMessage>[];
    configuredProvider?: boolean;
    auth?: (token: string, call: number) => boolean;
    interval?: number;
    deadline?: number;
    tokensPerSecond?: number;
    dir?: string;
    config?: () => PatchModelConfig | null;
    waitForFact?: (call: number) => Promise<void>;
    readFact?: (intent: HouseholdFactIntent) => HouseholdFactAnswer | Promise<HouseholdFactAnswer>;
    sessionNow?: () => number;
    sessionIdleTimeoutMs?: number;
    sessionMaxLifetimeMs?: number;
  } = {},
) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "yacht-pi-durable-"));
  const faux = fauxProvider({
    provider: "stub",
    models: [{ id: "stub-model", name: "Stub model" }],
    tokensPerSecond: options.tokensPerSecond ?? 50,
  });
  if (options.replies) faux.setResponses(options.replies);
  const models = createModels();
  models.setProvider(faux.provider);
  let authorizeCalls = 0;
  const runtime = createPatchDurableRuntime({
    databasePath: join(dir, "app.sqlite"),
    applicationOrigin: origin,
    ...(options.configuredProvider ? {} : { models }),
    readModelConfig: options.config ?? (() => modelConfig),
    authorize: async (token) => {
      authorizeCalls++;
      if (!options.auth?.(token, authorizeCalls) && options.auth) throw new Error("denied");
      return {
        token,
        householdId: "synthetic-household",
        identity: { issuer: "https://access.example", subject: token },
      };
    },
    readFact: async (_auth, intent) => {
      factsRead++;
      await options.waitForFact?.(factsRead);
      const customFact = await options.readFact?.(intent);
      if (customFact) return customFact;
      return {
        text: "Synthetic fact for " + intent + ".",
        source: { kind: "saved-plan", asOf: "2026-10-01", setupRevision: 1 },
      };
    },
    authorizationPollIntervalMs: options.interval ?? 15_000,
    ...(options.deadline ? { deadlineMs: options.deadline } : {}),
    sessionNow: options.sessionNow,
    sessionIdleTimeoutMs: options.sessionIdleTimeoutMs,
    sessionMaxLifetimeMs: options.sessionMaxLifetimeMs,
  });
  let factsRead = 0;
  return {
    dir,
    faux,
    runtime,
    get authorizeCalls() {
      return authorizeCalls;
    },
    get factsRead() {
      return factsRead;
    },
  };
}

test("configured private provider connects through the server transport with a synthetic stream", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit; body?: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ url, init, body });
    const events = [
      `data: ${JSON.stringify({
        id: "chatcmpl-synthetic",
        object: "chat.completion.chunk",
        created: 1,
        model: "stub-model",
        choices: [
          {
            index: 0,
            delta: { role: "assistant", content: "Synthetic configured answer." },
            finish_reason: null,
          },
        ],
      })}\n\n`,
      `data: ${JSON.stringify({
        id: "chatcmpl-synthetic",
        object: "chat.completion.chunk",
        created: 1,
        model: "stub-model",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      })}\n\n`,
      "data: [DONE]\n\n",
    ];
    return new Response(events.join(""), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  const f = fixture({ configuredProvider: true });
  try {
    const response = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "configured-provider-turn"),
    );
    assert.equal(response.status, 200);
    assert.match((await consume(response)).text, /Synthetic configured answer/);
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.ok(call);
    assert.equal(call.url, "http://stub.invalid/v1/chat/completions");
    assert.equal(call.init?.method, "POST");
    assert.equal(call.init?.redirect, "error");
    assert.equal(new Headers(call.init?.headers).get("authorization"), "Bearer synthetic-only");
    assert.equal(call.body?.model, "stub-model");
    assert.equal(call.body?.stream, true);
    assert.ok(Array.isArray(call.body?.messages));
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
});

test("long authorized tool reports reach the follow-up model request before a concise tagged answer", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { body: Record<string, unknown> }[] = [];
  const report = [
    "REPORT-FIRST-SENTINEL: Synthetic saved-plan context begins.",
    "A".repeat(11_000),
    "REPORT-MIDDLE-SENTINEL: Current reserve source remains authoritative.",
    "B".repeat(11_000),
    "REPORT-LAST-SENTINEL: Unique final report marker.",
  ].join(" ");
  assert.ok(report.length > 20_000);
  const answer =
    "The reserve is [[money|USD|1250.25]], last confirmed [[date|2026-10-15]]. Keep it protected for the next pay period.";
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ body });
    const requestIndex = calls.length;
    const id = requestIndex === 1 ? "chatcmpl-summary-tool" : "chatcmpl-summary-answer";
    const events =
      requestIndex === 1
        ? [
            `data: ${JSON.stringify({
              id,
              object: "chat.completion.chunk",
              created: 1,
              model: "synthetic",
              choices: [
                {
                  index: 0,
                  delta: {
                    role: "assistant",
                    tool_calls: [
                      {
                        index: 0,
                        id: "read-summary-1",
                        type: "function",
                        function: { name: "read_saved_plan", arguments: '{"intent":"summary"}' },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            })}\n\n`,
            `data: ${JSON.stringify({
              id,
              object: "chat.completion.chunk",
              created: 1,
              model: "synthetic",
              choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
            })}\n\n`,
            "data: [DONE]\n\n",
          ]
        : [
            `data: ${JSON.stringify({
              id,
              object: "chat.completion.chunk",
              created: 1,
              model: "synthetic",
              choices: [
                { index: 0, delta: { role: "assistant", content: answer }, finish_reason: null },
              ],
            })}\n\n`,
            `data: ${JSON.stringify({
              id,
              object: "chat.completion.chunk",
              created: 1,
              model: "synthetic",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })}\n\n`,
            "data: [DONE]\n\n",
          ];
    return new Response(events.join(""), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  const f = fixture({
    configuredProvider: true,
    readFact: (intent) => {
      assert.equal(intent, "summary");
      return {
        text: report,
        source: { kind: "saved-plan", asOf: "2026-10-15", setupRevision: 9 },
      };
    },
  });
  try {
    const response = await f.runtime.handle(
      request(
        "user-a",
        "What is the current reserve amount and when was it last confirmed? Please summarize.",
        "long-report-summary-turn",
      ),
    );
    assert.equal(response.status, 200);
    const streamed = await consume(response);
    assert.equal(calls.length, 2, "the model should make one tool call and one follow-up call");
    assert.equal(
      streamed.text,
      answer,
      "the complete final answer, including both value tags, reaches the stream",
    );

    const firstBodyText = JSON.stringify(calls[0]?.body);
    const followupBodyText = JSON.stringify(calls[1]?.body);
    for (const marker of [
      "REPORT-FIRST-SENTINEL",
      "REPORT-MIDDLE-SENTINEL",
      "REPORT-LAST-SENTINEL",
    ]) {
      assert.ok(
        followupBodyText.includes(marker),
        `follow-up model context must include ${marker}`,
      );
    }
    assert.ok(followupBodyText.includes(report), "the whole long report must reach the follow-up");
    assert.match(firstBodyText, /read_saved_plan/);
    assert.match(firstBodyText, /QUESTION-LED COMPRESSION/);
    assert.match(firstBodyText, /one to three short sentences/);
    assert.match(firstBodyText, /at most 80 spoken words/);
    assert.match(firstBodyText, /never cut a sentence/);
    assert.match(firstBodyText, /exact amounts/);
    assert.match(firstBodyText, /expected-versus-confirmed distinctions/);
    assert.match(followupBodyText, /What is the current reserve amount/);

    const projected = projectSemanticText(streamed.text, true);
    const spoken = projectSemanticSpeech(streamed.text);
    assert.equal(
      projected,
      "The reserve is USD 1250.25, last confirmed 2026-10-15. Keep it protected for the next pay period.",
    );
    assert.equal((projected.match(/[.!?](?=\s|$)/g) ?? []).length, 2);
    assert.ok(spoken.trim().split(/\s+/).length <= 80);
    assert.doesNotMatch(projected, /\[\[|\]\]|read_saved_plan|REPORT-/);
    assert.doesNotMatch(spoken, /\[\[|\]\]|read_saved_plan|REPORT-/);
    assert.doesNotMatch(streamed.text, /reasoning|tool_calls|read_saved_plan/);
    assert.equal(f.faux.state.callCount, 0);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
});

test("applies newly saved endpoint credentials and detected limits to the next durable turn", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; authorization: string | null; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization"),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const events = [
      `data: ${JSON.stringify({ id: "chatcmpl-synthetic", object: "chat.completion.chunk", created: 1, model: "synthetic", choices: [{ index: 0, delta: { role: "assistant", content: "Synthetic retuned answer." }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ id: "chatcmpl-synthetic", object: "chat.completion.chunk", created: 1, model: "synthetic", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ];
    return new Response(events.join(""), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  let currentConfig: PatchModelConfig = {
    baseUrl: "http://first.invalid/v1",
    model: "first-model",
    apiKey: "first-synthetic-key",
    temperature: 0.2,
    maxTokens: 256,
    contextWindow: 8_192,
    reasoning: true,
  };
  const f = fixture({ configuredProvider: true, config: () => currentConfig });
  try {
    const first = await f.runtime.handle(request("user-a", "Explain the plan", "tuning-turn-one"));
    assert.equal(first.status, 200);
    const conversationId = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(conversationId);
    await consume(first);

    currentConfig = {
      baseUrl: "http://second.invalid/v1",
      model: "second-model",
      apiKey: "second-synthetic-key",
      temperature: 1.1,
      maxTokens: 1_024,
      contextWindow: 16_384,
      reasoning: false,
    };
    const second = await f.runtime.handle(
      request("user-a", "Continue the plan", "tuning-turn-two", conversationId),
    );
    assert.equal(second.status, 200);
    await consume(second);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, "http://first.invalid/v1/chat/completions");
    assert.equal(calls[0]?.authorization, "Bearer first-synthetic-key");
    assert.equal(calls[0]?.body.model, "first-model");
    assert.equal(calls[0]?.body.temperature, 0.2);
    assert.equal(calls[0]?.body.max_completion_tokens ?? calls[0]?.body.max_tokens, 256);
    assert.equal(calls[1]?.url, "http://second.invalid/v1/chat/completions");
    assert.equal(calls[1]?.authorization, "Bearer second-synthetic-key");
    assert.equal(calls[1]?.body.model, "second-model");
    assert.equal(calls[1]?.body.temperature, 1.1);
    assert.equal(calls[1]?.body.max_completion_tokens ?? calls[1]?.body.max_tokens, 1_024);
  } finally {
    await f.runtime.close();
    const persisted = readFileSync(join(f.dir, "app.sqlite"));
    assert.equal(persisted.includes(Buffer.from("first-synthetic-key")), false);
    assert.equal(persisted.includes(Buffer.from("second-synthetic-key")), false);
    rmSync(f.dir, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
});

test("maps advertised effort values exactly on each call and preserves the conversation context", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Record<string, unknown>[] = [];
  globalThis.fetch = async (_input, init) => {
    calls.push(JSON.parse(String(init?.body)));
    return new Response(
      `data: ${JSON.stringify({ id: "synthetic", choices: [{ index: 0, delta: { role: "assistant", content: "Synthetic remembered answer." }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "synthetic", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  let config: PatchModelConfig = {
    ...modelConfig,
    reasoning: true,
    contextWindow: 4_096,
    maxTokens: 8_192,
  };
  const f = fixture({ configuredProvider: true, config: () => config });
  try {
    let conversationId: string | undefined;
    const efforts = ["xhigh", "max", "ultra", "none", undefined];
    for (const [index, effort] of efforts.entries()) {
      config = { ...config, reasoningEffort: effort };
      const response = await f.runtime.handle(
        request("user-a", `Remember synthetic goal ${index}`, `effort-${index}`, conversationId),
      );
      assert.equal(response.status, 200);
      conversationId = response.headers.get("X-Patch-Conversation-Id") ?? undefined;
      await consume(response);
      const call = calls[index];
      assert.ok(call);
      assert.equal(call.reasoning_effort, effort);
      assert.equal(call.max_completion_tokens ?? call.max_tokens, 1_024);
      if (index > 0) {
        assert.match(JSON.stringify(call.messages), /Remember synthetic goal 0/);
        assert.match(JSON.stringify(call.messages), /Synthetic remembered answer/);
      }
    }
    assert.equal(calls.length, efforts.length);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
});

test("context budgets leave room for compaction and output across small and large models", () => {
  for (const context of [1_024, 4_096, 8_192, 32_000, 131_072, 1_000_000]) {
    for (const output of [128, 512, 8_192, 131_072]) {
      const budget = patchContextBudget(context, output);
      assert.ok(budget.maxTokens > 0 && budget.maxTokens <= output);
      assert.ok(budget.maxTokens < budget.compaction.reserveTokens);
      assert.ok(budget.compaction.keepRecentTokens + budget.compaction.reserveTokens < context);
      assert.equal(budget.compaction.backgroundTokens, 0);
    }
  }
});

test("keeps an in-flight tool follow-up on its captured provider while a new config is saved", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; authorization: string | null; model: unknown }[] = [];
  let releaseTool!: () => void;
  let markToolStarted!: () => void;
  const toolGate = new Promise<void>((resolve) => (releaseTool = resolve));
  const toolStarted = new Promise<void>((resolve) => (markToolStarted = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization"),
      model: body.model,
    });
    const isFirstModelCall = calls.length === 1;
    const events = isFirstModelCall
      ? [
          `data: ${JSON.stringify({ id: "chatcmpl-tool", object: "chat.completion.chunk", created: 1, model: "initial-model", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "read-plan-1", type: "function", function: { name: "read_saved_plan", arguments: '{"intent":"budget"}' } }] }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ id: "chatcmpl-tool", object: "chat.completion.chunk", created: 1, model: "initial-model", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
          "data: [DONE]\n\n",
        ]
      : [
          `data: ${JSON.stringify({ id: "chatcmpl-answer", object: "chat.completion.chunk", created: 1, model: "initial-model", choices: [{ index: 0, delta: { role: "assistant", content: "Synthetic follow-up answer." }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ id: "chatcmpl-answer", object: "chat.completion.chunk", created: 1, model: "initial-model", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
          "data: [DONE]\n\n",
        ];
    return new Response(events.join(""), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  let currentConfig: PatchModelConfig = {
    baseUrl: "http://captured.invalid/v1",
    model: "captured-model",
    apiKey: "captured-key",
  };
  const f = fixture({
    configuredProvider: true,
    config: () => currentConfig,
    waitForFact: async (call) => {
      if (call > 1) {
        markToolStarted();
        await toolGate;
      }
    },
  });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Read my budget", "captured-config-turn"),
    );
    assert.equal(first.status, 200);
    const conversationId = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(conversationId);
    const firstBody = consume(first);
    await toolStarted;

    currentConfig = {
      baseUrl: "http://newly-saved.invalid/v1",
      model: "new-model",
      apiKey: "new-key",
    };
    const replay = await f.runtime.handle(
      request("user-a", "Read my budget", "captured-config-turn", conversationId),
    );
    assert.ok(replay.status === 200 || replay.status === 403);
    const replayBody = replay.status === 200 ? consume(replay) : undefined;
    const busy = await f.runtime.handle(request("user-a", "Another question", "busy-during-tool"));
    assert.equal(busy.status, 429);
    releaseTool();
    assert.equal((await firstBody).text, "Synthetic follow-up answer.");
    if (replayBody) await replayBody;
    assert.equal(calls.length, 2);
    assert.deepEqual(
      calls.map((call) => [call.url, call.authorization, call.model]),
      [
        ["http://captured.invalid/v1/chat/completions", "Bearer captured-key", "captured-model"],
        ["http://captured.invalid/v1/chat/completions", "Bearer captured-key", "captured-model"],
      ],
    );

    const next = await f.runtime.handle(
      request("user-a", "Now use the new model", "new-config-turn"),
    );
    assert.equal(next.status, 200);
    await consume(next);
    assert.equal(calls[2]?.url, "http://newly-saved.invalid/v1/chat/completions");
    assert.equal(calls[2]?.authorization, "Bearer new-key");
    assert.equal(calls[2]?.model, "new-model");
    await f.runtime.close();
    const persisted = readFileSync(join(f.dir, "app.sqlite"));
    for (const secret of ["captured-key", "new-key"])
      assert.equal(persisted.includes(Buffer.from(secret)), false);
  } finally {
    releaseTool();
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
});
function request(token: string, input: string, requestId: string, conversationId?: string) {
  return new Request("https://yacht.example/api/assistant/chat", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "cf-access-jwt-assertion": token,
    },
    body: JSON.stringify({ input, requestId, ...(conversationId ? { conversationId } : {}) }),
  });
}
function historyRequest(token: string, conversationId: string) {
  return new Request("https://yacht.example/api/assistant/chat", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "cf-access-jwt-assertion": token,
    },
    body: JSON.stringify({ action: "history", conversationId }),
  });
}

function dismissRequest(token: string, conversationId: string) {
  return new Request(origin + "/api/assistant/chat", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "cf-access-jwt-assertion": token },
    body: JSON.stringify({ action: "dismiss", conversationId }),
  });
}

test("dismissal ends only the caller's Patch session and physically removes its transcript and receipts", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage("Synthetic short answer."),
      fauxAssistantMessage("Synthetic fresh answer."),
    ],
  });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Synthetic short session", "dismiss-first"),
    );
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    await consume(first);
    assert.equal((await f.runtime.handle(dismissRequest("user-b", id))).status, 404);
    assert.equal((await f.runtime.handle(historyRequest("user-a", id))).status, 200);
    assert.equal((await f.runtime.handle(dismissRequest("user-a", id))).status, 204);
    assert.equal((await f.runtime.handle(historyRequest("user-a", id))).status, 404);
    assert.equal(
      (await f.runtime.handle(request("user-a", "Continue", "ended-followup", id))).status,
      404,
    );
    const db = new DatabaseSync(join(f.dir, "app.sqlite"), { readOnly: true });
    try {
      for (const table of [
        "conversations",
        "entries",
        "tasks",
        "submissions",
        "documents",
        "document_revisions",
        "record_ids",
        "yacht_patch_sessions",
      ]) {
        const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
        assert.equal(row?.count, 0, `${table} must not retain the dismissed session`);
      }
    } finally {
      db.close();
    }
    const fresh = await f.runtime.handle(
      request("user-a", "New synthetic session", "dismiss-first"),
    );
    assert.equal(fresh.status, 200);
    assert.notEqual(fresh.headers.get("X-Patch-Conversation-Id"), id);
    await consume(fresh);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("idle expiry survives restart and cannot be prolonged past the maximum session lifetime", async () => {
  let now = 10_000;
  const f = fixture({
    replies: [fauxAssistantMessage("Synthetic cached answer.")],
    sessionNow: () => now,
    sessionIdleTimeoutMs: 100,
    sessionMaxLifetimeMs: 250,
  });
  let reopened: ReturnType<typeof fixture> | undefined;
  try {
    const first = await f.runtime.handle(request("user-a", "Synthetic cache", "cache-first"));
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    await consume(first);
    now += 90;
    assert.equal((await f.runtime.handle(historyRequest("user-a", id))).status, 200);
    await f.runtime.close();
    reopened = fixture({
      dir: f.dir,
      replies: [fauxAssistantMessage("Synthetic new answer.")],
      sessionNow: () => now,
      sessionIdleTimeoutMs: 100,
      sessionMaxLifetimeMs: 250,
    });
    now += 90;
    assert.equal((await reopened.runtime.handle(historyRequest("user-a", id))).status, 200);
    now += 80;
    assert.equal((await reopened.runtime.handle(historyRequest("user-a", id))).status, 404);
    const next = await reopened.runtime.handle(request("user-a", "New cache", "cache-next"));
    const nextId = next.headers.get("X-Patch-Conversation-Id");
    assert.ok(nextId);
    await consume(next);
    now += 101;
    assert.equal((await reopened.runtime.handle(historyRequest("user-a", nextId))).status, 404);
  } finally {
    await reopened?.runtime.close();
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("dismissal aborts an active reply before purging and releases inference for a fresh session", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage("A slow synthetic answer that should be interrupted."),
      fauxAssistantMessage("Fresh answer."),
    ],
    tokensPerSecond: 8,
  });
  try {
    const response = await f.runtime.handle(
      request("user-a", "Synthetic active session", "dismiss-active"),
    );
    const id = response.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    const completion = Promise.allSettled([consume(response)]);
    assert.equal((await f.runtime.handle(dismissRequest("user-a", id))).status, 204);
    await completion;
    assert.equal((await f.runtime.handle(historyRequest("user-a", id))).status, 404);
    const fresh = await f.runtime.handle(
      request("user-a", "Synthetic fresh session", "after-active-dismiss"),
    );
    assert.equal(fresh.status, 200);
    await consume(fresh);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});
async function consume(response: Response) {
  let conversationId: string | undefined;
  let text = "";
  for await (const delta of parseDurableChatStream(response.body, {
    onConversationId(id) {
      conversationId = id;
    },
  }))
    text += delta;
  return { conversationId, text };
}

test("persists a transcript, resumes the same conversation after restart, and replays a stable request id once", async () => {
  const f = fixture({ replies: [fauxAssistantMessage("Synthetic answer.")] });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "stable-turn-1"),
    );
    assert.equal(first.status, 200);
    const conversationId = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(conversationId);
    const firstBody = await consume(first);
    assert.equal(firstBody.conversationId, conversationId);
    assert.equal(firstBody.text, "Synthetic answer.");
    await f.runtime.close();

    const replacement = fixture({ dir: f.dir });
    try {
      // Reopen the same app database with a newly authenticated principal. No token is loaded from storage.
      const second = await replacement.runtime.handle(
        request("user-a", "Explain my saved plan", "stable-turn-1", conversationId),
      );
      assert.equal(second.status, 200);
      const secondBody = await consume(second);
      assert.equal(secondBody.conversationId, conversationId);
      assert.equal(secondBody.text, "Synthetic answer.");
      assert.equal(replacement.faux.state.callCount, 0);
    } finally {
      await replacement.runtime.close();
      rmSync(replacement.dir, { recursive: true, force: true });
    }
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("history preserves a full long assistant reply and semantic token across restart", async () => {
  const answer = `Synthetic opening. ${"kept through history. ".repeat(1700)} [[money|USD|123.45]] Synthetic suffix unique-end.`;
  assert.ok(answer.length > 32_000);
  const f = fixture({ replies: [fauxAssistantMessage(answer)], tokensPerSecond: 100_000 });
  let replacement: ReturnType<typeof fixture> | undefined;
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "long-history-turn"),
    );
    assert.equal(first.status, 200);
    const conversationId = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(conversationId);
    assert.equal((await consume(first)).text, answer);
    await f.runtime.close();

    replacement = fixture({ dir: f.dir });
    const restored = await replacement.runtime.handle(historyRequest("user-a", conversationId));
    assert.equal(restored.status, 200);
    const history = await restored.json();
    assert.deepEqual(history.messages, [
      { role: "user", content: "Explain my saved plan" },
      { role: "assistant", content: answer },
    ]);
    assert.equal(replacement.faux.state.callCount, 0);
  } finally {
    await replacement?.runtime.close();
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("does not replay cached assistant text if membership is revoked before stream emission", async () => {
  const f = fixture({ replies: [fauxAssistantMessage("Synthetic private answer.")] });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "replay-auth-turn"),
    );
    assert.equal(first.status, 200);
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    assert.equal((await consume(first)).text, "Synthetic private answer.");
    await f.runtime.close();

    const replacement = fixture({ dir: f.dir, auth: (_token, call) => call < 3 });
    try {
      const replay = await replacement.runtime.handle(
        request("user-a", "Explain my saved plan", "replay-auth-turn", id),
      );
      assert.equal(replay.status, 200);
      // The first two checks admit the request; the third runs immediately before cached stream text.
      await assert.rejects(consume(replay), /Patch could not finish/);
      assert.equal(replacement.faux.state.callCount, 0);
    } finally {
      await replacement.runtime.close();
      rmSync(replacement.dir, { recursive: true, force: true });
    }
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("recovers a first submission by scoped request receipt when its conversation ID was lost", async () => {
  const f = fixture({ replies: [fauxAssistantMessage("Synthetic first answer.")] });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "lost-response-turn"),
    );
    assert.equal(first.status, 200);
    const original = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(original);
    assert.equal((await consume(first)).text, "Synthetic first answer.");
    await f.runtime.close();

    const replacement = fixture({ dir: f.dir });
    try {
      // Simulate losing the first response before either the conversation ID header or stream arrived.
      const recovered = await replacement.runtime.handle(
        request("user-a", "Explain my saved plan", "lost-response-turn"),
      );
      assert.equal(recovered.status, 200);
      assert.equal(recovered.headers.get("X-Patch-Conversation-Id"), original);
      const replay = await consume(recovered);
      assert.equal(replay.conversationId, original);
      assert.equal(replay.text, "Synthetic first answer.");
      assert.equal(
        replacement.faux.state.callCount,
        0,
        "recovery replays durable output without another inference call",
      );

      const conflict = await replacement.runtime.handle(
        request("user-a", "A different message", "lost-response-turn"),
      );
      assert.equal(conflict.status, 409);
    } finally {
      await replacement.runtime.close();
      rmSync(replacement.dir, { recursive: true, force: true });
    }
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("recovers an admitted but interrupted generation after a real process crash", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-pi-crash-recovery-"));
  const child = spawn(
    process.execPath,
    ["--experimental-strip-types", "packages/agent/pi-durable-crash-worker.mjs", dir],
    {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const childExit = once(child, "exit");
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = (await Promise.race([
      once(child.stdout, "data"),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`Crash worker did not admit request: ${stderr}`)),
          10_000,
        );
      }),
    ])) as [Buffer];
    if (timeout) clearTimeout(timeout);
    const originalId = String(ready[0]).trim();
    assert.match(originalId, /^[1-9]\d{0,15}$/);
    child.kill("SIGKILL");
    await childExit;

    const replacement = fixture({
      dir,
      replies: [fauxAssistantMessage("Synthetic response after process recovery.")],
    });
    try {
      const recovered = await replacement.runtime.handle(
        request("user-a", "Explain my saved plan", "crash-recovery-turn"),
      );
      assert.equal(recovered.status, 200);
      assert.equal(recovered.headers.get("X-Patch-Conversation-Id"), originalId);
      const body = await consume(recovered);
      assert.equal(body.conversationId, originalId);
      assert.ok(body.text.length > 5, "the recovered durable turn returns visible text");
    } finally {
      await replacement.runtime.close();
    }
  } finally {
    if (timeout) clearTimeout(timeout);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
    await childExit;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects cross-principal resume without revealing whether another conversation exists", async () => {
  const f = fixture({ replies: [fauxAssistantMessage("Synthetic answer.")] });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "isolation-turn"),
    );
    const id = first.headers.get("X-Patch-Conversation-Id");
    await consume(first);
    assert.ok(id);
    const history = await f.runtime.handle(historyRequest("user-a", id));
    assert.equal(history.status, 200);
    const transcript = await history.json();
    assert.equal(transcript.conversationId, id);
    assert.deepEqual(
      transcript.messages.map((message: { role: string; content: string }) => message.role),
      ["user", "assistant"],
    );
    assert.match(transcript.messages[1]!.content, /Synthetic answer/);
    const other = await f.runtime.handle(request("user-b", "Continue", "other-turn", id));
    assert.equal(other.status, 404);
    assert.doesNotMatch(await other.text(), /user-a|Synthetic answer/);
    const privateHistory = await f.runtime.handle(historyRequest("user-b", id));
    assert.equal(privateHistory.status, 404);
    assert.doesNotMatch(await privateHistory.text(), /user-a|Synthetic answer/);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("an invited household member can use Patch while conversation history stays principal-scoped", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage("Synthetic member-only answer."),
      fauxAssistantMessage("Synthetic member follow-up."),
    ],
  });
  try {
    const first = await f.runtime.handle(
      request("invited-member", "Explain my household plan", "member-owned-turn"),
    );
    assert.equal(first.status, 200);
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    assert.match((await consume(first)).text, /Synthetic member-only answer/);

    const memberHistory = await f.runtime.handle(historyRequest("invited-member", id));
    assert.equal(memberHistory.status, 200);
    assert.equal((await memberHistory.json()).conversationId, id);

    const ownerHistory = await f.runtime.handle(historyRequest("user-a", id));
    assert.equal(ownerHistory.status, 404);
    assert.doesNotMatch(await ownerHistory.text(), /member-only|invited-member/);
    const ownerResume = await f.runtime.handle(
      request("user-a", "Continue the member conversation", "owner-cross-member-turn", id),
    );
    assert.equal(ownerResume.status, 404);

    const memberFollowUp = await f.runtime.handle(
      request("invited-member", "Continue my plan", "member-follow-up", id),
    );
    assert.equal(memberFollowUp.status, 200);
    await consume(memberFollowUp);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("a rejected resume cannot replace or stop another principal's active stream", async () => {
  const f = fixture({
    replies: [fauxAssistantMessage("The original authorized response remains intact.")],
    tokensPerSecond: 12,
  });
  try {
    const first = await f.runtime.handle(
      request("user-a", "Explain my saved plan", "active-owner-turn"),
    );
    assert.equal(first.status, 200);
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    const originalStream = consume(first);

    const unauthorized = await f.runtime.handle(
      request("user-b", "Take over", "attacker-turn", id),
    );
    assert.equal(unauthorized.status, 404);
    const conflicting = await f.runtime.handle(
      request("user-a", "Another question", "different-active-turn", id),
    );
    assert.equal(conflicting.status, 429);

    const result = await originalStream;
    assert.equal(result.conversationId, id);
    assert.match(result.text, /The original authorized response/);
    // Let the stream's completion finalizer release the shared inference reservation.
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("registers the shared bounded plan-read operation and rechecks authorization before reading", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage([fauxToolCall("read_saved_plan", { intent: "budget" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("The saved plan fact is available."),
    ],
  });
  try {
    const response = await f.runtime.handle(request("user-a", "What is my budget?", "facts-turn"));
    const body = await consume(response);
    assert.equal(response.status, 200);
    assert.match(body.text, /saved plan fact/);
    assert.ok(f.authorizeCalls >= 3, "tool work reauthorizes the same verified principal");
    assert.ok(
      f.factsRead >= 2,
      "authorized prompt facts and tool reads use the shared fact service",
    );
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("denies a conversation after membership is revoked during its stream", async () => {
  let valid = true;
  const f = fixture({
    replies: [
      fauxAssistantMessage(
        "A deliberately long synthetic response that leaves the stream open briefly.",
      ),
    ],
    auth: () => valid,
    interval: 5,
    tokensPerSecond: 1,
  });
  try {
    const response = await f.runtime.handle(request("user-a", "Explain my plan", "revoked-turn"));
    valid = false;
    await assert.rejects(consume(response), /Patch could not finish/);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("a disconnected generation reaches its deadline and releases capacity after cancellation", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage("A long synthetic response. ".repeat(60)),
      fauxAssistantMessage("OK"),
    ],
    tokensPerSecond: 50,
    deadline: 250,
  });
  try {
    const first = await f.runtime.handle(request("user-a", "Explain the plan", "deadline-first"));
    assert.equal(first.status, 200);
    await first.body!.cancel();
    assert.equal((await f.runtime.handle(request("user-a", "Next", "deadline-next"))).status, 429);
    let next: Response | undefined;
    for (let attempt = 0; attempt < 60; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      next = await f.runtime.handle(request("user-a", "Next", "deadline-next"));
      if (next.status !== 429) break;
    }
    assert.equal(next?.status, 200, "cancelled generation must release the only inference slot");
    assert.ok(next);
    assert.equal((await consume(next)).text, "OK");
    assert.equal(f.faux.state.callCount, 2, "busy requests must not run or queue inference");
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("returns an explicit busy response instead of queuing a second inference", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage(
        "A synthetic response long enough to hold the only inference slot briefly.",
      ),
    ],
  });
  try {
    const firstPromise = f.runtime.handle(request("user-a", "Explain the plan", "busy-1"));
    const first = await firstPromise;
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    const second = await f.runtime.handle(request("user-b", "Explain a plan", "busy-2"));
    assert.equal(second.status, 429);
    await consume(first);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("closing an active runtime drains inference and releases its process reservation", async () => {
  const f = fixture({ replies: [fauxAssistantMessage("Long synthetic response. ".repeat(80))] });
  const replacement = fixture({ replies: [fauxAssistantMessage("Replacement ready.")] });
  try {
    const first = await f.runtime.handle(request("user-a", "Explain the plan", "closing-turn"));
    assert.equal(first.status, 200);
    await first.body!.cancel();
    await f.runtime.close();
    const next = await replacement.runtime.handle(request("user-a", "Next", "replacement-turn"));
    assert.equal(next.status, 200);
    assert.equal((await consume(next)).text, "Replacement ready.");
  } finally {
    await f.runtime.close();
    await replacement.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
    rmSync(replacement.dir, { recursive: true, force: true });
  }
});

for (const stopReason of ["length", "aborted", "error"] as const) {
  test(`restored ${stopReason} answers retain their incomplete status`, async () => {
    const f = fixture({
      replies: [fauxAssistantMessage("Partial synthetic answer.", { stopReason })],
    });
    try {
      const response = await f.runtime.handle(
        request("user-a", "Explain", `incomplete-${stopReason}`),
      );
      const id = response.headers.get("X-Patch-Conversation-Id");
      assert.ok(id);
      // An interrupted stream may end with an error; the persisted transcript is still recoverable.
      await assert.rejects(consume(response), /Patch could not finish/);
      const history = await f.runtime.handle(historyRequest("user-a", id));
      assert.equal(history.status, 200);
      const transcript = await history.json();
      const answer = transcript.messages.find(
        (message: { role: string }) => message.role === "assistant",
      );
      assert.ok(answer);
      assert.equal(answer.incompleteReason, stopReason);
    } finally {
      await f.runtime.close();
      rmSync(f.dir, { recursive: true, force: true });
    }
  });
}

test("Stop respects conversation ownership and admits a fresh follow-up after cancellation", async () => {
  const f = fixture({
    replies: [
      fauxAssistantMessage("Long synthetic response. ".repeat(80)),
      fauxAssistantMessage("Follow-up ready."),
    ],
  });
  try {
    const first = await f.runtime.handle(request("user-a", "Explain", "stop-first"));
    const id = first.headers.get("X-Patch-Conversation-Id");
    assert.ok(id);
    const firstResult = consume(first).then(
      () => "complete",
      () => "incomplete",
    );
    const until = Date.now() + 2000;
    while (!f.faux.state.callCount && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(f.faux.state.callCount, 1);
    const stop = (token: string) =>
      f.runtime.handle(
        new Request(`${origin}/api/assistant/chat`, {
          method: "DELETE",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "cf-access-jwt-assertion": token,
          },
          body: JSON.stringify({ conversationId: id }),
        }),
      );
    assert.equal((await stop("user-b")).status, 404);
    assert.equal(
      (await f.runtime.handle(request("user-b", "Explain", "busy-after-denial"))).status,
      429,
    );
    assert.equal((await stop("user-a")).status, 204);
    assert.equal(await firstResult, "incomplete");
    const stoppedHistory = await f.runtime.handle(historyRequest("user-a", id));
    const transcript = await stoppedHistory.json();
    const stoppedAnswer = transcript.messages.find(
      (message: { role: string }) => message.role === "assistant",
    );
    assert.ok(stoppedAnswer, "Stop before the first token must survive history restoration");
    assert.equal(stoppedAnswer.incompleteReason, "aborted");
    const next = await f.runtime.handle(request("user-a", "Continue", "stop-followup", id));
    assert.equal(next.status, 200);
    assert.equal((await consume(next)).text, "Follow-up ready.");
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("a complete answer larger than one transport delta reaches the browser intact", async () => {
  const text = "word ".repeat(3400);
  const f = fixture({ replies: [fauxAssistantMessage(text)], tokensPerSecond: 1_000_000 });
  try {
    const reply = await f.runtime.handle(
      request("user-a", "Explain the synthetic plan", "large-answer"),
    );
    assert.equal((await consume(reply)).text, text);
  } finally {
    await f.runtime.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});
