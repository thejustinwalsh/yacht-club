import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { generateAgentCredential } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { openStorage } from "../storage/index.ts";
import { ProviderObservationsStore } from "../storage/provider-observations.ts";
import { createAgentProviderTransactionService } from "./agent-provider-transaction-service.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const reader = { issuer: actor.issuer, subject: "reader" };
const observedAt = "2026-01-01T00:00:00.000Z";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-provider-transaction-"));
  const storage = openStorage({ path: join(directory, "app.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.bootstrapMembership({ householdId: "household-a", ...actor, role: "owner", actor });
  storage.bootstrapMembership({ householdId: "household-a", ...reader, role: "read-only", actor });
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
  storage.providerAccountMappings(actor).saveMapping({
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
    householdId = "household-a",
  ) {
    const grant = storage.agentGrants().create({
      id,
      agentId,
      householdId,
      issuer: principal.issuer,
      subject: principal.subject,
      capabilities,
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: observedAt,
      actor,
    });
    const generated = generateAgentCredential();
    const saved = storage.agentCredentials().create({
      id: generated.id,
      grantId: grant.id,
      tokenDigest: generated.tokenDigest,
      createdAt: observedAt,
      actor,
    });
    return { ...generated, credentialId: saved.id, grantId: grant.id };
  }

  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  storage.bootstrapMembership({ householdId: "household-b", ...actor, role: "owner", actor });

  return {
    directory,
    storage,
    ownerWrite: credential("grant-write", "write-agent", actor, ["read", "import:write"]),
    ownerRead: credential("grant-owner-read", "owner-read-agent", actor, ["read"]),
    reader: credential("grant-reader", "reader-agent", reader, ["read"]),
    otherHousehold: credential(
      "grant-other-household",
      "other-agent",
      actor,
      ["read", "import:write"],
      "household-b",
    ),
    cleanup() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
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
  approvals: [{ providerTransactionId: "tx-1", revision: 1, classification: "purchase" as const }],
};

function serviceFor(storage: ReturnType<typeof openStorage>, now = () => new Date(observedAt)) {
  return createAgentProviderTransactionService({ storage, householdId: "household-a", now });
}

function count(db: DatabaseSync, table: string): number {
  return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
}

test("lists staged facts and commits a scoped import exactly once with provenance", () => {
  const f = fixture();
  try {
    const service = serviceFor(f.storage);
    const page = service.list({ accessToken: f.ownerWrite.token, input: listInput });
    assert.equal(page.transactions[0]?.providerTransactionId, "tx-1");
    const result = service.commit({ accessToken: f.ownerWrite.token, input: commitInput });
    assert.equal(result.createdCount, 1);
    assert.equal(result.replayed, false);
    const replacementPage = service.list({
      accessToken: f.ownerRead.token,
      input: { ...listInput, replacementQuery: "Synthetic purchase" },
    });
    assert.deepEqual(replacementPage.replacementCandidates, [
      {
        sourceId: result.importedSourceIds[0],
        providerTransactionId: "tx-1",
        description: "Synthetic purchase",
        postedAt: "2023-11-14T22:13:20.000Z",
        amount: { currency: "USD", minor: "-125" },
        classification: "purchase",
        postingStatus: "pending",
      },
    ]);
    assert.equal(replacementPage.replacementCandidatesTruncated, false);
    assert.equal(replacementPage.transactions[0]?.providerTransactionId, "tx-1");
    const replay = service.commit({ accessToken: f.ownerWrite.token, input: commitInput });
    assert.equal(replay.replayed, true);
    const db = (f.storage as unknown as { database: DatabaseSync }).database;
    assert.equal(count(db, "ledger_source_observations"), 1);
    assert.equal(count(db, "provider_ledger_import_provenance"), 1);
    const event = f.storage
      .forHousehold("household-a")
      .listAuditEvents()
      .find((item) => item.action === "ledger.imported");
    assert.deepEqual(event?.actor, {
      issuer: actor.issuer,
      subject: actor.subject,
      agentId: "write-agent",
      grantId: f.ownerWrite.grantId,
      credentialId: f.ownerWrite.credentialId,
    });
  } finally {
    f.cleanup();
  }
});

test("replacement queries are optional and bounded before any staged read", () => {
  const f = fixture();
  try {
    const service = serviceFor(f.storage);
    const page = service.list({
      accessToken: f.ownerRead.token,
      input: { ...listInput, replacementQuery: "" },
    });
    assert.deepEqual(page.replacementCandidates, []);
    assert.equal(page.replacementCandidatesTruncated, false);
    for (const replacementQuery of ["x".repeat(121), "bad\u0000query"]) {
      assert.throws(
        () =>
          service.list({
            accessToken: f.ownerRead.token,
            input: { ...listInput, replacementQuery },
          }),
        /Replacement query is invalid/,
      );
    }
  } finally {
    f.cleanup();
  }
});

test("scopes staged reads and writes to owner grants and the selected household", () => {
  const f = fixture();
  try {
    const db = (f.storage as unknown as { database: DatabaseSync }).database;
    const before = count(db, "ledger_source_observations");
    const service = serviceFor(f.storage);
    assert.doesNotThrow(() => service.list({ accessToken: f.ownerRead.token, input: listInput }));
    for (const token of [f.reader.token, f.ownerRead.token, f.otherHousehold.token]) {
      assert.throws(
        () => service.commit({ accessToken: token, input: commitInput }),
        AgentWriteAuthorizationError,
      );
    }
    assert.throws(
      () => service.list({ accessToken: f.reader.token, input: listInput }),
      AgentWriteAuthorizationError,
    );
    assert.throws(
      () => service.list({ accessToken: f.otherHousehold.token, input: listInput }),
      AgentWriteAuthorizationError,
    );
    assert.equal(count(db, "ledger_source_observations"), before);
  } finally {
    f.cleanup();
  }
});

test("propagates changed request, stale snapshot, and mapping fences without partial writes", () => {
  const f = fixture();
  try {
    const service = serviceFor(f.storage);
    service.commit({ accessToken: f.ownerWrite.token, input: commitInput });
    assert.throws(
      () =>
        service.commit({
          accessToken: f.ownerWrite.token,
          input: {
            ...commitInput,
            approvals: [{ ...commitInput.approvals[0], classification: "refund" }],
          },
        }),
      /conflict|replay/i,
    );
    assert.throws(
      () =>
        service.commit({
          accessToken: f.ownerWrite.token,
          input: { ...commitInput, mappingRevision: 2, requestId: "mapping-2" },
        }),
      /fence|mapping|snapshot/i,
    );
    assert.throws(
      () =>
        service.commit({
          accessToken: f.ownerWrite.token,
          input: { ...commitInput, snapshotId: "snapshot-old", requestId: "snapshot-2" },
        }),
      /fence|mapping|snapshot/i,
    );
    const db = (f.storage as unknown as { database: DatabaseSync }).database;
    assert.equal(count(db, "ledger_source_observations"), 1);
  } finally {
    f.cleanup();
  }
});

test("revocation at the commit transaction boundary prevents ledger and audit mutation", () => {
  const f = fixture();
  try {
    let revoked = false;
    const revokingStorage = new Proxy(f.storage, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return (work: () => unknown) => {
            if (!revoked) {
              revoked = true;
              target.agentCredentials().revoke({
                id: f.ownerWrite.credentialId,
                householdId: "household-a",
                revokedAt: "2026-01-02T00:00:00.000Z",
                actor,
              });
            }
            return target.transaction(work);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    const service = serviceFor(revokingStorage);
    const db = (f.storage as unknown as { database: DatabaseSync }).database;
    const financialImportAudits = () =>
      f.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "ledger.imported").length;
    const beforeFinancialImportAudits = financialImportAudits();
    assert.throws(
      () => service.commit({ accessToken: f.ownerWrite.token, input: commitInput }),
      /denied|authorized|authentication/i,
    );
    assert.equal(count(db, "ledger_source_observations"), 0);
    assert.equal(financialImportAudits(), beforeFinancialImportAudits);
  } finally {
    f.cleanup();
  }
});
