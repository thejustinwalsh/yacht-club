import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { generateAgentCredential } from "../security/agent-credential.ts";
import { openStorage } from "../storage/index.ts";
import { createApplicationRuntime } from "./runtime.ts";

const origin = "https://mcp.test";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const agentIdentity = { issuer, subject: "synthetic-agent" };

const known = <T>(value: T) => ({ status: "known" as const, value });
const completeDraft = (): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2028-04-01"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([
    {
      id: "income",
      label: "Synthetic paycheck",
      schedule: { kind: "fortnightly", anchorOn: "2028-04-01" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "5000" }) },
    },
  ]),
  obligations: known([]),
  emptyObligationsAcknowledged: true,
});

function request(token: string, id: number) {
  return new Request(`${origin}/mcp`, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "mcp-protocol-version": "2025-06-18",
      origin,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "read_saved_plan", arguments: { intent: "summary" } },
    }),
  });
}

async function message(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  assert.ok(data, `expected MCP event, got: ${text}`);
  return JSON.parse(data.slice("data: ".length)) as Record<string, unknown>;
}

test("MCP reads a persisted SQLite plan, then denies the revoked credential and another household", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mcp-runtime-"));
  const databasePath = join(directory, "household.sqlite");
  const env = {
    YACHT_DATABASE_PATH: databasePath,
    YACHT_APPLICATION_ORIGIN: origin,
    YACHT_ACCESS_ISSUER: issuer,
    YACHT_ACCESS_AUDIENCE: "synthetic-mcp",
    YACHT_HOUSEHOLD_ID: "household-a",
    YACHT_BOOTSTRAP_OWNER_SUBJECT: owner.subject,
  };
  const runtime = createApplicationRuntime(env);
  const storage = openStorage({ path: databasePath });
  try {
    storage.bootstrapMembership({
      householdId: "household-a",
      ...agentIdentity,
      role: "read-only",
      actor: owner,
    });
    const saved = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: completeDraft(),
      actor: owner,
    });
    storage.completeSetup({
      householdId: "household-a",
      expectedRevision: saved.revision,
      actor: owner,
    });

    const grant = storage.agentGrants().create({
      id: "grant-a",
      agentId: "patch-agent",
      householdId: "household-a",
      issuer,
      subject: agentIdentity.subject,
      capabilities: ["read"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const generated = generateAgentCredential();
    const credential = storage.agentCredentials().create({
      id: generated.id,
      grantId: grant.id,
      tokenDigest: generated.tokenDigest,
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });

    const allowed = await runtime.mcp.fetch(request(generated.token, 1));
    assert.equal(allowed.status, 200);
    const allowedResult = (await message(allowed)).result as {
      content: { text: string }[];
      structuredContent: {
        source: { kind: string; asOf: string | null; setupRevision: number | null };
      };
    };
    assert.match(allowedResult.content[0]?.text ?? "", /saved plan/i);
    assert.deepEqual(allowedResult.structuredContent.source, {
      kind: "saved-plan",
      asOf: "2028-04-01",
      setupRevision: 1,
    });

    storage.agentCredentials().revoke({
      id: credential.id,
      householdId: "household-a",
      revokedAt: "2028-04-02T00:00:00.000Z",
      actor: owner,
    });
    const revoked = await runtime.mcp.fetch(request(generated.token, 2));
    assert.equal(revoked.status, 401);
    assert.doesNotMatch(await revoked.text(), /yca_|synthetic-agent|household-a/);

    storage.createHousehold({ id: "household-b", name: "Other synthetic household" });
    storage.bootstrapMembership({
      householdId: "household-b",
      ...agentIdentity,
      role: "read-only",
      actor: owner,
    });
    const otherGrant = storage.agentGrants().create({
      id: "grant-b",
      agentId: "other-agent",
      householdId: "household-b",
      issuer,
      subject: agentIdentity.subject,
      capabilities: ["read"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const otherGenerated = generateAgentCredential();
    storage.agentCredentials().create({
      id: otherGenerated.id,
      grantId: otherGrant.id,
      tokenDigest: otherGenerated.tokenDigest,
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const crossHousehold = await runtime.mcp.fetch(request(otherGenerated.token, 3));
    assert.equal(crossHousehold.status, 401);
    assert.doesNotMatch(await crossHousehold.text(), /yca_|household-b|other-agent/);
  } finally {
    storage.close();
    await runtime.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

function rpcRequestFor(token: string, id: number, method: string, params: Record<string, unknown>) {
  return new Request(`${origin}/mcp`, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "mcp-protocol-version": "2025-06-18",
      origin,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}

const goalPolicyInput = (requestId: string, expectedRevision = 0, label = "Mortgage") => ({
  requestId,
  expectedRevision,
  asOfOn: "2028-04-01",
  goals: [
    {
      id: "mortgage",
      label,
      target: { currency: "USD", minor: "10000" },
      targetOn: null,
      priority: 1,
      source: "synthetic",
    },
  ],
  reserves: [
    {
      id: "reserve",
      label: "Reserve",
      minimum: { currency: "USD", minor: "5000" },
      target: null,
      source: "synthetic",
    },
  ],
  coverageInputs: [
    {
      goalId: "mortgage",
      alreadyAllocatedToGoal: { currency: "USD", minor: "1000" },
      protectedReserveShortfall: { currency: "USD", minor: "2000" },
      allocationSource: "synthetic",
      reserveSource: "synthetic",
    },
  ],
});

test("MCP exposes goal policy read/write by scoped capability and persists replay/conflict semantics", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mcp-goal-policy-"));
  const databasePath = join(directory, "household.sqlite");
  const env = {
    YACHT_DATABASE_PATH: databasePath,
    YACHT_APPLICATION_ORIGIN: origin,
    YACHT_ACCESS_ISSUER: issuer,
    YACHT_ACCESS_AUDIENCE: "synthetic-mcp",
    YACHT_HOUSEHOLD_ID: "household-a",
    YACHT_BOOTSTRAP_OWNER_SUBJECT: owner.subject,
  };
  const runtime = createApplicationRuntime(env);
  const storage = openStorage({ path: databasePath });
  try {
    storage.bootstrapMembership({
      householdId: "household-a",
      ...agentIdentity,
      role: "owner",
      actor: owner,
    });
    const readerIdentity = { issuer, subject: "synthetic-reader" };
    storage.bootstrapMembership({
      householdId: "household-a",
      ...readerIdentity,
      role: "read-only",
      actor: owner,
    });
    const readerGrant = storage.agentGrants().create({
      id: "grant-goal-reader",
      agentId: "goal-reader",
      householdId: "household-a",
      issuer,
      subject: readerIdentity.subject,
      capabilities: ["read"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const readerGenerated = generateAgentCredential();
    storage.agentCredentials().create({
      id: readerGenerated.id,
      grantId: readerGrant.id,
      tokenDigest: readerGenerated.tokenDigest,
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const grant = storage.agentGrants().create({
      id: "grant-goal-owner",
      agentId: "goal-agent",
      householdId: "household-a",
      issuer,
      subject: agentIdentity.subject,
      capabilities: ["read", "budget:write"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const generated = generateAgentCredential();
    const credential = storage.agentCredentials().create({
      id: generated.id,
      grantId: grant.id,
      tokenDigest: generated.tokenDigest,
      createdAt: "2028-04-01T00:00:00.000Z",
      actor: owner,
    });
    const listed = await runtime.mcp.fetch(rpcRequestFor(generated.token, 1, "tools/list", {}));
    assert.equal(listed.status, 200);
    const listedMessage = await message(listed);
    const names = ((listedMessage.result as { tools: { name: string }[] }).tools ?? []).map(
      (tool) => tool.name,
    );
    assert.ok(names.includes("read_goal_policy"));
    assert.ok(names.includes("save_goal_policy"));
    const readerTools = await runtime.mcp.fetch(
      rpcRequestFor(readerGenerated.token, 10, "tools/list", {}),
    );
    const readerNames = (
      ((await message(readerTools)).result as { tools: { name: string }[] }).tools ?? []
    ).map((tool) => tool.name);
    assert.ok(readerNames.includes("read_goal_policy"));
    assert.ok(!readerNames.includes("save_goal_policy"));
    const deniedWrite = await runtime.mcp.fetch(
      rpcRequestFor(readerGenerated.token, 11, "tools/call", {
        name: "save_goal_policy",
        arguments: goalPolicyInput("reader-write"),
      }),
    );
    assert.equal(deniedWrite.status, 200);
    const deniedWriteMessage = await message(deniedWrite);
    assert.equal((deniedWriteMessage.error as { code?: number }).code, -32602);
    assert.equal(storage.goalPolicies().latestSnapshot("household-a"), null);

    const saved = await runtime.mcp.fetch(
      rpcRequestFor(generated.token, 2, "tools/call", {
        name: "save_goal_policy",
        arguments: goalPolicyInput("mcp-goal-1"),
      }),
    );
    assert.equal(saved.status, 200);
    const savedMessage = await message(saved);
    assert.equal((savedMessage.result as { isError?: boolean }).isError, undefined);
    assert.equal(
      (savedMessage.result as { structuredContent: { snapshot: { revision: number } } })
        .structuredContent.snapshot.revision,
      1,
    );
    const replay = await runtime.mcp.fetch(
      rpcRequestFor(generated.token, 3, "tools/call", {
        name: "save_goal_policy",
        arguments: goalPolicyInput("mcp-goal-1"),
      }),
    );
    assert.equal(replay.status, 200);
    const replayMessage = await message(replay);
    assert.equal(
      (replayMessage.result as { structuredContent: { replayed: boolean } }).structuredContent
        .replayed,
      true,
    );
    const conflict = await runtime.mcp.fetch(
      rpcRequestFor(generated.token, 4, "tools/call", {
        name: "save_goal_policy",
        arguments: goalPolicyInput("mcp-goal-1", 1, "Changed"),
      }),
    );
    assert.equal(conflict.status, 200);
    const conflictMessage = await message(conflict);
    assert.equal((conflictMessage.result as { isError?: boolean }).isError, true);
    const raw = storage as unknown as {
      queryAll(sql: string, ...parameters: unknown[]): readonly Record<string, unknown>[];
    };
    assert.equal(
      raw.queryAll("SELECT * FROM audit_events WHERE action = 'agent.goal-policy.save'").length,
      1,
    );

    storage.agentCredentials().revoke({
      id: credential.id,
      householdId: "household-a",
      revokedAt: "2028-04-02T00:00:00.000Z",
      actor: owner,
    });
    const revoked = await runtime.mcp.fetch(
      rpcRequestFor(generated.token, 5, "tools/call", { name: "read_goal_policy", arguments: {} }),
    );
    assert.equal(revoked.status, 401);
  } finally {
    storage.close();
    await runtime.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
