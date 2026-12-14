import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL,
  ProviderAccountMappingStore,
} from "./provider-account-mappings.ts";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";
import {
  PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  ProviderObservationsStore,
} from "./provider-observations.ts";
import { PROVIDER_SYNC_MIGRATION_SQL } from "./provider-sync.ts";
import { ProviderMonthEndEvidenceStore } from "./provider-month-end-evidence.ts";

const actor = { issuer: "https://synthetic.invalid", subject: "owner" };
const closeOn = "2026-01-31";
const at = (value: string) => Math.floor(Date.parse(value) / 1000);

function fixture(
  accounts: readonly { id: string; kind: string; currency?: string; householdId?: string }[],
) {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-month-end-"));
  const db = new DatabaseSync(join(directory, "test.sqlite"), {
    enableForeignKeyConstraints: true,
  });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE households(id TEXT PRIMARY KEY, name TEXT, created_at TEXT);
    INSERT INTO households VALUES ('home','Synthetic household','2026-01-01T00:00:00.000Z');
    INSERT INTO households VALUES ('other','Other synthetic household','2026-01-01T00:00:00.000Z');
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, currency TEXT NOT NULL, external_id TEXT, created_at TEXT NOT NULL,
      UNIQUE (id, household_id), FOREIGN KEY (household_id) REFERENCES households(id)
    );
    ${PROVIDER_CONNECTIONS_MIGRATION_SQL}
    ${PROVIDER_SYNC_MIGRATION_SQL}
    ${PROVIDER_OBSERVATIONS_MIGRATION_SQL}
    ${PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL}
  `);
  const createdAt = "2026-01-01T00:00:00.000Z";
  for (const account of accounts)
    db.prepare("INSERT INTO accounts VALUES(?,?,?,?,?,?,?)").run(
      account.id,
      account.householdId ?? "home",
      account.id,
      account.kind,
      account.currency ?? "USD",
      null,
      createdAt,
    );
  const observations = new ProviderObservationsStore(db);
  const mappings = new ProviderAccountMappingStore(db);
  const connections = new Set<string>();
  const receivedTimes = new Map<string, string>();
  const addConnection = (householdId: string, localConnectionId: string) => {
    const key = `${householdId}:${localConnectionId}`;
    if (connections.has(key)) return;
    connections.add(key);
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
      householdId,
      localConnectionId,
      "simplefin",
      localConnectionId.padEnd(64, "x").slice(0, 64),
      "connected",
      "synthetic-ciphertext",
      createdAt,
      createdAt,
      null,
    );
  };
  const stage = (input: {
    householdId?: string;
    localConnectionId?: string;
    snapshotId: string;
    receivedAt: string;
    accounts: readonly { id: string; balance: string; balanceDate: number; currency?: string }[];
    errors?: readonly {
      code: string;
      message: string;
      connectionId?: string;
      accountId?: string;
    }[];
  }) => {
    const householdId = input.householdId ?? "home";
    const localConnectionId = input.localConnectionId ?? "local";
    addConnection(householdId, localConnectionId);
    receivedTimes.set(`${householdId}:${input.snapshotId}`, input.receivedAt);
    observations.saveSnapshot({
      householdId,
      localConnectionId,
      snapshotId: input.snapshotId,
      observedAt: input.receivedAt,
      accounts: {
        connections: [{ connectionId: "institution", name: "Synthetic institution" }],
        errors: [...(input.errors ?? [])],
        accounts: input.accounts.map((account) => ({
          id: account.id,
          connectionId: "institution",
          name: "Synthetic provider account",
          currency: account.currency ?? "USD",
          balance: account.balance,
          balanceDate: account.balanceDate,
          metadata: {},
          transactions: [],
        })),
      },
    });
  };
  const map = (input: {
    householdId?: string;
    accountId: string;
    providerAccountId: string;
    sourceSnapshotId: string;
    localConnectionId?: string;
    currency?: string;
  }) => {
    const householdId = input.householdId ?? "home";
    const localConnectionId = input.localConnectionId ?? "local";
    const sourceReceivedAt = receivedTimes.get(`${householdId}:${input.sourceSnapshotId}`);
    if (!sourceReceivedAt) throw new Error("Mapping source snapshot is missing.");
    const mappedAt = "2026-02-03T00:00:00.000Z";
    mappings.saveMapping({
      householdId,
      localConnectionId,
      providerConnectionId: "institution",
      providerAccountId: input.providerAccountId,
      ledgerAccountId: input.accountId,
      currency: input.currency ?? "USD",
      sourceSnapshotId: input.sourceSnapshotId,
      observedAt: sourceReceivedAt,
      mappedAt,
      actor,
      expectedRevision: 0,
      requestId: `map-${householdId}-${input.accountId}-${input.providerAccountId}`,
    });
  };
  return {
    db,
    stage,
    map,
    read: (month = "2026-01", timezone = "America/Detroit") =>
      new ProviderMonthEndEvidenceStore(db).read("home", month, timezone),
    close() {
      db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("uses the latest observed closing-day balance in household time and keeps older or missing accounts out of the total", () => {
  const f = fixture([
    { id: "checking", kind: "checking" },
    { id: "savings", kind: "savings" },
    { id: "manual-cash", kind: "cash" },
    { id: "card", kind: "credit" },
    { id: "foreign-checking", kind: "checking", householdId: "other" },
  ]);
  try {
    const closeLateEpoch = at("2026-02-01T04:30:00.000Z"); // Jan 31, 23:30 in Detroit.
    f.stage({
      snapshotId: "older-same-day",
      receivedAt: "2026-02-01T04:40:00.000Z",
      accounts: [
        { id: "provider-checking", balance: "100.00", balanceDate: at("2026-01-31T18:00:00Z") },
      ],
    });
    f.stage({
      snapshotId: "closing-snapshot",
      receivedAt: "2026-02-01T05:00:00.000Z",
      accounts: [
        { id: "provider-checking", balance: "123.45", balanceDate: closeLateEpoch },
        { id: "provider-savings", balance: "9.25", balanceDate: at("2026-01-31T04:30:00.000Z") },
      ],
    });
    f.stage({
      snapshotId: "same-observation-correction",
      receivedAt: "2026-02-01T05:30:00.000Z",
      accounts: [{ id: "provider-checking", balance: "124.50", balanceDate: closeLateEpoch }],
    });
    f.stage({
      snapshotId: "after-close",
      receivedAt: "2026-02-02T05:00:00.000Z",
      accounts: [
        { id: "provider-checking", balance: "999.99", balanceDate: at("2026-02-01T05:00:00.000Z") },
        { id: "provider-savings", balance: "9.25", balanceDate: at("2026-01-31T04:30:00.000Z") },
      ],
    });
    f.map({
      accountId: "checking",
      providerAccountId: "provider-checking",
      sourceSnapshotId: "after-close",
    });
    f.map({
      accountId: "savings",
      providerAccountId: "provider-savings",
      sourceSnapshotId: "after-close",
    });
    f.stage({
      householdId: "other",
      localConnectionId: "other-local",
      snapshotId: "foreign-snapshot",
      receivedAt: "2026-02-02T05:00:00.000Z",
      accounts: [{ id: "foreign-provider", balance: "500.00", balanceDate: closeLateEpoch }],
    });
    f.map({
      householdId: "other",
      localConnectionId: "other-local",
      accountId: "foreign-checking",
      providerAccountId: "foreign-provider",
      sourceSnapshotId: "foreign-snapshot",
    });

    const result = f.read();
    assert.equal(result.closingOn, closeOn);
    assert.deepEqual(
      result.accounts.map(({ accountId, status, amount, observedOn }) => ({
        accountId,
        status,
        amount,
        observedOn,
      })),
      [
        {
          accountId: "checking",
          status: "same-day",
          amount: { currency: "USD", minor: "12450" },
          observedOn: closeOn,
        },
        { accountId: "manual-cash", status: "missing", amount: null, observedOn: null },
        {
          accountId: "savings",
          status: "earlier",
          amount: { currency: "USD", minor: "925" },
          observedOn: "2026-01-30",
        },
      ],
    );
    const checking = result.accounts.find((account) => account.accountId === "checking")!;
    assert.equal(checking.provenance?.snapshotId, "same-observation-correction");
    assert.equal(checking.receivedAt, "2026-02-01T05:30:00.000Z");
    assert.equal(checking.balanceObservedAt, "2026-02-01T04:30:00.000Z");
    assert.equal(result.candidateTotal, null);
    assert.equal(result.candidateTotalStatus, "incomplete");
    assert.equal(
      result.accounts.some((account) => account.accountId === "foreign-checking"),
      false,
    );
  } finally {
    f.close();
  }
});

test("only complete, unambiguous, same-currency same-day evidence produces a candidate total", () => {
  const f = fixture([
    { id: "checking", kind: "checking" },
    { id: "savings", kind: "savings" },
    { id: "cash", kind: "cash" },
  ]);
  try {
    const closing = at("2026-01-31T16:00:00.000Z");
    f.stage({
      snapshotId: "complete",
      receivedAt: "2026-02-01T01:00:00.000Z",
      accounts: [
        { id: "checking-provider", balance: "1.01", balanceDate: closing },
        { id: "savings-provider", balance: "2.02", balanceDate: closing },
        { id: "cash-provider-a", balance: "3.00", balanceDate: closing },
        { id: "cash-provider-b", balance: "4.00", balanceDate: closing },
      ],
    });
    f.map({
      accountId: "checking",
      providerAccountId: "checking-provider",
      sourceSnapshotId: "complete",
    });
    f.map({
      accountId: "savings",
      providerAccountId: "savings-provider",
      sourceSnapshotId: "complete",
    });
    f.map({
      accountId: "cash",
      providerAccountId: "cash-provider-a",
      sourceSnapshotId: "complete",
    });
    f.map({
      accountId: "cash",
      providerAccountId: "cash-provider-b",
      sourceSnapshotId: "complete",
    });

    const result = f.read();
    assert.equal(
      result.accounts.find((account) => account.accountId === "cash")?.status,
      "ambiguous",
    );
    assert.equal(result.candidateTotal, null);
    assert.equal(result.candidateTotalStatus, "incomplete");
  } finally {
    f.close();
  }
});

test("candidate totals use exact minor units and partial snapshots cannot complete them", () => {
  const f = fixture([
    { id: "checking", kind: "checking" },
    { id: "savings", kind: "savings" },
  ]);
  try {
    const closing = at("2026-01-31T16:00:00.000Z");
    f.stage({
      snapshotId: "exact",
      receivedAt: "2026-02-01T01:00:00.000Z",
      accounts: [
        { id: "checking-provider", balance: "1.01", balanceDate: closing },
        { id: "savings-provider", balance: "2.02", balanceDate: closing },
      ],
    });
    f.map({
      accountId: "checking",
      providerAccountId: "checking-provider",
      sourceSnapshotId: "exact",
    });
    f.map({
      accountId: "savings",
      providerAccountId: "savings-provider",
      sourceSnapshotId: "exact",
    });
    const complete = f.read();
    assert.deepEqual(complete.candidateTotal, { currency: "USD", minor: "303" });
    assert.equal(complete.candidateTotalStatus, "available");

    f.stage({
      snapshotId: "partial",
      receivedAt: "2026-02-01T02:00:00.000Z",
      accounts: [{ id: "checking-provider", balance: "1.05", balanceDate: closing }],
      errors: [{ code: "account-error", message: "Synthetic account error", accountId: "other" }],
    });
    const partial = f.read();
    const checking = partial.accounts.find((account) => account.accountId === "checking")!;
    assert.equal(checking.status, "partial");
    assert.ok(checking.reasons.includes("partial-snapshot"));
    assert.equal(checking.amount?.minor, "105");
    assert.equal(partial.candidateTotal, null);
    assert.equal(partial.candidateTotalStatus, "incomplete");
  } finally {
    f.close();
  }
});

test("same-day mixed-currency evidence, including unsupported currency, never produces a total", () => {
  const f = fixture([
    { id: "checking", kind: "checking", currency: "USD" },
    { id: "savings", kind: "savings", currency: "EUR" },
  ]);
  try {
    const closing = at("2026-01-31T16:00:00.000Z");
    f.stage({
      snapshotId: "mixed",
      receivedAt: "2026-02-01T01:00:00.000Z",
      accounts: [
        { id: "checking-provider", balance: "1.00", balanceDate: closing, currency: "USD" },
        { id: "savings-provider", balance: "2.00", balanceDate: closing, currency: "EUR" },
      ],
    });
    f.map({
      accountId: "checking",
      providerAccountId: "checking-provider",
      sourceSnapshotId: "mixed",
      currency: "USD",
    });
    f.map({
      accountId: "savings",
      providerAccountId: "savings-provider",
      sourceSnapshotId: "mixed",
      currency: "EUR",
    });
    const result = f.read();
    assert.equal(
      result.accounts.find((account) => account.accountId === "checking")?.status,
      "same-day",
    );
    assert.equal(
      result.accounts.find((account) => account.accountId === "savings")?.status,
      "invalid",
    );
    assert.ok(
      result.accounts
        .find((account) => account.accountId === "savings")
        ?.reasons.includes("unsupported-currency"),
    );
    assert.equal(result.candidateTotal, null);
    assert.equal(result.candidateTotalStatus, "mixed-currency");
  } finally {
    f.close();
  }
});

test("validates month and timezone and handles small calendar years without Date.UTC rollover", () => {
  const f = fixture([{ id: "checking", kind: "checking" }]);
  try {
    assert.equal(f.read("0099-02").closingOn, "0099-02-28");
    assert.throws(() => f.read("2026-13"), /YYYY-MM/);
    assert.throws(() => f.read("2026-01", "Not/A_Zone"), /timezone/i);
  } finally {
    f.close();
  }
});
