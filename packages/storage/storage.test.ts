import { migrations } from "./migrations.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { AccountConflictError, openStorage, SetupDraftRevisionConflictError } from "./index.ts";
import { type SetupDraftDto } from "../domain/src/setup.ts";

function temporaryDatabase(): { readonly path: string; dispose(): void } {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-storage-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function createLedger(path: string) {
  const storage = openStorage({ path });
  storage.createHousehold({
    id: "household-a",
    name: "A household",
    createdAt: "2026-09-29T00:00:00.000Z",
  });
  const household = storage.forHousehold("household-a");
  household.createAccount({
    id: "checking-a",
    name: "Checking",
    kind: "depository",
    currency: "USD",
    externalId: "provider-checking-a",
    createdAt: "2026-09-29T00:00:00.000Z",
  });
  return { storage, household };
}

const draft = (currency = "USD"): SetupDraftDto => ({
  baseCurrency: { status: "known", value: currency },
  householdTimeZone: { status: "not-entered" },
  asOfOn: { status: "not-entered" },
  availableFunds: { status: "not-entered" },
  incomeSources: { status: "not-entered" },
  obligations: { status: "not-entered" },
  emptyObligationsAcknowledged: false,
});

const actor = { issuer: "https://access.example.test", subject: "person-a" };

test("persists an exact imported transaction across a close and reopen", () => {
  const database = temporaryDatabase();
  try {
    const first = createLedger(database.path);
    first.household.importTransactions({
      id: "import-a",
      source: "fixture-provider",
      idempotencyKey: "batch-a",
      importedAt: "2026-09-29T00:00:00.000Z",
      transactions: [
        {
          id: "transaction-a",
          accountId: "checking-a",
          externalId: "provider-transaction-a",
          postedAt: "2026-09-28T00:00:00.000Z",
          description: "Deposit",
          amount: { currency: "USD", minor: "900719925474099312345678901" },
          kind: "income",
          createdAt: "2026-09-29T00:00:00.000Z",
        },
      ],
    });
    first.storage.close();

    const reopened = openStorage({ path: database.path });
    const transactions = reopened.forHousehold("household-a").listTransactions();
    assert.equal(transactions.length, 1);
    assert.equal(transactions[0]?.amount.minor, "900719925474099312345678901");
    assert.equal(transactions[0]?.amount.currency, "USD");
    reopened.close();
  } finally {
    database.dispose();
  }
});

test("migrations are idempotent when a database is reopened", () => {
  const database = temporaryDatabase();
  try {
    const first = openStorage({ path: database.path });
    assert.deepEqual(
      first.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
    first.close();

    const second = openStorage({ path: database.path });
    assert.deepEqual(
      second.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
    second.close();
  } finally {
    database.dispose();
  }
});

test("account creation replays an identical request id without duplicating its actor audit", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    const input = {
      id: "stable-client-request",
      name: "Savings",
      kind: "savings",
      currency: "USD",
      actor,
    };
    const created = household.createAccount(input);
    assert.deepEqual(household.createAccount(input), created);
    assert.equal(
      storage.listAccounts("household-a").filter((account) => account.id === input.id).length,
      1,
    );
    const audits = household.listAuditEvents().filter((event) => event.entityId === input.id);
    assert.equal(audits.length, 1);
    assert.deepEqual(audits[0]?.actor, actor);
    assert.throws(
      () => household.createAccount({ ...input, name: "Changed" }),
      AccountConflictError,
    );
    storage.close();
  } finally {
    database.dispose();
  }
});

test("the transaction helper rolls back all writes when work throws", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    assert.throws(() => {
      storage.transaction(() => {
        household.createAccount({
          id: "rollback-account",
          name: "Should disappear",
          kind: "depository",
          currency: "USD",
        });
        throw new Error("abort the write");
      });
    }, /abort the write/);
    assert.equal(household.getAccount("rollback-account"), undefined);
    storage.close();
  } finally {
    database.dispose();
  }
});

test("household repositories cannot read another household's records", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household: first } = createLedger(database.path);
    storage.createHousehold({ id: "household-b", name: "B household" });
    const second = storage.forHousehold("household-b");
    second.createAccount({
      id: "checking-b",
      name: "B checking",
      kind: "depository",
      currency: "USD",
    });

    first.importTransactions({
      source: "fixture-provider",
      idempotencyKey: "a-only",
      transactions: [
        {
          accountId: "checking-a",
          externalId: "a-transaction",
          postedAt: "2026-09-28T00:00:00.000Z",
          description: "Only A can read this",
          amount: { currency: "USD", minor: "100" },
          kind: "income",
        },
      ],
    });

    assert.equal(first.listTransactions().length, 1);
    assert.equal(second.listTransactions().length, 0);
    assert.equal(second.getAccount("checking-a"), undefined);
    assert.throws(
      () =>
        second.importTransactions({
          source: "fixture-provider",
          idempotencyKey: "b-using-a-account",
          transactions: [
            {
              accountId: "checking-a",
              externalId: "forbidden",
              postedAt: "2026-09-28T00:00:00.000Z",
              description: "Should rollback",
              amount: { currency: "USD", minor: "100" },
              kind: "income",
            },
          ],
        }),
      /does not belong/,
    );
    assert.equal(second.listTransactions().length, 0);
    storage.close();
  } finally {
    database.dispose();
  }
});

test("a repeated external transaction is idempotent across distinct import batches", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    const first = household.importTransactions({
      id: "batch-one",
      source: "fixture-provider",
      idempotencyKey: "one",
      transactions: [
        {
          accountId: "checking-a",
          externalId: "external-duplicate",
          postedAt: "2026-09-28T00:00:00.000Z",
          description: "First import",
          amount: { currency: "USD", minor: "100" },
          kind: "expense",
        },
      ],
    });
    const second = household.importTransactions({
      id: "batch-two",
      source: "fixture-provider",
      idempotencyKey: "two",
      transactions: [
        {
          accountId: "checking-a",
          externalId: "external-duplicate",
          postedAt: "2026-09-28T00:00:00.000Z",
          description: "Same provider transaction",
          amount: { currency: "USD", minor: "100" },
          kind: "expense",
        },
      ],
    });
    const replay = household.importTransactions({
      source: "fixture-provider",
      idempotencyKey: "one",
      transactions: [],
    });

    assert.deepEqual(first, {
      batchId: "batch-one",
      alreadyProcessed: false,
      inserted: 1,
      duplicates: 0,
    });
    assert.deepEqual(second, {
      batchId: "batch-two",
      alreadyProcessed: false,
      inserted: 0,
      duplicates: 1,
    });
    assert.deepEqual(replay, {
      batchId: "batch-one",
      alreadyProcessed: true,
      inserted: 0,
      duplicates: 0,
    });
    assert.equal(household.listTransactions().length, 1);
    storage.close();
  } finally {
    database.dispose();
  }
});

test("rejects non-canonical minor units at the storage boundary", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    assert.throws(
      () =>
        household.importTransactions({
          source: "fixture-provider",
          idempotencyKey: "invalid-money",
          transactions: [
            {
              accountId: "checking-a",
              externalId: "invalid",
              postedAt: "2026-09-28T00:00:00.000Z",
              description: "Not an integer",
              amount: { currency: "USD", minor: "1.25" },
              kind: "expense",
            },
          ],
        }),
      /canonical base-10 integer/,
    );
    assert.equal(household.listTransactions().length, 0);
    storage.close();
  } finally {
    database.dispose();
  }
});

test("setup drafts persist, require the expected revision, and replay a request id exactly", () => {
  const database = temporaryDatabase();
  try {
    const { storage } = createLedger(database.path);
    const first = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: draft(),
      actor,
      requestId: "setup-save-a",
    });
    assert.equal(first.revision, 1);
    assert.equal(first.replayed, false);

    const replay = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: draft(),
      actor,
      requestId: "setup-save-a",
    });
    assert.equal(replay.revision, 1);
    assert.equal(replay.replayed, true);

    const second = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 1,
      draft: draft("CAD"),
      actor,
    });
    assert.equal(second.revision, 2);
    assert.throws(
      () =>
        storage.saveSetupDraft({
          householdId: "household-a",
          expectedRevision: 1,
          draft: draft(),
          actor,
        }),
      SetupDraftRevisionConflictError,
    );
    storage.close();

    const reopened = openStorage({ path: database.path });
    assert.deepEqual(reopened.getSetupDraft("household-a"), {
      householdId: "household-a",
      draft: draft("CAD"),
      revision: 2,
      updatedAt: second.updatedAt,
      updatedBy: actor,
    });
    assert.deepEqual(reopened.getSetupSaveReceipt("household-a", "setup-save-a"), {
      householdId: "household-a",
      expectedRevision: 0,
      revision: 1,
      draft: draft(),
      updatedAt: first.updatedAt,
      updatedBy: actor,
      preparedBudgetUpdateJson: JSON.stringify({ action: "preserve" }),
      preparedBudgetStageId: null,
    });
    assert.equal(reopened.getSetupSaveReceipt("household-b", "setup-save-a"), null);
    assert.equal(reopened.getSetupSaveReceipt("household-a", "missing-request"), null);
    reopened.close();
  } finally {
    database.dispose();
  }
});

test("setup drafts and memberships stay scoped to the named household", () => {
  const database = temporaryDatabase();
  try {
    const { storage } = createLedger(database.path);
    storage.createHousehold({ id: "household-b", name: "B household" });
    assert.equal(storage.getMembership({ householdId: "household-a", ...actor }), null);

    const membership = storage.bootstrapMembership({
      householdId: "household-a",
      ...actor,
      role: "owner",
      actor,
      createdAt: "2026-09-29T00:00:00.000Z",
    });
    assert.deepEqual(membership, {
      householdId: "household-a",
      ...actor,
      role: "owner",
      createdAt: "2026-09-29T00:00:00.000Z",
      createdBy: actor,
    });
    assert.equal(storage.getMembership({ householdId: "household-b", ...actor }), null);

    storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: draft(),
      actor,
    });
    assert.equal(storage.getSetupDraft("household-b"), null);
    assert.equal(storage.getSetupDraft("household-a")?.revision, 1);
    storage.close();
  } finally {
    database.dispose();
  }
});

test("setup save and its audit entry roll back together", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    assert.throws(
      () =>
        storage.transaction(() => {
          storage.saveSetupDraft({
            householdId: "household-a",
            expectedRevision: 0,
            draft: draft(),
            actor,
          });
          throw new Error("abort setup save");
        }),
      /abort setup save/,
    );
    assert.equal(storage.getSetupDraft("household-a"), null);
    assert.equal(
      household.listAuditEvents().some((event) => event.action === "setup-draft.saved"),
      false,
    );
    storage.close();
  } finally {
    database.dispose();
  }
});

test("storage rejects malformed nested drafts and bounded request identifiers before persistence", () => {
  const database = temporaryDatabase();
  try {
    const { storage, household } = createLedger(database.path);
    const malformed = structuredClone(draft()) as unknown as {
      availableFunds: unknown;
    };
    malformed.availableFunds = {
      status: "known",
      value: { currency: "usd", minor: "0" },
    };
    assert.throws(() =>
      storage.saveSetupDraft({
        householdId: "household-a",
        expectedRevision: 0,
        draft: malformed as SetupDraftDto,
        actor,
      }),
    );
    assert.throws(
      () =>
        storage.saveSetupDraft({
          householdId: "household-a",
          expectedRevision: 0,
          draft: draft(),
          actor,
          requestId: "x".repeat(129),
        }),
      /at most 128 characters/,
    );
    assert.equal(storage.getSetupDraft("household-a"), null);
    assert.equal(
      household.listAuditEvents().some((event) => event.action === "setup-draft.saved"),
      false,
    );
    storage.close();
  } finally {
    database.dispose();
  }
});

test("household creation and explicit membership bootstrap safely join an outer transaction", () => {
  const database = temporaryDatabase();
  try {
    const storage = openStorage({ path: database.path });
    storage.transaction(() => {
      storage.createHousehold({
        id: "household-bootstrap",
        name: "Bootstrap household",
      });
      storage.bootstrapMembership({
        householdId: "household-bootstrap",
        ...actor,
        role: "owner",
        actor,
      });
    });
    assert.equal(
      storage.getMembership({ householdId: "household-bootstrap", ...actor })?.role,
      "owner",
    );
    storage.close();
  } finally {
    database.dispose();
  }
});
