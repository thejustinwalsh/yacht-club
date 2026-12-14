import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { LedgerImportRequestConflictError, openStorage, type ImportLedgerInput } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const postedAt = "2028-03-01T12:00:00.000Z";

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-ledger-import-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

function fixture(path: string) {
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.createHousehold({ id: "household-b", name: "B" });
  for (const [id, householdId] of [
    ["checking-a", "household-a"],
    ["card-a", "household-a"],
    ["checking-b", "household-b"],
  ] as const) {
    storage
      .forHousehold(householdId)
      .createAccount({ id, name: id, kind: "depository", currency: "USD" });
  }
  return storage;
}

const source = (
  sourceId: string,
  accountId: string,
  classification: "purchase" | "transfer",
  minor: string,
) => ({
  sourceId,
  accountId,
  postedAt,
  amount: { currency: "USD", minor },
  status: "posted" as const,
  classification,
});

test("refund import persists and replays without income or paycheck review", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  const input: ImportLedgerInput = {
    householdId: "household-a",
    actor,
    requestId: "refund-import",
    transactions: [
      {
        ...source("returned-purchase", "checking-a", "purchase", "1250"),
        classification: "refund",
      },
    ],
    pairs: [],
  };
  try {
    const result = storage.importLedger(input);
    assert.deepEqual(result.createdPostedTotals[0], {
      currency: "USD",
      income: { currency: "USD", minor: "0" },
      paychecks: { currency: "USD", minor: "0" },
      spending: { currency: "USD", minor: "-1250" },
      netActivity: { currency: "USD", minor: "1250" },
    });
    assert.equal(storage.importLedger(input).replayed, true);
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 0);
    assert.equal(storage.listLedgerSources("household-a")[0]?.classification, "refund");
  } finally {
    storage.close();
  }
  try {
    const reopened = openStorage({ path: temporary.path });
    try {
      assert.equal(reopened.listLedgerSources("household-a")[0]?.classification, "refund");
      assert.equal(reopened.importLedger(input).replayed, true);
    } finally {
      reopened.close();
    }
  } finally {
    temporary.dispose();
  }
});

test("imports immutable sources and cross-batch pair decisions with receipt replay", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  try {
    const first: ImportLedgerInput = {
      householdId: "household-a",
      actor,
      requestId: "import-one",
      transactions: [source("transfer-debit", "checking-a", "transfer", "-250")],
      pairs: [],
    };
    const imported = storage.importLedger(first);
    assert.equal(imported.replayed, false);
    assert.deepEqual(
      imported.unresolvedMovements.map((item) => item.sourceId),
      ["transfer-debit"],
    );
    const replay = storage.importLedger({
      ...first,
      pairs: [],
      transactions: [...first.transactions],
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.created.length, 1);

    const paired = storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "import-two",
      transactions: [source("transfer-credit", "card-a", "transfer", "250")],
      pairs: [
        {
          id: "transfer-pair",
          kind: "transfer",
          debitSourceId: "transfer-debit",
          creditSourceId: "transfer-credit",
        },
      ],
    });
    assert.deepEqual(
      paired.createdPairs.map((item) => item.id),
      ["transfer-pair"],
    );
    assert.deepEqual(paired.unresolvedMovements, []);
    assert.equal(storage.listLedgerSources("household-a").length, 2);
    assert.equal(storage.listLedgerPairs("household-a").length, 1);
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "ledger.imported").length,
      2,
    );

    assert.throws(
      () =>
        storage.importLedger({
          ...first,
          transactions: [source("transfer-debit", "checking-a", "transfer", "-251")],
        }),
      LedgerImportRequestConflictError,
    );
    storage.close();
    const reopened = openStorage({ path: temporary.path });
    assert.equal(reopened.listLedgerSources("household-a").length, 2);
    assert.equal(reopened.listLedgerPairs("household-a")[0]?.id, "transfer-pair");
    reopened.close();
  } finally {
    temporary.dispose();
  }
});

test("rejects cross-household accounts and rolls source inserts back when reconciliation fails", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  try {
    assert.throws(
      () =>
        storage.importLedger({
          householdId: "household-a",
          actor,
          transactions: [source("wrong-household", "checking-b", "purchase", "-1")],
          pairs: [],
        }),
      /does not belong/,
    );
    assert.equal(storage.listLedgerSources("household-a").length, 0);

    storage
      .forHousehold("household-a")
      .createAccount({ id: "euro-a", name: "Euro", kind: "depository", currency: "EUR" });
    assert.throws(
      () =>
        storage.importLedger({
          householdId: "household-a",
          actor,
          transactions: [source("wrong-currency", "euro-a", "purchase", "-1")],
          pairs: [],
        }),
      /currency must match/,
    );
    assert.equal(storage.listLedgerSources("household-a").length, 0);

    assert.throws(
      () =>
        storage.importLedger({
          householdId: "household-a",
          actor,
          transactions: [
            source("debit", "checking-a", "transfer", "-10"),
            source("credit", "card-a", "transfer", "9"),
          ],
          pairs: [
            { id: "bad-pair", kind: "transfer", debitSourceId: "debit", creditSourceId: "credit" },
          ],
        }),
      /equal and opposite/,
    );
    assert.equal(storage.listLedgerSources("household-a").length, 0);
    assert.equal(storage.listLedgerPairs("household-a").length, 0);
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("a source retry without a request id preserves the supplied timestamp spelling", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  try {
    const transaction = {
      ...source("provider:purchase:1", "checking-a", "purchase", "-100"),
      postedAt: "2028-03-01T12:00:00Z",
    };
    const first = storage.importLedger({
      householdId: "household-a",
      actor,
      transactions: [transaction],
      pairs: [],
    });
    const retry = storage.importLedger({
      householdId: "household-a",
      actor,
      transactions: [transaction],
      pairs: [],
    });
    assert.equal(first.created.length, 1);
    assert.deepEqual(retry.duplicateSourceIds, ["provider:purchase:1"]);
    assert.equal(storage.listLedgerSources("household-a")[0]?.postedAt, "2028-03-01T12:00:00Z");
  } finally {
    storage.close();
    temporary.dispose();
  }
});
