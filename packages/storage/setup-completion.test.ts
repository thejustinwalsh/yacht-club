import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  openStorage,
  SetupCompletionIncompleteError,
  SetupDraftRevisionConflictError,
} from "./index.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });

const completeDraft = (): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2028-02-28"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([
    {
      id: "income",
      label: "Paycheck",
      schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "5000" }) },
    },
  ]),
  obligations: known([]),
  emptyObligationsAcknowledged: true,
});

test("legacy unsupported zones stay readable without weakening snapshot arithmetic or new completion", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-legacy-zone-"));
  const path = join(directory, "ledger.sqlite");
  let storage = openStorage({ path });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      ...owner,
      role: "owner",
      actor: owner,
    });
    const saved = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: completeDraft(),
      actor: owner,
    });
    const completed = storage.completeSetup({
      householdId: "household-a",
      expectedRevision: saved.revision,
      actor: owner,
    });
    const legacyDraft = {
      ...completed.sourceDraft,
      householdTimeZone: known("Unsupported/Legacy"),
    };
    const snapshot = { sourceDraft: legacyDraft, payPeriodPreview: completed.payPeriodPreview };
    storage.close();
    const database = new DatabaseSync(path);
    try {
      database
        .prepare("UPDATE household_plan_snapshots SET snapshot_json = ? WHERE household_id = ?")
        .run(JSON.stringify(snapshot), "household-a");
    } finally {
      database.close();
    }
    storage = openStorage({ path });
    const restored = storage.getHouseholdPlan("household-a");
    assert.deepEqual(restored?.sourceDraft, legacyDraft);
    assert.deepEqual(restored?.payPeriodPreview, completed.payPeriodPreview);
    const invalid = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: saved.revision,
      draft: legacyDraft,
      actor: owner,
    });
    assert.throws(
      () =>
        storage.completeSetup({
          householdId: "household-a",
          expectedRevision: invalid.revision,
          actor: owner,
        }),
      SetupCompletionIncompleteError,
    );
    storage.close();
    const tamper = new DatabaseSync(path);
    try {
      const original = tamper
        .prepare("SELECT snapshot_json FROM household_plan_snapshots WHERE household_id = ?")
        .get("household-a");
      assert.equal(original?.snapshot_json, JSON.stringify(snapshot));
      tamper
        .prepare("UPDATE household_plan_snapshots SET snapshot_json = ? WHERE household_id = ?")
        .run(
          JSON.stringify({
            ...snapshot,
            payPeriodPreview: {
              ...snapshot.payPeriodPreview,
              safeToSpend: { currency: "USD", minor: "99999" },
            },
          }),
          "household-a",
        );
    } finally {
      tamper.close();
    }
    storage = openStorage({ path });
    assert.throws(() => storage.getHouseholdPlan("household-a"), /preview is invalid/);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("completion persists an immutable as-of plan, is idempotent, and never follows later drafts", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-completion-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      ...owner,
      role: "owner",
      actor: owner,
    });
    const first = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: completeDraft(),
      actor: owner,
    });
    const completed = storage.completeSetup({
      householdId: "household-a",
      expectedRevision: first.revision,
      actor: owner,
    });
    assert.equal(completed.replayed, false);
    assert.equal(completed.payPeriodPreview.status, "ready");
    const replay = storage.completeSetup({
      householdId: "household-a",
      expectedRevision: first.revision,
      actor: owner,
    });
    assert.equal(replay.replayed, true);
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "setup.completed").length,
      1,
    );

    const changed = { ...completeDraft(), availableFunds: known({ currency: "USD", minor: "1" }) };
    storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: first.revision,
      draft: changed,
      actor: owner,
    });
    const active = storage.getHouseholdPlan("household-a");
    assert.equal(active?.setupRevision, first.revision);
    assert.equal(
      active?.sourceDraft.availableFunds.status === "not-entered"
        ? null
        : active?.sourceDraft.availableFunds.value.minor,
      "10000",
    );
    assert.throws(
      () =>
        storage.completeSetup({
          householdId: "household-a",
          expectedRevision: first.revision,
          actor: owner,
        }),
      SetupDraftRevisionConflictError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("completion rejects an incomplete draft without creating a plan", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-completion-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      ...owner,
      role: "owner",
      actor: owner,
    });
    const incomplete: SetupDraftDto = {
      ...completeDraft(),
      availableFunds: { status: "not-entered" },
    };
    const saved = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft: incomplete,
      actor: owner,
    });
    assert.throws(
      () =>
        storage.completeSetup({
          householdId: "household-a",
          expectedRevision: saved.revision,
          actor: owner,
        }),
      SetupCompletionIncompleteError,
    );
    assert.equal(storage.getHouseholdPlan("household-a"), null);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
