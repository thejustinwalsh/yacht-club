import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { generateAgentCredential } from "../security/agent-credential.ts";
import { openStorage } from "../storage/index.ts";
import { ProviderObservationsStore } from "../storage/provider-observations.ts";
import { createApplicationRuntime } from "./runtime.ts";

const origin = "https://mcp.test";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const reader = { issuer, subject: "reader" };
const observedAt = "2028-04-01T00:00:00.000Z";

function rpc(token: string, id: number, method: string, params: Record<string, unknown> = {}) {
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

async function message(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  assert.ok(data, `expected MCP event, got: ${text}`);
  return JSON.parse(data.slice("data: ".length)) as Record<string, unknown>;
}

function count(db: DatabaseSync, table: string): number {
  return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mcp-provider-runtime-"));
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
  storage.bootstrapMembership({
    householdId: "household-a",
    ...reader,
    role: "read-only",
    actor: owner,
  });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "ledger-usd", name: "Checking", kind: "depository", currency: "USD" });
  const db = (storage as unknown as { database: DatabaseSync }).database;
  db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
    "household-a",
    "local-a",
    "simplefin",
    "a".repeat(64),
    "connected",
    "synthetic",
    observedAt,
    observedAt,
    null,
  );
  new ProviderObservationsStore(db).saveSnapshot({
    householdId: "household-a",
    localConnectionId: "local-a",
    snapshotId: "snapshot-1",
    observedAt,
    accounts: {
      connections: [{ connectionId: "institution-a", name: "Synthetic institution" }],
      errors: [],
      accounts: [
        {
          id: "provider-account-a",
          connectionId: "institution-a",
          name: "Synthetic checking",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [
            {
              id: "tx-1",
              amount: "-1.25",
              posted: 1700000000,
              pending: true,
              description: "Synthetic purchase",
            },
          ],
        },
      ],
    },
  });
  storage.providerAccountMappings(owner).saveMapping({
    householdId: "household-a",
    localConnectionId: "local-a",
    providerConnectionId: "institution-a",
    providerAccountId: "provider-account-a",
    ledgerAccountId: "ledger-usd",
    currency: "USD",
    sourceSnapshotId: "snapshot-1",
    observedAt,
    mappedAt: observedAt,
    expectedRevision: 0,
    requestId: "mapping-1",
  });

  function credential(
    id: string,
    agentId: string,
    principal: { issuer: string; subject: string },
    capabilities: readonly ("read" | "import:write")[],
  ) {
    const grant = storage.agentGrants().create({
      id,
      agentId,
      householdId: "household-a",
      issuer: principal.issuer,
      subject: principal.subject,
      capabilities,
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: observedAt,
      actor: owner,
    });
    const generated = generateAgentCredential();
    const saved = storage.agentCredentials().create({
      id: generated.id,
      grantId: grant.id,
      tokenDigest: generated.tokenDigest,
      createdAt: observedAt,
      actor: owner,
    });
    return { ...generated, credentialId: saved.id, grantId: grant.id };
  }

  return {
    runtime,
    storage,
    db,
    ownerRead: credential("grant-owner-read", "owner-read-agent", owner, ["read"]),
    ownerWrite: credential("grant-owner-write", "owner-write-agent", owner, [
      "read",
      "import:write",
    ]),
    reader: credential("grant-reader", "reader-agent", reader, ["read"]),
    cleanup() {
      storage.close();
      return runtime.close().then(() => rmSync(directory, { recursive: true, force: true }));
    },
  };
}

const listInput = {
  localConnectionId: "local-a",
  providerConnectionId: "institution-a",
  providerAccountId: "provider-account-a",
  snapshotId: "snapshot-1",
};
const commitInput = {
  ...listInput,
  mappingRevision: 1,
  requestId: "import-1",
  approvals: [{ providerTransactionId: "tx-1", revision: 1, classification: "purchase" }],
};

async function toolNames(f: ReturnType<typeof fixture>, token: string, id: number) {
  const response = await f.runtime.mcp.fetch(rpc(token, id, "tools/list"));
  assert.equal(response.status, 200);
  return (((await message(response)).result as { tools: { name: string }[] }).tools ?? []).map(
    (tool) => tool.name,
  );
}

test("MCP provider tools enforce scoped visibility and persist replay-safe imports", async () => {
  const f = fixture();
  try {
    const ownerReadTools = await toolNames(f, f.ownerRead.token, 1);
    assert.ok(ownerReadTools.includes("list_staged_transactions"));
    assert.ok(!ownerReadTools.includes("import_staged_transactions"));
    const ownerReadToolList = await f.runtime.mcp.fetch(rpc(f.ownerRead.token, 31, "tools/list"));
    const stagedTool = (
      (await message(ownerReadToolList)).result as {
        tools: { name: string; annotations?: { readOnlyHint?: boolean } }[];
      }
    ).tools.find((tool) => tool.name === "list_staged_transactions");
    assert.equal(stagedTool?.annotations?.readOnlyHint, true);
    const ownerWriteTools = await toolNames(f, f.ownerWrite.token, 2);
    assert.ok(ownerWriteTools.includes("list_staged_transactions"));
    assert.ok(ownerWriteTools.includes("import_staged_transactions"));
    const readerTools = await toolNames(f, f.reader.token, 3);
    assert.ok(!readerTools.includes("list_staged_transactions"));
    assert.ok(!readerTools.includes("import_staged_transactions"));

    const listed = await f.runtime.mcp.fetch(
      rpc(f.ownerRead.token, 4, "tools/call", {
        name: "list_staged_transactions",
        arguments: listInput,
      }),
    );
    assert.equal(listed.status, 200);
    const listedMessage = await message(listed);
    const listedResult = listedMessage.result as {
      structuredContent: {
        transactions: Array<Record<string, unknown>>;
      };
    };
    assert.equal(listedResult.structuredContent.transactions.length, 1);
    assert.deepEqual(listedResult.structuredContent.transactions[0], {
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      providerTransactionId: "tx-1",
      revision: 1,
      sourceSnapshotId: "snapshot-1",
      amount: "-1.25",
      currency: "USD",
      description: "Synthetic purchase",
      postedAt: "2023-11-14T22:13:20.000Z",
      pending: true,
      mappingRevision: 1,
      ledgerAccountId: "ledger-usd",
      importedSourceId: null,
      priorImportedSources: [],
      matchReviewRequired: false,
    });

    const deniedReaderCommit = await f.runtime.mcp.fetch(
      rpc(f.reader.token, 5, "tools/call", {
        name: "import_staged_transactions",
        arguments: commitInput,
      }),
    );
    assert.equal(deniedReaderCommit.status, 200);
    assert.equal(((await message(deniedReaderCommit)).error as { code?: number }).code, -32602);
    const deniedOwnerReadCommit = await f.runtime.mcp.fetch(
      rpc(f.ownerRead.token, 51, "tools/call", {
        name: "import_staged_transactions",
        arguments: commitInput,
      }),
    );
    assert.equal(deniedOwnerReadCommit.status, 200);
    assert.equal(((await message(deniedOwnerReadCommit)).error as { code?: number }).code, -32602);
    assert.equal(count(f.db, "ledger_source_observations"), 0);

    const imported = await f.runtime.mcp.fetch(
      rpc(f.ownerWrite.token, 6, "tools/call", {
        name: "import_staged_transactions",
        arguments: commitInput,
      }),
    );
    assert.equal(imported.status, 200);
    const importedMessage = await message(imported);
    assert.equal((importedMessage.result as { isError?: boolean }).isError, undefined);
    const importedContent = (
      importedMessage.result as {
        structuredContent: { createdCount: number; importedSourceIds: string[]; replayed: boolean };
      }
    ).structuredContent;
    assert.equal(importedContent.createdCount, 1);
    assert.equal(count(f.db, "ledger_source_observations"), 1);
    assert.equal(count(f.db, "provider_ledger_import_provenance"), 1);

    const replacementRead = await f.runtime.mcp.fetch(
      rpc(f.ownerRead.token, 61, "tools/call", {
        name: "list_staged_transactions",
        arguments: { ...listInput, replacementQuery: "Synthetic purchase" },
      }),
    );
    const replacementPage = (
      (await message(replacementRead)).result as {
        structuredContent: {
          replacementCandidates?: Array<Record<string, unknown>>;
          replacementCandidatesTruncated: boolean;
        };
      }
    ).structuredContent;
    assert.deepEqual(replacementPage.replacementCandidates, [
      {
        sourceId: importedContent.importedSourceIds[0],
        providerTransactionId: "tx-1",
        description: "Synthetic purchase",
        postedAt: "2023-11-14T22:13:20.000Z",
        amount: { currency: "USD", minor: "-125" },
        classification: "purchase",
        postingStatus: "pending",
      },
    ]);
    assert.equal(replacementPage.replacementCandidatesTruncated, false);

    const replay = await f.runtime.mcp.fetch(
      rpc(f.ownerWrite.token, 7, "tools/call", {
        name: "import_staged_transactions",
        arguments: commitInput,
      }),
    );
    assert.equal(
      ((await message(replay)) as { result: { structuredContent: { replayed: boolean } } }).result
        .structuredContent.replayed,
      true,
    );
    const conflict = await f.runtime.mcp.fetch(
      rpc(f.ownerWrite.token, 8, "tools/call", {
        name: "import_staged_transactions",
        arguments: {
          ...commitInput,
          approvals: [{ ...commitInput.approvals[0], classification: "refund" }],
        },
      }),
    );
    const conflictMessage = await message(conflict);
    assert.equal((conflictMessage.result as { isError?: boolean }).isError, true);
    assert.equal(count(f.db, "ledger_source_observations"), 1);

    const audits = f.storage
      .forHousehold("household-a")
      .listAuditEvents()
      .filter((event) => event.action === "ledger.imported");
    assert.equal(audits.length, 1);
    const audit = audits[0];
    assert.deepEqual(audit?.actor, {
      issuer,
      subject: owner.subject,
      agentId: "owner-write-agent",
      grantId: f.ownerWrite.grantId,
      credentialId: f.ownerWrite.credentialId,
    });
    const provenance = f.db
      .prepare(
        "SELECT local_connection_id,provider_connection_id,provider_account_id,provider_transaction_id,observation_revision,snapshot_id,mapping_revision,request_id FROM provider_ledger_import_provenance",
      )
      .get() as Record<string, unknown>;
    assert.deepEqual(
      { ...provenance },
      {
        local_connection_id: "local-a",
        provider_connection_id: "institution-a",
        provider_account_id: "provider-account-a",
        provider_transaction_id: "tx-1",
        observation_revision: 1,
        snapshot_id: "snapshot-1",
        mapping_revision: 1,
        request_id: "import-1",
      },
    );
  } finally {
    await f.cleanup();
  }
});

test("MCP rejects forged import fields and revokes grants or credentials without new rows", async () => {
  const f = fixture();
  try {
    const before = count(f.db, "ledger_source_observations");
    for (const argumentsValue of [
      { ...listInput, householdId: "household-forged" },
      { ...commitInput, actor: owner },
      { ...commitInput, householdId: "household-forged" },
    ]) {
      const name =
        "actor" in argumentsValue || "requestId" in argumentsValue
          ? "import_staged_transactions"
          : "list_staged_transactions";
      const response = await f.runtime.mcp.fetch(
        rpc(f.ownerWrite.token, 20 + before, "tools/call", { name, arguments: argumentsValue }),
      );
      assert.equal(response.status, 200);
      const invalidMessage = await message(response);
      assert.equal((invalidMessage.result as { isError?: boolean }).isError, true);
    }
    assert.equal(count(f.db, "ledger_source_observations"), before);

    f.storage.agentGrants().revoke({
      id: f.ownerRead.grantId,
      householdId: "household-a",
      revokedAt: "2028-04-02T00:00:00.000Z",
      actor: owner,
    });
    const revokedGrant = await f.runtime.mcp.fetch(rpc(f.ownerRead.token, 30, "tools/list"));
    assert.equal(revokedGrant.status, 401);
    assert.equal(count(f.db, "ledger_source_observations"), before);

    f.storage.agentCredentials().revoke({
      id: f.ownerWrite.credentialId,
      householdId: "household-a",
      revokedAt: "2028-04-02T00:00:00.000Z",
      actor: owner,
    });
    const revokedCredential = await f.runtime.mcp.fetch(
      rpc(f.ownerWrite.token, 31, "tools/call", {
        name: "import_staged_transactions",
        arguments: commitInput,
      }),
    );
    assert.equal(revokedCredential.status, 401);
    assert.equal(count(f.db, "ledger_source_observations"), before);
  } finally {
    await f.cleanup();
  }
});
