import assert from "node:assert/strict";
import test from "node:test";
import {
  mergePreparedBudgetImport,
  parsePreparedBudgetImport,
  parsePreparedBudgetImportDraft,
  PreparedBudgetImportConflictError,
} from "../src/household-draft-preparation.ts";

const rule = (overrides: Record<string, unknown> = {}) => ({
  id: "extra-principal",
  label: "Extra principal",
  target: { kind: "mortgage-principal", id: "mortgage-main" },
  funding: "available-cash",
  amount: { kind: "fixed", amount: { currency: "USD", minor: "25000" } },
  schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
  startsOn: "2026-10-01",
  endsOn: null,
  sourceKey: "source-principal",
  ...overrides,
});
const prepared = (allocations: unknown[] = [rule()]) => ({
  version: 1,
  strategyDraft: {
    currency: "USD",
    allocations,
    categories: [{ id: "groceries", label: "Groceries" }],
  },
  budgetCandidates: [],
});

test("parses mapped rows only after strict policy validation and removes only validated source keys", () => {
  const parsed = parsePreparedBudgetImport(prepared());
  assert.equal(parsed.currency, "USD");
  assert.equal(parsed.allocations.length, 1);
  assert.equal("sourceKey" in parsed.allocations[0]!, false);
  assert.deepEqual(parsed.categories, [{ id: "groceries", label: "Groceries" }]);
  assert.throws(() => parsePreparedBudgetImport(prepared([rule({ surprise: true })])));
  assert.throws(() => parsePreparedBudgetImport(prepared([rule({ sourceKey: "bad key" })])));
});

test("normalized prepared budget review DTOs reject malformed rows atomically", () => {
  const normalized = parsePreparedBudgetImport(prepared());
  assert.deepEqual(parsePreparedBudgetImportDraft(normalized), normalized);
  assert.throws(() => parsePreparedBudgetImportDraft({ ...normalized, unexpected: true }));
  assert.throws(() =>
    parsePreparedBudgetImportDraft({
      ...normalized,
      allocations: [{ ...normalized.allocations[0], sourceKey: "must-not-be-persisted" }],
    }),
  );
  assert.throws(() =>
    parsePreparedBudgetImportDraft({
      ...normalized,
      allocations: [
        {
          ...normalized.allocations[0],
          amount: { kind: "fixed", amount: { currency: "CAD", minor: "10" } },
        },
      ],
    }),
  );
});

test("rejects overlapping mapped targets with incompatible schedules atomically", () => {
  const other = rule({
    id: "extra-principal-2",
    sourceKey: "other",
    schedule: { kind: "weekly", anchorOn: "2026-10-01" },
  });
  assert.throws(() => parsePreparedBudgetImport(prepared([rule(), other])));
});

test("merges mapped rows without replacing saved rows and rejects currency, ID, and target conflicts", () => {
  const imported = parsePreparedBudgetImport(prepared());
  const existingRule = {
    ...imported.allocations[0]!,
    id: "saved-reserve",
    target: { kind: "reserve" as const, id: "emergency" },
    label: "Emergency reserve",
  };
  const merged = mergePreparedBudgetImport(
    { currency: "USD", allocations: [existingRule], categories: [] },
    imported,
  );
  assert.deepEqual(merged.allocations, [existingRule, imported.allocations[0]]);
  assert.deepEqual(merged.categories, [{ id: "groceries", label: "Groceries" }]);
  assert.throws(
    () => mergePreparedBudgetImport({ currency: "CAD", allocations: [], categories: [] }, imported),
    PreparedBudgetImportConflictError,
  );
  assert.throws(
    () =>
      mergePreparedBudgetImport(
        {
          currency: "USD",
          allocations: [{ ...existingRule, id: imported.allocations[0]!.id }],
          categories: [],
        },
        imported,
      ),
    PreparedBudgetImportConflictError,
  );
  assert.throws(
    () =>
      mergePreparedBudgetImport(
        {
          currency: "USD",
          allocations: [{ ...existingRule, target: imported.allocations[0]!.target }],
          categories: [],
        },
        imported,
      ),
    PreparedBudgetImportConflictError,
  );
});

test("keeps candidates when no strategy was fully mapped", () => {
  const result = parsePreparedBudgetImport({
    version: 1,
    strategyDraft: null,
    budgetCandidates: [],
  });
  assert.equal(result.currency, null);
  assert.deepEqual(result.allocations, []);
});
