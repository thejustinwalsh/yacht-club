import { migrations } from "./migrations.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  TaxAssumptionsOverlapError,
  TaxAssumptionsRequestConflictError,
  TaxAssumptionsRevisionConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const otherActor = { issuer: "https://access.example.test", subject: "editor" };
const sourceEvidence = [
  {
    id: "evidence",
    title: "Synthetic source",
    url: "https://authority.example.test/source",
    retrievedOn: "2028-01-01",
    effectiveFrom: "2028-01-01",
    effectiveThrough: null,
  },
];
function assumptions(
  id = "policy-a",
  status: "draft" | "approved" = "draft",
  from = "2028-01-01",
  through: string | null = null,
  accountIds = ["investment-a"],
) {
  return {
    id,
    effectiveFrom: from,
    effectiveThrough: through,
    status,
    assetTaxProfile: "taxable-security" as const,
    accountIds,
    sourceEvidence,
    components: [
      {
        id: "federal",
        jurisdiction: "US",
        treatment: status === "approved" ? ("supported" as const) : ("unknown" as const),
        sourceEvidenceId: status === "approved" ? "evidence" : null,
        shortTermRateBps: status === "approved" ? 1500 : null,
        longTermRateBps: status === "approved" ? 1000 : null,
      },
    ],
  };
}
function db() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-tax-assumptions-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}
function seed(storage: ReturnType<typeof openStorage>) {
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.forHousehold("household-a").createAccount({
    id: "investment-a",
    name: "Brokerage",
    kind: "investment",
    currency: "USD",
    actor,
  });
}

test("tax assumptions are durable, immutable revisions with current and historical reads", () => {
  const temporary = db();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    const first = storage.saveTaxAssumptions({
      householdId: "household-a",
      requestId: "r1",
      expectedRevision: 0,
      assumptions: assumptions(),
      actor,
    });
    const second = storage.saveTaxAssumptions({
      householdId: "household-a",
      requestId: "r2",
      expectedRevision: 1,
      assumptions: assumptions("policy-a", "draft", "2029-01-01"),
      actor,
    });
    assert.equal(first.revision, 1);
    assert.equal(second.revision, 2);
    assert.equal(storage.listTaxAssumptions("household-a")[0]?.revision, 2);
    assert.equal(storage.listTaxAssumptionRevisions("household-a", "policy-a").length, 2);
    storage.close();
    const reopened = openStorage({ path: temporary.path });
    assert.deepEqual(
      reopened.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
    assert.equal(
      reopened.listTaxAssumptionRevisions("household-a", "policy-a")[0]?.assumptions.effectiveFrom,
      "2028-01-01",
    );
    reopened.close();
  } finally {
    try {
      storage.close();
    } catch {}
    temporary.dispose();
  }
});

test("approved ranges include both boundary dates and isolate actual foreign accounts", () => {
  const temporary = db();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    storage.createHousehold({
      id: "household-b",
      name: "Other synthetic household",
    });
    storage.forHousehold("household-b").createAccount({
      id: "foreign-account",
      name: "Foreign",
      kind: "investment",
      currency: "USD",
      actor,
    });
    storage.forHousehold("household-a").createAccount({
      id: "cash-account",
      name: "Cash",
      kind: "cash",
      currency: "USD",
      actor,
    });
    const save = (
      id: string,
      from: string,
      through: string | null,
      accountIds = ["investment-a"],
    ) =>
      storage.saveTaxAssumptions({
        householdId: "household-a",
        requestId: id,
        expectedRevision: 0,
        assumptions: assumptions(id, "approved", from, through, accountIds),
        actor,
      });
    save("first", "2028-01-01", "2028-06-30");
    assert.throws(() => save("touching", "2028-06-30", "2028-12-31"), TaxAssumptionsOverlapError);
    save("adjacent", "2028-07-01", "2028-12-31");
    assert.throws(
      () => save("foreign", "2029-01-01", null, ["foreign-account"]),
      /does not belong/,
    );
    assert.throws(() => save("cash", "2029-01-01", null, ["cash-account"]), /investment accounts/);
    assert.equal(storage.listTaxAssumptions("household-a").length, 2);
    assert.equal(storage.listTaxAssumptions("household-b").length, 0);
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "tax-assumptions.saved").length,
      2,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("tax assumptions bind actor and payload receipts, revisions, account scope, approval overlap, and demotion", () => {
  const temporary = db();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    const request = {
      householdId: "household-a",
      requestId: "same",
      expectedRevision: 0,
      assumptions: assumptions(),
    };
    assert.equal(storage.saveTaxAssumptions({ ...request, actor }).replayed, false);
    assert.equal(storage.saveTaxAssumptions({ ...request, actor }).replayed, true);
    assert.throws(
      () => storage.saveTaxAssumptions({ ...request, actor: otherActor }),
      TaxAssumptionsRequestConflictError,
    );
    assert.throws(
      () =>
        storage.saveTaxAssumptions({
          householdId: "household-a",
          requestId: "stale",
          expectedRevision: 0,
          assumptions: assumptions("policy-a", "draft", "2029-01-01"),
          actor,
        }),
      TaxAssumptionsRevisionConflictError,
    );
    storage.saveTaxAssumptions({
      householdId: "household-a",
      requestId: "approve",
      expectedRevision: 1,
      assumptions: assumptions("policy-a", "approved", "2028-01-01", "2028-12-31"),
      actor,
    });
    assert.throws(
      () =>
        storage.saveTaxAssumptions({
          householdId: "household-a",
          requestId: "demote",
          expectedRevision: 2,
          assumptions: assumptions("policy-a", "draft", "2030-01-01"),
          actor,
        }),
      /demot|approved/,
    );
    assert.throws(
      () =>
        storage.saveTaxAssumptions({
          householdId: "household-a",
          requestId: "foreign",
          expectedRevision: 0,
          assumptions: assumptions("foreign", "draft", "2028-01-01", null, ["missing"]),
          actor,
        }),
      /does not belong/,
    );
    storage.saveTaxAssumptions({
      householdId: "household-a",
      requestId: "approved",
      expectedRevision: 0,
      assumptions: assumptions("policy-b", "approved", "2029-01-01"),
      actor,
    });
    assert.throws(
      () =>
        storage.saveTaxAssumptions({
          householdId: "household-a",
          requestId: "overlap",
          expectedRevision: 0,
          assumptions: assumptions("policy-c", "approved", "2029-06-01"),
          actor,
        }),
      TaxAssumptionsOverlapError,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});
