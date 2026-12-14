import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import { generateAgentCredential } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { openStorage } from "../storage/index.ts";
import { createAgentLedgerImportService } from "./agent-ledger-import-service.ts";

const issuer = "https://access.example.test";
const clock = () => new Date("2026-09-30T00:00:00.000Z");

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-ledger-import-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  for (const id of ["household-a", "household-b"]) storage.createHousehold({ id, name: id });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "owner",
    role: "owner",
    actor: { issuer, subject: "owner" },
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "editor",
    role: "editor",
    actor: { issuer, subject: "editor" },
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: { issuer, subject: "reader" },
  });
  storage.bootstrapMembership({
    householdId: "household-b",
    issuer,
    subject: "owner",
    role: "owner",
    actor: { issuer, subject: "owner" },
  });
  storage.forHousehold("household-a").createAccount({
    id: "checking-a",
    name: "Checking",
    kind: "checking",
    currency: "USD",
  });

  const grants = new Map<string, { grantId: string; credentialId: string; token: string }>();
  function add(key: string, subject: string, householdId = "household-a") {
    const grantId = `grant-${key}`;
    const agentId = `agent-${key}`;
    storage.agentGrants().create({
      id: grantId,
      agentId,
      householdId,
      issuer,
      subject,
      capabilities: ["read", "import:write"],
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: { issuer, subject },
    });
    const generated = generateAgentCredential();
    const credential = storage.agentCredentials().create({
      id: `credential-${key}`,
      grantId,
      tokenDigest: generated.tokenDigest,
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: { issuer, subject },
    });
    const value = { grantId, credentialId: credential.id, token: generated.token };
    grants.set(key, value);
    return value;
  }
  add("owner", "owner");
  add("owner-2", "owner");
  add("editor", "editor");
  add("reader", "reader");
  add("other", "owner", "household-b");
  return {
    storage,
    grants,
    path: join(directory, "ledger.sqlite"),
    service: createAgentLedgerImportService({ storage, householdId: "household-a", now: clock }),
    close() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function input(
  requestId = "import-1",
  classification: "income" | "paycheck" = "income",
  sourceId = "source-1",
) {
  return {
    requestId,
    transactions: [
      {
        sourceId,
        accountId: "checking-a",
        postedAt: "2026-09-29T12:00:00.000Z",
        amount: { currency: "USD", minor: "1250" },
        status: "posted" as const,
        classification,
      },
    ],
    pairs: [],
  };
}

test("owner and editor agents import through the same reconciler and audit full provenance", () => {
  const f = fixture();
  try {
    assert.equal(
      f.service.import({ accessToken: f.grants.get("owner")!.token, input: input() }).replayed,
      false,
    );
    assert.equal(
      f.service.import({
        accessToken: f.grants.get("editor")!.token,
        input: input("import-2", "income", "source-2"),
      }).created.length,
      1,
    );
    const events = f.storage
      .forHousehold("household-a")
      .listAuditEvents()
      .filter((item) => item.action === "ledger.imported");
    assert.equal(events.length, 2);
    // Imports can share a timestamp; verify provenance without assuming tie order.
    for (const subject of ["owner", "editor"]) {
      const event = events.find((item) => item.actor?.subject === subject);
      assert.deepEqual(event?.actor, {
        issuer,
        subject,
        agentId: `agent-${subject}`,
        grantId: `grant-${subject}`,
        credentialId: `credential-${subject}`,
      });
    }
  } finally {
    f.close();
  }
});

test("rejects extra household or actor fields before insertion and denies readonly or foreign grants", () => {
  const f = fixture();
  try {
    assert.throws(
      () =>
        f.service.import({
          accessToken: f.grants.get("owner")!.token,
          input: { ...input(), householdId: "household-b" },
        }),
      /unsupported fields/,
    );
    assert.throws(
      () =>
        f.service.import({
          accessToken: f.grants.get("owner")!.token,
          input: { ...input(), actor: {} },
        }),
      /unsupported fields/,
    );
    for (const key of ["reader", "other"] as const) {
      assert.throws(
        () => f.service.import({ accessToken: f.grants.get(key)!.token, input: input() }),
        AgentWriteAuthorizationError,
      );
    }
    assert.equal(f.storage.listLedgerSources("household-a").length, 0);
  } finally {
    f.close();
  }
});

test("rechecks revocation and role changes at the transaction boundary", () => {
  const f = fixture();
  try {
    const token = f.grants.get("owner")!.token;
    let revoked = false;
    const revokingStorage = new Proxy(f.storage, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return (work: () => unknown) => {
            if (!revoked) {
              revoked = true;
              target.agentGrants().revoke({
                id: "grant-owner",
                householdId: "household-a",
                revokedAt: "2026-09-30T00:00:00.000Z",
                actor: { issuer, subject: "owner" },
              });
            }
            return target.transaction(work);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    assert.throws(
      () =>
        createAgentLedgerImportService({
          storage: revokingStorage,
          householdId: "household-a",
          now: clock,
        }).import({ accessToken: token, input: input() }),
      AgentWriteAuthorizationError,
    );
    const editorToken = f.grants.get("editor")!.token;
    const db = (
      f.storage as unknown as {
        database: { prepare(sql: string): { run(...values: unknown[]): unknown } };
      }
    ).database;
    let downgraded = false;
    const downgradingStorage = new Proxy(f.storage, {
      get(target, property, receiver) {
        if (property === "transaction") {
          return (work: () => unknown) => {
            if (!downgraded) {
              downgraded = true;
              db.prepare(
                "UPDATE household_memberships SET role = ? WHERE household_id = ? AND issuer = ? AND subject = ?",
              ).run("read-only", "household-a", issuer, "editor");
            }
            return target.transaction(work);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    assert.throws(
      () =>
        createAgentLedgerImportService({
          storage: downgradingStorage,
          householdId: "household-a",
          now: clock,
        }).import({ accessToken: editorToken, input: input() }),
      AgentWriteAuthorizationError,
    );
    assert.equal(f.storage.listLedgerSources("household-a").length, 0);
  } finally {
    f.close();
  }
});

test("same request replays, changed payload conflicts, and credential rotation preserves replay", () => {
  const f = fixture();
  try {
    const first = f.service.import({ accessToken: f.grants.get("owner")!.token, input: input() });
    assert.equal(first.replayed, false);
    assert.equal(
      f.service.import({ accessToken: f.grants.get("owner")!.token, input: input() }).replayed,
      true,
    );
    assert.throws(
      () => f.service.import({ accessToken: f.grants.get("editor")!.token, input: input() }),
      /conflict|different payload/i,
    );
    assert.throws(
      () => f.service.import({ accessToken: f.grants.get("owner-2")!.token, input: input() }),
      /conflict|different payload/i,
    );
    assert.throws(
      () =>
        f.service.import({
          accessToken: f.grants.get("owner")!.token,
          input: {
            ...input(),
            transactions: [
              { ...input().transactions[0], amount: { currency: "USD", minor: "1251" } },
            ],
          },
        }),
      /conflict|different payload/i,
    );

    const rotated = generateAgentCredential();
    f.storage.agentCredentials().create({
      id: "credential-owner-rotated",
      grantId: "grant-owner",
      tokenDigest: rotated.tokenDigest,
      createdAt: "2026-09-30T00:01:00.000Z",
      actor: { issuer, subject: "owner" },
    });
    f.storage.agentCredentials().revoke({
      id: "credential-owner",
      householdId: "household-a",
      revokedAt: "2026-09-30T00:02:00.000Z",
      actor: { issuer, subject: "owner" },
    });
    assert.equal(f.service.import({ accessToken: rotated.token, input: input() }).replayed, true);
  } finally {
    f.close();
  }
});

test("receipt and paycheck review survive reopening SQLite", () => {
  const f = fixture();
  try {
    const request = input("paycheck-import", "paycheck");
    const first = f.service.import({ accessToken: f.grants.get("owner")!.token, input: request });
    assert.equal(first.replayed, false);
    assert.equal(f.storage.listPendingPaycheckReviewInbox("household-a").length, 1);
    f.storage.close();
    const reopened = openStorage({ path: f.path });
    try {
      const service = createAgentLedgerImportService({
        storage: reopened,
        householdId: "household-a",
        now: clock,
      });
      assert.equal(
        service.import({ accessToken: f.grants.get("owner")!.token, input: request }).replayed,
        true,
      );
      assert.equal(reopened.listPendingPaycheckReviewInbox("household-a").length, 1);
    } finally {
      reopened.close();
    }
  } finally {
    f.close();
  }
});
