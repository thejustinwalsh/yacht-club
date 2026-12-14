import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { generateAgentCredential } from "../../packages/security/agent-credential.ts";
import { openStorage } from "../../packages/storage/index.ts";
import { ProviderObservationsStore } from "../../packages/storage/provider-observations.ts";

const MARKER = "YACHT_CLUB_SYNTHETIC_MCP_FIXTURE_V1\n";
const householdId = "synthetic-mcp-household";
const issuer = "https://synthetic-access.example.test";
const owner = { issuer, subject: "synthetic-owner" };
const agent = { issuer, subject: "synthetic-agent" };
const origin = process.env.YACHT_TEST_URL;

function completeDraft() {
  const known = <T>(value: T) => ({ status: "known" as const, value });
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2026-09-30"),
    availableFunds: known({ currency: "USD", minor: "125000" }),
    incomeSources: known([
      {
        id: "synthetic-income",
        label: "Synthetic paycheck",
        schedule: { kind: "fortnightly" as const, anchorOn: "2026-09-25" },
        pay: { mode: "net" as const, takeHome: known({ currency: "USD", minor: "500000" }) },
      },
    ]),
    obligations: known([]),
    emptyObligationsAcknowledged: true,
  };
}

function fixturePath(directory: string): string {
  return join(directory, "fixture.json");
}

function prepare(): void {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mcp-verify-"));
  chmodSync(directory, 0o700);
  const databasePath = join(directory, "household.sqlite");
  const storage = openStorage({ path: databasePath });
  try {
    storage.createHousehold({ id: householdId, name: "Synthetic MCP household" });
    storage.bootstrapMembership({ householdId, ...owner, role: "owner", actor: owner });
    storage.bootstrapMembership({ householdId, ...agent, role: "read-only", actor: owner });
    const saved = storage.saveSetupDraft({
      householdId,
      expectedRevision: 0,
      draft: completeDraft(),
      actor: owner,
    });
    storage.completeSetup({ householdId, expectedRevision: saved.revision, actor: owner });
    storage.forHousehold(householdId).createAccount({
      id: "synthetic-ledger-usd",
      name: "Synthetic checking",
      kind: "depository",
      currency: "USD",
    });
    const database = (storage as unknown as { database: DatabaseSync }).database;
    const observedAt = "2026-09-30T00:00:00.000Z";
    database
      .prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        householdId,
        "synthetic-local",
        "simplefin",
        "a".repeat(64),
        "connected",
        "synthetic provider",
        observedAt,
        observedAt,
        null,
      );
    new ProviderObservationsStore(database).saveSnapshot({
      householdId,
      localConnectionId: "synthetic-local",
      snapshotId: "synthetic-snapshot-1",
      observedAt,
      accounts: {
        connections: [{ connectionId: "institution/1", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "account/1",
            connectionId: "institution/1",
            name: "Synthetic checking",
            currency: "USD",
            balance: "100.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions: [
              {
                id: "tx/1",
                amount: "-1.25",
                posted: 1700000000,
                pending: false,
                description: "Synthetic purchase",
              },
            ],
          },
        ],
      },
    });
    storage.providerAccountMappings(owner).saveMapping({
      householdId,
      localConnectionId: "synthetic-local",
      providerConnectionId: "institution/1",
      providerAccountId: "account/1",
      ledgerAccountId: "synthetic-ledger-usd",
      currency: "USD",
      sourceSnapshotId: "synthetic-snapshot-1",
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 0,
      requestId: "synthetic-mapping-1",
    });
    const grant = storage.agentGrants().create({
      id: "synthetic-mcp-grant",
      agentId: "synthetic-mcp-agent",
      householdId,
      issuer: agent.issuer,
      subject: agent.subject,
      capabilities: ["read"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2026-09-30T00:00:00.000Z",
      actor: owner,
    });
    const generated = generateAgentCredential();
    const credential = storage.agentCredentials().create({
      id: generated.id,
      grantId: grant.id,
      tokenDigest: generated.tokenDigest,
      createdAt: "2026-09-30T00:00:00.000Z",
      actor: owner,
    });
    const writeGrant = storage.agentGrants().create({
      id: "synthetic-mcp-write-grant",
      agentId: "synthetic-mcp-write-agent",
      householdId,
      issuer: owner.issuer,
      subject: owner.subject,
      capabilities: ["read", "budget:write", "import:write"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2026-09-30T00:00:00.000Z",
      actor: owner,
    });
    const writeGenerated = generateAgentCredential();
    const writeCredential = storage.agentCredentials().create({
      id: writeGenerated.id,
      grantId: writeGrant.id,
      tokenDigest: writeGenerated.tokenDigest,
      createdAt: "2026-09-30T00:00:00.000Z",
      actor: owner,
    });
    writeFileSync(join(directory, ".synthetic-mcp-fixture"), MARKER, { mode: 0o600 });
    writeFileSync(
      fixturePath(directory),
      JSON.stringify(
        {
          version: 1,
          databasePath,
          householdId,
          token: generated.token,
          credentialId: credential.id,
          grantId: grant.id,
          writeToken: writeGenerated.token,
          writeCredentialId: writeCredential.id,
          writeGrantId: writeGrant.id,
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
  } finally {
    storage.close();
  }
  console.log(directory);
}

function readFixture(directory: string): Readonly<{
  databasePath: string;
  householdId: string;
  token: string;
  credentialId: string;
  grantId: string;
  writeToken: string;
  writeCredentialId: string;
  writeGrantId: string;
}> {
  const root = resolve(directory);
  assert.equal(readFileSync(join(root, ".synthetic-mcp-fixture"), "utf8"), MARKER);
  const parsed = JSON.parse(readFileSync(fixturePath(root), "utf8")) as Record<string, unknown>;
  assert.equal(parsed.version, 1);
  assert.equal(typeof parsed.databasePath, "string");
  assert.equal(resolve(parsed.databasePath as string), join(root, "household.sqlite"));
  assert.equal(typeof parsed.token, "string");
  assert.ok(
    /^yca_[A-Za-z0-9_-]{43}$/.test(parsed.token as string),
    "Invalid synthetic credential shape",
  );
  assert.equal(parsed.householdId, householdId);
  assert.equal(typeof parsed.credentialId, "string");
  assert.equal(typeof parsed.grantId, "string");
  assert.ok(/^yca_[A-Za-z0-9_-]{43}$/.test(parsed.writeToken as string));
  assert.equal(typeof parsed.writeCredentialId, "string");
  assert.equal(typeof parsed.writeGrantId, "string");
  return parsed as never;
}

function goalPolicyRequest(url: string, token: string, body: unknown): Promise<Response> {
  return fetch(`${url}/api/agent/goal-policy`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      origin: new URL(url).origin,
    },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify(body),
  });
}

async function goalPolicy(url: string, token: string, body: unknown) {
  const response = await goalPolicyRequest(url, token, body);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { response, body: (await response.json()) as Record<string, unknown> };
}

async function providerTransactions(
  url: string,
  token: string,
  action: "list" | "commit",
  input: unknown,
) {
  const response = await fetch(`${url}/api/agent/provider-transactions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      origin: new URL(url).origin,
    },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ action, input }),
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { response, body: (await response.json()) as Record<string, unknown> };
}

async function rpc(
  url: string,
  token: string,
  id: number,
  method: string,
  params: unknown = {},
): Promise<{ response: Response; message: Record<string, unknown> }> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "mcp-protocol-version": "2025-06-18",
      origin: new URL(url).origin,
    },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  const text = await response.text();
  const line = text.split("\n").find((value) => value.startsWith("data: "));
  const message = JSON.parse(line ? line.slice("data: ".length) : text) as Record<string, unknown>;
  return { response, message };
}

async function ledgerImport(appOrigin: string, token: string, input: unknown) {
  const response = await fetch(`${appOrigin}/api/agent/ledger-import`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      origin: appOrigin,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { response, body: (await response.json()) as Record<string, unknown> };
}

async function verify(directory: string): Promise<void> {
  assert.ok(origin, "YACHT_TEST_URL is required");
  const appOrigin = new URL(origin).origin;
  assert.equal(new URL(appOrigin).protocol, "https:");
  assert.ok(
    new URL(appOrigin).hostname.endsWith(".localhost"),
    "YACHT_TEST_URL must be a Portless HTTPS URL",
  );
  const fixture = readFixture(directory);
  assert.ok(existsSync(fixture.databasePath));
  const initialized = await rpc(`${appOrigin}/api/mcp`, fixture.token, 1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "yacht-mcp-verifier", version: "1" },
  });
  assert.equal(initialized.response.status, 200);
  assert.equal(
    (initialized.message.result as Record<string, unknown>).protocolVersion,
    "2025-06-18",
  );
  const tools = await rpc(`${appOrigin}/api/mcp`, fixture.token, 2, "tools/list");
  assert.equal(tools.response.status, 200);
  assert.ok(JSON.stringify(tools.message).includes("read_saved_plan"));
  const read = await rpc(`${appOrigin}/api/mcp`, fixture.token, 3, "tools/call", {
    name: "read_saved_plan",
    arguments: { intent: "summary" },
  });
  assert.equal(read.response.status, 200);
  const readResult = read.message.result as Record<string, unknown>;
  assert.equal(readResult.isError, undefined);
  const facts = readResult.structuredContent as { text: string };
  assert.ok(
    facts.text.includes("1,250.00") || facts.text.includes("1250.00"),
    "Expected synthetic saved amount",
  );
  assert.deepEqual((readResult.structuredContent as Record<string, unknown>).source, {
    kind: "saved-plan",
    asOf: "2026-09-30",
    setupRevision: 1,
  });
  for (const args of [{ intent: "unknown" }, { intent: "summary", extra: true }]) {
    const malformed = await rpc(`${appOrigin}/api/mcp`, fixture.token, 10, "tools/call", {
      name: "read_saved_plan",
      arguments: args,
    });
    assert.ok(
      malformed.message.error !== undefined ||
        (malformed.message.result as Record<string, unknown> | undefined)?.isError === true,
    );
  }
  const unknown = await rpc(`${appOrigin}/api/mcp`, fixture.token, 20, "tools/call", {
    name: "unknown_tool",
    arguments: {},
  });
  assert.ok(
    unknown.message.error !== undefined ||
      (unknown.message.result as Record<string, unknown> | undefined)?.isError === true,
  );
  const initialPolicy = await goalPolicy(appOrigin, fixture.writeToken, { action: "get" });
  assert.equal(initialPolicy.response.status, 200);
  assert.equal((initialPolicy.body.snapshot as unknown) ?? null, null);
  const readOnlySave = await goalPolicy(appOrigin, fixture.token, {
    action: "save",
    input: {
      asOfOn: "2026-09-30",
      expectedRevision: 0,
      requestId: "synthetic-goal-policy-1",
      goals: [],
      reserves: [],
      coverageInputs: [],
    },
  });
  assert.equal(readOnlySave.response.status, 403);
  const policyInput = {
    asOfOn: "2026-09-30",
    expectedRevision: 0,
    requestId: "synthetic-goal-policy-1",
    goals: [
      {
        id: "synthetic-goal",
        label: "Synthetic payoff goal",
        target: { currency: "USD", minor: "250000" },
        targetOn: "2030-01-01",
        priority: 1,
        source: "synthetic verification",
      },
    ],
    reserves: [
      {
        id: "synthetic-reserve",
        label: "Synthetic reserve",
        minimum: { currency: "USD", minor: "50000" },
        target: { currency: "USD", minor: "75000" },
        source: "synthetic verification",
      },
    ],
    coverageInputs: [
      {
        goalId: "synthetic-goal",
        alreadyAllocatedToGoal: { currency: "USD", minor: "10000" },
        protectedReserveShortfall: { currency: "USD", minor: "5000" },
        allocationSource: "synthetic verification",
        reserveSource: "synthetic verification",
      },
    ],
  };
  const savedPolicy = await goalPolicy(appOrigin, fixture.writeToken, {
    action: "save",
    input: policyInput,
  });
  assert.equal(savedPolicy.response.status, 200);
  assert.equal((savedPolicy.body.snapshot as Record<string, unknown>).revision, 1);
  assert.equal(savedPolicy.body.replayed, false);
  const replayedPolicy = await goalPolicy(appOrigin, fixture.writeToken, {
    action: "save",
    input: policyInput,
  });
  assert.equal(replayedPolicy.response.status, 200);
  assert.equal(replayedPolicy.body.replayed, true);
  const changedPolicy = await goalPolicy(appOrigin, fixture.writeToken, {
    action: "save",
    input: {
      ...policyInput,
      goals: [{ ...policyInput.goals[0], label: "Changed synthetic goal" }],
    },
  });
  assert.equal(changedPolicy.response.status, 409);
  const currentPolicy = await goalPolicy(appOrigin, fixture.writeToken, { action: "get" });
  assert.equal(currentPolicy.response.status, 200);
  assert.equal((currentPolicy.body.snapshot as Record<string, unknown>).revision, 1);
  assert.deepEqual(
    (currentPolicy.body.snapshot as Record<string, unknown>).goals,
    policyInput.goals,
  );
  assert.deepEqual(
    (currentPolicy.body.snapshot as Record<string, unknown>).reserves,
    policyInput.reserves,
  );
  const providerListInput = {
    localConnectionId: "synthetic-local",
    providerConnectionId: "institution/1",
    providerAccountId: "account/1",
    snapshotId: "synthetic-snapshot-1",
  };
  const providerCommitInput = {
    ...providerListInput,
    mappingRevision: 1,
    requestId: "synthetic-provider-import-1",
    approvals: [
      {
        providerTransactionId: "tx/1",
        revision: 1,
        classification: "purchase",
      },
    ],
  };
  const readonlyProviderCommit = await providerTransactions(
    appOrigin,
    fixture.token,
    "commit",
    providerCommitInput,
  );
  assert.equal(readonlyProviderCommit.response.status, 403);
  const providerList = await providerTransactions(
    appOrigin,
    fixture.writeToken,
    "list",
    providerListInput,
  );
  assert.equal(providerList.response.status, 200);
  const listedProviderTransactions = providerList.body.transactions as Record<string, unknown>[];
  assert.equal(listedProviderTransactions.length, 1);
  assert.equal(listedProviderTransactions[0]?.providerTransactionId, "tx/1");
  assert.equal(listedProviderTransactions[0]?.revision, 1);
  assert.equal(providerList.body.mappingRevision, 1);
  const providerTools = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 60, "tools/list");
  const providerToolNames = (
    providerTools.message.result as { tools: { name: string }[] }
  ).tools.map((tool) => tool.name);
  assert.ok(providerToolNames.includes("list_staged_transactions"));
  assert.ok(providerToolNames.includes("import_staged_transactions"));
  const deniedMcpImport = await rpc(`${appOrigin}/api/mcp`, fixture.token, 61, "tools/call", {
    name: "import_staged_transactions",
    arguments: providerCommitInput,
  });
  assert.equal((deniedMcpImport.message.error as { code: number }).code, -32602);
  const mcpProviderList = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 62, "tools/call", {
    name: "list_staged_transactions",
    arguments: providerListInput,
  });
  const mcpTransactions = (
    mcpProviderList.message.result as {
      structuredContent: { transactions: Record<string, unknown>[] };
    }
  ).structuredContent.transactions;
  assert.equal(mcpTransactions.length, 1);
  assert.equal(mcpTransactions[0]?.amount, "-1.25");
  assert.equal(mcpTransactions[0]?.currency, "USD");
  assert.equal(mcpTransactions[0]?.description, "Synthetic purchase");
  assert.equal(mcpTransactions[0]?.ledgerAccountId, "synthetic-ledger-usd");
  const providerCommit = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 63, "tools/call", {
    name: "import_staged_transactions",
    arguments: providerCommitInput,
  });
  assert.equal(providerCommit.response.status, 200);
  const providerCommitResult = providerCommit.message.result as {
    isError?: boolean;
    structuredContent: { createdCount: number; replayed: boolean };
  };
  assert.notEqual(providerCommitResult.isError, true);
  assert.equal(providerCommitResult.structuredContent.createdCount, 1);
  assert.equal(providerCommitResult.structuredContent.replayed, false);
  const providerReplay = await providerTransactions(
    appOrigin,
    fixture.writeToken,
    "commit",
    providerCommitInput,
  );
  assert.equal(providerReplay.response.status, 200);
  assert.equal(providerReplay.body.replayed, true);
  const mcpProviderReplay = await rpc(
    `${appOrigin}/api/mcp`,
    fixture.writeToken,
    64,
    "tools/call",
    {
      name: "import_staged_transactions",
      arguments: providerCommitInput,
    },
  );
  assert.equal(
    (mcpProviderReplay.message.result as { structuredContent: { replayed: boolean } })
      .structuredContent.replayed,
    true,
  );
  const mcpProviderConflict = await rpc(
    `${appOrigin}/api/mcp`,
    fixture.writeToken,
    65,
    "tools/call",
    {
      name: "import_staged_transactions",
      arguments: {
        ...providerCommitInput,
        approvals: [{ ...providerCommitInput.approvals[0], classification: "refund" }],
      },
    },
  );
  assert.equal((mcpProviderConflict.message.result as { isError?: boolean }).isError, true);

  const providerConflict = await providerTransactions(appOrigin, fixture.writeToken, "commit", {
    ...providerCommitInput,
    approvals: [{ ...providerCommitInput.approvals[0], classification: "refund" }],
  });
  assert.equal(providerConflict.response.status, 409);
  const providerAfterCommit = await providerTransactions(
    appOrigin,
    fixture.writeToken,
    "list",
    providerListInput,
  );
  const importedProviderTransaction = (
    providerAfterCommit.body.transactions as Record<string, unknown>[]
  )[0];
  assert.equal(providerAfterCommit.response.status, 200);
  assert.ok(importedProviderTransaction);
  assert.equal(typeof importedProviderTransaction.importedSourceId, "string");
  const providerStorage = openStorage({ path: fixture.databasePath });
  try {
    const database = (providerStorage as unknown as { database: DatabaseSync }).database;
    const importedSources = providerStorage.listLedgerSources(fixture.householdId);
    assert.equal(importedSources.length, 1);
    assert.equal(importedProviderTransaction.importedSourceId, importedSources[0]?.sourceId);
    const provenanceCount = database
      .prepare("SELECT count(*) AS count FROM provider_ledger_import_provenance")
      .get() as { count: number };
    assert.equal(Number(provenanceCount.count), 1);
    const providerAudit = providerStorage
      .forHousehold(fixture.householdId)
      .listAuditEvents()
      .filter((event) => event.action === "ledger.imported");
    assert.equal(providerAudit.length, 1);
    assert.deepEqual(providerAudit[0]?.actor, {
      issuer: owner.issuer,
      subject: owner.subject,
      agentId: "synthetic-mcp-write-agent",
      grantId: fixture.writeGrantId,
      credentialId: fixture.writeCredentialId,
    });
  } finally {
    providerStorage.close();
  }
  const readonlyTools = await rpc(`${appOrigin}/api/mcp`, fixture.token, 40, "tools/list");
  const readonlyToolNames = (
    (readonlyTools.message.result as Record<string, unknown>).tools as {
      name: string;
    }[]
  ).map((tool) => tool.name);
  assert.ok(readonlyToolNames.includes("read_goal_policy"));
  assert.equal(readonlyToolNames.includes("save_goal_policy"), false);
  const ownerTools = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 41, "tools/list");
  const ownerToolNames = (
    (ownerTools.message.result as Record<string, unknown>).tools as {
      name: string;
    }[]
  ).map((tool) => tool.name);
  assert.ok(ownerToolNames.includes("read_goal_policy"));
  assert.ok(ownerToolNames.includes("save_goal_policy"));
  const mcpPolicyInput = {
    ...policyInput,
    expectedRevision: 1,
    requestId: "synthetic-mcp-policy-2",
  };
  const readonlySaveMcp = await rpc(`${appOrigin}/api/mcp`, fixture.token, 42, "tools/call", {
    name: "save_goal_policy",
    arguments: mcpPolicyInput,
  });
  const readonlySaveResult = readonlySaveMcp.message.error as Record<string, unknown>;
  assert.equal(readonlySaveMcp.response.status, 200);
  assert.equal(readonlySaveResult.code, -32602);
  assert.equal(readonlySaveMcp.message.result, undefined);
  assert.doesNotMatch(JSON.stringify(readonlySaveResult), /yca_|synthetic-owner/);
  const unchangedAfterReadonly = await goalPolicy(appOrigin, fixture.writeToken, { action: "get" });
  assert.equal((unchangedAfterReadonly.body.snapshot as Record<string, unknown>).revision, 1);
  const mcpSave = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 43, "tools/call", {
    name: "save_goal_policy",
    arguments: mcpPolicyInput,
  });
  const mcpSaveResult = mcpSave.message.result as Record<string, unknown>;
  const mcpSaved = mcpSaveResult.structuredContent as {
    snapshot: { revision: number };
    replayed: boolean;
  };
  assert.equal(mcpSave.response.status, 200);
  assert.equal(mcpSaveResult.isError, undefined);
  assert.equal(mcpSaved.snapshot.revision, 2);
  assert.equal(mcpSaved.replayed, false);
  const mcpReplay = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 44, "tools/call", {
    name: "save_goal_policy",
    arguments: mcpPolicyInput,
  });
  const mcpReplayResult = mcpReplay.message.result as Record<string, unknown>;
  assert.equal((mcpReplayResult.structuredContent as { replayed: boolean }).replayed, true);
  const mcpChanged = await rpc(`${appOrigin}/api/mcp`, fixture.writeToken, 45, "tools/call", {
    name: "save_goal_policy",
    arguments: {
      ...mcpPolicyInput,
      goals: [{ ...mcpPolicyInput.goals[0], label: "Changed MCP goal" }],
    },
  });
  const mcpChangedResult = mcpChanged.message.result as Record<string, unknown>;
  assert.equal(mcpChangedResult.isError, true);
  assert.doesNotMatch(JSON.stringify(mcpChangedResult), /yca_|synthetic-owner/);
  const mcpRead = await rpc(`${appOrigin}/api/mcp`, fixture.token, 46, "tools/call", {
    name: "read_goal_policy",
    arguments: {},
  });
  const mcpReadResult = mcpRead.message.result as Record<string, unknown>;
  const mcpSnapshot = (mcpReadResult.structuredContent as { snapshot: { revision: number } })
    .snapshot;
  assert.equal(mcpSnapshot.revision, 2);
  const externalImportInput = {
    requestId: "synthetic-external-import-1",
    transactions: [
      {
        sourceId: "synthetic/export/checking/pay-1",
        accountId: "synthetic-ledger-usd",
        postedAt: "2026-09-30T12:00:00.000Z",
        amount: { currency: "USD", minor: "150000" },
        status: "posted",
        classification: "paycheck",
      },
    ],
    pairs: [],
  };
  assert.equal(
    (await ledgerImport(appOrigin, fixture.token, externalImportInput)).response.status,
    403,
  );
  const externalImported = await ledgerImport(appOrigin, fixture.writeToken, externalImportInput);
  assert.equal(externalImported.response.status, 200);
  assert.equal((externalImported.body.created as unknown[]).length, 1);
  assert.equal(externalImported.body.replayed, false);
  const externalReplayed = await ledgerImport(appOrigin, fixture.writeToken, externalImportInput);
  assert.equal(externalReplayed.response.status, 200);
  assert.equal(externalReplayed.body.replayed, true);
  const externalChanged = await ledgerImport(appOrigin, fixture.writeToken, {
    ...externalImportInput,
    transactions: [
      { ...externalImportInput.transactions[0], amount: { currency: "USD", minor: "160000" } },
    ],
  });
  assert.equal(externalChanged.response.status, 409);

  const storage = openStorage({ path: fixture.databasePath });
  try {
    storage.agentCredentials().revoke({
      id: fixture.writeCredentialId,
      householdId: fixture.householdId,
      revokedAt: new Date().toISOString(),
      actor: owner,
    });
    const revokedWrite = await goalPolicy(appOrigin, fixture.writeToken, {
      action: "save",
      input: { ...policyInput, expectedRevision: 2, requestId: "synthetic-goal-policy-2" },
    });
    assert.equal(revokedWrite.response.status, 403);
    const revokedProvider = await providerTransactions(appOrigin, fixture.writeToken, "commit", {
      ...providerCommitInput,
      requestId: "synthetic-provider-import-revoked",
    });
    assert.equal(revokedProvider.response.status, 403);
    const revokedMcpImport = await rpc(
      `${appOrigin}/api/mcp`,
      fixture.writeToken,
      66,
      "tools/call",
      {
        name: "import_staged_transactions",
        arguments: providerCommitInput,
      },
    );
    assert.equal(revokedMcpImport.response.status, 401);
    assert.equal(storage.listLedgerSources(fixture.householdId).length, 2);
    const externalSource = storage
      .listLedgerSources(fixture.householdId)
      .find((source) => source.sourceId === externalImportInput.transactions[0]?.sourceId);
    assert.ok(externalSource);
    assert.deepEqual(externalSource.amount, { currency: "USD", minor: "150000" });
    assert.equal(storage.listPendingPaycheckReviewInbox(fixture.householdId).length, 1);
    const ledgerAudit = storage
      .forHousehold(fixture.householdId)
      .listAuditEvents()
      .filter((event) => event.action === "ledger.imported");
    assert.equal(ledgerAudit.length, 2);
    for (const event of ledgerAudit)
      assert.deepEqual(event.actor, {
        issuer: owner.issuer,
        subject: owner.subject,
        agentId: "synthetic-mcp-write-agent",
        grantId: fixture.writeGrantId,
        credentialId: fixture.writeCredentialId,
      });
    const revokedExternal = await ledgerImport(appOrigin, fixture.writeToken, {
      ...externalImportInput,
      requestId: "synthetic-external-revoked",
    });
    assert.equal(revokedExternal.response.status, 403);
    assert.equal(storage.listLedgerSources(fixture.householdId).length, 2);

    assert.equal(storage.goalPolicies().latestSnapshot(fixture.householdId)?.revision, 2);
    const audit = storage
      .forHousehold(fixture.householdId)
      .listAuditEvents()
      .filter((event) => event.action === "agent.goal-policy.save");
    assert.equal(audit.length, 2);
    for (const event of audit) {
      assert.deepEqual(event.actor, {
        issuer: owner.issuer,
        subject: owner.subject,
        agentId: "synthetic-mcp-write-agent",
        grantId: fixture.writeGrantId,
        credentialId: fixture.writeCredentialId,
      });
    }
  } finally {
    storage.close();
  }
  const readStorage = openStorage({ path: fixture.databasePath });
  try {
    readStorage.agentCredentials().revoke({
      id: fixture.credentialId,
      householdId: fixture.householdId,
      revokedAt: new Date().toISOString(),
      actor: owner,
    });
  } finally {
    readStorage.close();
  }
  const revoked = await rpc(`${appOrigin}/api/mcp`, fixture.token, 30, "tools/list");
  assert.equal(revoked.response.status, 401);
}

const [mode, path] = process.argv.slice(2);
if (mode === "prepare" && path === undefined) prepare();
else if (mode === "verify" && path !== undefined) {
  await verify(path);
  console.log(
    "PASS built agent APIs over HTTPS: MCP facts, scoped policy, staged and external ledger imports, replay/conflict, audit, revocation",
  );
} else
  throw new Error(
    "Usage: node --experimental-strip-types scripts/testing/verify-mcp-app.ts prepare | verify FIXTURE_DIR",
  );
