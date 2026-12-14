import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  openStorage,
  CreditCardStatementRequestConflictError,
  CreditCardStatementRevisionConflictError,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const otherActor = { issuer: "https://access.example.test", subject: "editor" };
const statement = (accountId = "card", changes: Record<string, unknown> = {}) => ({
  accountId,
  asOfOn: "2028-03-01",
  balance: { currency: "USD", minor: "123450" },
  annualAprPercent: "21.99",
  minimumPayment: { currency: "USD", minor: "3500" },
  nextPaymentOn: "2028-03-15",
  source: "issuer statement",
  ...changes,
});
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-club-card-statements-"));
  const path = join(dir, "ledger.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.createHousehold({ id: "household-b", name: "B" });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "card", name: "Card", kind: "credit", currency: "USD", actor });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "debit", name: "Checking", kind: "checking", currency: "USD", actor });
  storage
    .forHousehold("household-b")
    .createAccount({ id: "foreign-card", name: "Card", kind: "credit", currency: "USD", actor });
  return {
    path,
    storage,
    dispose: () => {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const input = (
  accountId = "card",
  expectedRevision = 0,
  requestId = "save-1",
  value = statement(accountId),
) => ({
  householdId: "household-a",
  requestId,
  expectedRevision,
  statement: value,
  actor,
});

test("stores revisions, isolates households, and replays the same actor-bound request after reopen", () => {
  const db = setup();
  try {
    const first = db.storage.saveCreditCardStatement(input());
    assert.equal(first.record.revision, 1);
    assert.equal(first.replayed, false);
    assert.equal(db.storage.saveCreditCardStatement(input()).replayed, true);
    const next = db.storage.saveCreditCardStatement(
      input("card", 1, "save-2", statement("card", { source: "corrected statement" })),
    );
    assert.equal(next.record.revision, 2);
    assert.equal(db.storage.listCreditCardStatements("household-a").length, 1);
    assert.equal(
      db.storage.listCreditCardStatements("household-a")[0]?.statement.source,
      "corrected statement",
    );
    assert.equal(db.storage.listCreditCardStatements("household-b").length, 0);
    assert.equal(
      db.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "credit-card-statement.saved").length,
      2,
    );
    db.storage.close();
    const reopened = openStorage({ path: db.path });
    assert.equal(reopened.listCreditCardStatements("household-a")[0]?.revision, 2);
    assert.equal(reopened.saveCreditCardStatement(input()).record.revision, 1);
    reopened.close();
  } finally {
    db.dispose();
  }
});

test("rejects conflicting replay, stale revisions, unknown, wrong-kind, and mismatched-currency accounts", () => {
  const db = setup();
  try {
    db.storage.saveCreditCardStatement(input());
    assert.throws(
      () => db.storage.saveCreditCardStatement({ ...input(), actor: otherActor }),
      CreditCardStatementRequestConflictError,
    );
    assert.throws(
      () =>
        db.storage.saveCreditCardStatement(
          input("card", 0, "stale", statement("card", { source: "new" })),
        ),
      CreditCardStatementRevisionConflictError,
    );
    assert.throws(
      () =>
        db.storage.saveCreditCardStatement(input("missing", 0, "unknown", statement("missing"))),
      /does not belong/,
    );
    assert.throws(
      () => db.storage.saveCreditCardStatement(input("debit", 0, "wrong-kind", statement("debit"))),
      /credit account/,
    );
    assert.throws(
      () =>
        db.storage.saveCreditCardStatement(
          input(
            "card",
            1,
            "wrong-currency",
            statement("card", {
              balance: { currency: "EUR", minor: "10" },
              minimumPayment: { currency: "EUR", minor: "1" },
            }),
          ),
        ),
      /currency must match/,
    );
  } finally {
    db.dispose();
  }
});

test("statement and audit insert roll back together when an enclosing transaction fails", () => {
  const db = setup();
  try {
    assert.throws(
      () =>
        db.storage.transaction(() => {
          db.storage.saveCreditCardStatement(input());
          throw new Error("abort enclosing operation");
        }),
      /abort enclosing operation/,
    );
    assert.deepEqual(db.storage.listCreditCardStatements("household-a"), []);
    assert.equal(
      db.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "credit-card-statement.saved").length,
      0,
    );
  } finally {
    db.dispose();
  }
});
