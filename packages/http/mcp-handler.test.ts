import assert from "node:assert/strict";
import test from "node:test";

import type { HouseholdFactAnswer, HouseholdFactIntent } from "../agent/household-facts.ts";
import { createYachtMcpHandler } from "./mcp-handler.ts";

const origin = "https://app.test";
const token = `yca_${"a".repeat(43)}`;
const rpcHeaders = {
  accept: "application/json, text/event-stream",
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  "mcp-protocol-version": "2025-06-18",
  origin,
};

function rpcRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/mcp`, {
    method: "POST",
    headers: { ...rpcHeaders, ...headers },
    body: JSON.stringify(body),
  });
}

async function rpcMessage(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  assert.ok(data, `expected an MCP event, got: ${text}`);
  return JSON.parse(data.slice("data: ".length)) as Record<string, unknown>;
}

function fixture(
  readPlan: (token: string, intent: HouseholdFactIntent) => Promise<HouseholdFactAnswer>,
) {
  return createYachtMcpHandler({
    applicationOrigin: origin,
    authorize: async (accessToken) => {
      assert.equal(accessToken, token);
      return { agentId: "agent-a", expiresAt: Math.floor(Date.now() / 1000) + 3600 };
    },
    readPlan,
  });
}

test("serves stateless initialize, tools/list, and tools/call over the legacy HTTP lifecycle", async () => {
  const calls: { token: string; intent: string }[] = [];
  const handler = fixture(async (accessToken, intent) => {
    calls.push({ token: accessToken, intent });
    return {
      text: "Saved summary",
      source: { kind: "saved-plan", asOf: "2028-04-01T00:00:00.000Z", setupRevision: 7 },
    };
  });

  try {
    const initialize = await handler.fetch(
      rpcRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1" },
        },
      }),
    );
    assert.equal(initialize.status, 200);
    assert.equal(initialize.headers.get("mcp-session-id"), null);
    const initialized = await rpcMessage(initialize);
    assert.equal(initialized.id, 1);
    assert.equal((initialized.result as { protocolVersion: string }).protocolVersion, "2025-06-18");

    const listed = await handler.fetch(
      rpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    );
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get("mcp-session-id"), null);
    const tools = (await rpcMessage(listed)).result as { tools: { name: string }[] };
    assert.deepEqual(
      tools.tools.map((tool) => tool.name),
      ["read_saved_plan"],
    );

    const called = await handler.fetch(
      rpcRequest({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "read_saved_plan", arguments: { intent: "summary" } },
      }),
    );
    assert.equal(called.status, 200);
    const result = (await rpcMessage(called)).result as {
      content: { type: string; text: string }[];
      structuredContent: { text: string; source: { asOf: string; setupRevision: number } };
    };
    assert.equal(result.content[0]?.text, "Saved summary");
    assert.deepEqual(result.structuredContent.source, {
      kind: "saved-plan",
      asOf: "2028-04-01T00:00:00.000Z",
      setupRevision: 7,
    });
    assert.deepEqual(calls, [{ token, intent: "summary" }]);
  } finally {
    await handler.close();
  }
});

test("read_saved_plan shares the budget and debt facts with browser Patch", async () => {
  const calls: string[] = [];
  const handler = fixture(async (_token, intent) => {
    calls.push(intent);
    return intent === "debt"
      ? {
          text: "Debt allocation",
          source: { kind: "household-strategy" as const, strategyRevision: 3 },
        }
      : {
          text: "Budget allocation",
          source: { kind: "household-strategy" as const, strategyRevision: 3 },
        };
  });
  try {
    const response = await handler.fetch(
      rpcRequest({
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: { name: "read_saved_plan", arguments: { intent: "debt" } },
      }),
    );
    assert.equal(response.status, 200);
    const result = (await rpcMessage(response)).result as {
      structuredContent: { text: string; source: { kind: string; strategyRevision: number } };
    };
    assert.equal(result.structuredContent.text, "Debt allocation");
    assert.deepEqual(result.structuredContent.source, {
      kind: "household-strategy",
      strategyRevision: 3,
    });
    assert.deepEqual(calls, ["debt"]);
  } finally {
    await handler.close();
  }
});

test("read_saved_plan returns card and investment coverage provenance through MCP", async () => {
  const answers: Record<string, HouseholdFactAnswer> = {
    debt: {
      text: "Saved debt allocation with statement-backed payoff facts.",
      source: {
        kind: "household-credit-card-plan",
        strategyRevision: 9,
        statements: [{ accountId: "card-a", statementRevision: 4 }],
      },
    } as HouseholdFactAnswer,
    "investment-signals": {
      text: "One saved investment condition is met.",
      source: {
        kind: "saved-investment-signals",
        evaluatedAt: "2026-10-01T15:00:00.000Z",
        rules: [
          { ruleId: "rule-a", ruleRevision: 2, lotId: "lot-a", quoteId: "quote-a", status: "met" },
        ],
      },
    },
    "month-end": {
      text: "Saved owner-reconciled proposal for September.",
      source: {
        kind: "saved-month-end-review",
        month: "2026-09",
        revision: 2,
        createdAt: "2026-10-01T12:00:00.000Z",
        evidence: [
          {
            category: "reserves",
            sourceId: "goal-policy:4",
            revision: 4,
            provenance: "Configured reserve minimums",
          },
        ],
        coverage: { cashAccounts: "complete" },
        reconciliationFlags: [],
        unavailableReasons: [],
      },
    },
    "investment-coverage": {
      text: "Coverage estimate based on the saved strategy and recorded observations.",
      source: {
        kind: "saved-investment-coverage",
        strategyRevision: 9,
        mortgageStatementRevision: 2,
        goalRevision: 5,
        evaluatedAt: "2026-10-01T15:00:00.000Z",
        saleOn: "2026-10-15",
        quoteObservations: [
          {
            observedAt: "2026-10-01T14:59:00.000Z",
            metadataRevision: 3,
            taxAssumptionsRevision: 6,
            ruleRevision: null,
          },
        ],
      },
    } as HouseholdFactAnswer,
  };
  const handler = fixture(async (_token, intent) => answers[intent]);
  try {
    const listed = await handler.fetch(
      rpcRequest({ jsonrpc: "2.0", id: 40, method: "tools/list", params: {} }),
    );
    const tools = (await rpcMessage(listed)).result as {
      tools: { name: string; annotations?: { readOnlyHint?: boolean } }[];
    };
    const readTool = tools.tools.find((tool) => tool.name === "read_saved_plan");
    assert.equal(readTool?.annotations?.readOnlyHint, true);

    for (const intent of [
      "debt",
      "investment-coverage",
      "investment-signals",
      "month-end",
    ] as const) {
      const response = await handler.fetch(
        rpcRequest({
          jsonrpc: "2.0",
          id: intent === "debt" ? 41 : 42,
          method: "tools/call",
          params: { name: "read_saved_plan", arguments: { intent } },
        }),
      );
      assert.equal(response.status, 200);
      const result = (await rpcMessage(response)).result as {
        structuredContent: HouseholdFactAnswer;
      };
      assert.deepEqual(result.structuredContent, answers[intent]);
    }
  } finally {
    await handler.close();
  }
});

test("requires bearer authentication and rejects host or origin mismatches", async () => {
  const handler = fixture(async () => ({
    text: "unused",
    source: { kind: "saved-plan" as const, asOf: null, setupRevision: null },
  }));
  try {
    const missing = await handler.fetch(
      rpcRequest({ jsonrpc: "2.0", id: 1, method: "initialize" }, { authorization: "" }),
    );
    assert.equal(missing.status, 401);
    assert.match(await missing.text(), /invalid_token/);

    const wrongOrigin = await handler.fetch(
      rpcRequest(
        { jsonrpc: "2.0", id: 2, method: "initialize" },
        { origin: "https://elsewhere.test" },
      ),
    );
    assert.equal(wrongOrigin.status, 403);
    assert.match(await wrongOrigin.text(), /Request origin not permitted/);

    const wrongHost = await handler.fetch(
      new Request("https://elsewhere.test/mcp", {
        method: "POST",
        headers: rpcHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "initialize" }),
      }),
    );
    assert.equal(wrongHost.status, 403);
    assert.match(await wrongHost.text(), /Request origin not permitted/);
  } finally {
    await handler.close();
  }
});

test("bounds and parses JSON bodies before handing them to MCP", async () => {
  const handler = fixture(async () => ({
    text: "unused",
    source: { kind: "saved-plan" as const, asOf: null, setupRevision: null },
  }));
  try {
    const malformed = await handler.fetch(
      new Request(`${origin}/mcp`, {
        method: "POST",
        headers: rpcHeaders,
        body: "{",
      }),
    );
    assert.equal(malformed.status, 400);
    assert.match(await malformed.text(), /Parse error: Invalid JSON/);

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(65_537));
        controller.close();
      },
    });
    const oversized = await handler.fetch(
      new Request(`${origin}/mcp`, {
        method: "POST",
        headers: rpcHeaders,
        body,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
    );
    assert.equal(oversized.status, 413);
    assert.match(await oversized.text(), /Request too large/);
  } finally {
    await handler.close();
  }
});

test("rejects strict unknown tool arguments before reading the plan", async () => {
  let reads = 0;
  const handler = fixture(async () => {
    reads++;
    return {
      text: "private plan result",
      source: { kind: "saved-plan" as const, asOf: null, setupRevision: null },
    };
  });
  try {
    const response = await handler.fetch(
      rpcRequest({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "read_saved_plan", arguments: { intent: "summary", extra: "forged" } },
      }),
    );
    const message = await rpcMessage(response);
    const result = message.result as { isError: boolean; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /Invalid arguments for tool read_saved_plan/);
    assert.match(result.content[0]?.text ?? "", /Unrecognized key/);
    assert.equal(reads, 0);
  } finally {
    await handler.close();
  }
});

test("sanitizes tool failures while preserving the exact authorized callback inputs", async () => {
  const handler = fixture(async (accessToken, intent) => {
    assert.equal(accessToken, token);
    assert.equal(intent, "payday");
    throw new Error("private database and household details");
  });
  try {
    const response = await handler.fetch(
      rpcRequest({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "read_saved_plan", arguments: { intent: "payday" } },
      }),
    );
    const message = await rpcMessage(response);
    const result = message.result as { isError: boolean; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.equal(result.content[0]?.text, "Saved plan facts are temporarily unavailable.");
    assert.doesNotMatch(result.content[0]?.text ?? "", /private|household/);
  } finally {
    await handler.close();
  }
});
