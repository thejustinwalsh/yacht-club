import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidLedgerRequestError,
  parseCreateLedgerAccountInput,
  parseImportLedgerRequestInput,
} from "../src/index.ts";

function importRequest() {
  return {
    householdId: "household-a",
    requestId: "request-2028-03-01",
    transactions: [
      {
        sourceId: "provider:checking:pending-1",
        accountId: "checking-a",
        postedAt: "2028-02-29T23:59:59.123Z",
        amount: { currency: "USD", minor: "-1200" },
        status: "pending",
        classification: "purchase",
      },
      {
        sourceId: "provider:checking:posted-1",
        accountId: "checking-a",
        postedAt: "2028-03-01T08:00:00-05:00",
        amount: { currency: "USD", minor: "-1200" },
        status: "posted",
        classification: "purchase",
        supersedesSourceId: "provider:checking:pending-1",
      },
      {
        sourceId: "provider:checking:refund-1",
        accountId: "checking-a",
        postedAt: "2028-03-02T08:00:00-05:00",
        amount: { currency: "USD", minor: "250" },
        status: "posted",
        classification: "refund",
      },
    ],
    pairs: [],
  };
}

test("strict ledger import parser returns typed exact-money source records", () => {
  const request = importRequest();
  request.transactions[0]!.sourceId = "provider/checking?transaction=pending-1";
  request.transactions[1]!.supersedesSourceId = "provider/checking?transaction=pending-1";
  const parsed = parseImportLedgerRequestInput(request);
  assert.deepEqual(parsed, request);
  assert.equal(
    parsed.transactions[1]?.supersedesSourceId,
    "provider/checking?transaction=pending-1",
  );
});

test("ledger import rejects extra authority fields, malformed values, and oversized collections", () => {
  const cases: readonly [string, (value: Record<string, unknown>) => void][] = [
    [
      "top-level actor injection",
      (value) => {
        value.actor = { role: "owner" };
      },
    ],
    [
      "nested role injection",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.role = "owner";
      },
    ],
    [
      "provider secret injection",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.accessToken = "secret";
      },
    ],
    [
      "unknown classification",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.classification = "bonus";
      },
    ],
    [
      "unknown posting status",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.status = "settled";
      },
    ],
    [
      "noncanonical money",
      (value) => {
        (
          (value.transactions as Record<string, unknown>[])[0]!.amount as Record<string, unknown>
        ).minor = "12.00";
      },
    ],
    [
      "lowercase currency",
      (value) => {
        (
          (value.transactions as Record<string, unknown>[])[0]!.amount as Record<string, unknown>
        ).currency = "usd";
      },
    ],
    [
      "timezone-free timestamp",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.postedAt = "2028-02-29T23:59:59";
      },
    ],
    [
      "invalid calendar timestamp",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.postedAt = "2027-02-29T23:59:59Z";
      },
    ],
    [
      "blank stable request id",
      (value) => {
        value.requestId = "";
      },
    ],
    [
      "undefined optional source",
      (value) => {
        (value.transactions as Record<string, unknown>[])[0]!.supersedesSourceId = undefined;
      },
    ],
    [
      "too many transactions",
      (value) => {
        value.transactions = Array.from({ length: 1001 }, () =>
          structuredClone((value.transactions as unknown[])[0]),
        );
      },
    ],
    [
      "too many pairs",
      (value) => {
        value.pairs = Array.from({ length: 501 }, (_, index) => ({
          id: `pair-${index}`,
          kind: "transfer",
          debitSourceId: "a",
          creditSourceId: "b",
        }));
      },
    ],
  ];
  for (const [name, mutate] of cases) {
    const candidate = structuredClone(importRequest()) as Record<string, unknown>;
    mutate(candidate);
    assert.throws(() => parseImportLedgerRequestInput(candidate), InvalidLedgerRequestError, name);
  }
});

test("account creation accepts only supported local account kinds and no provider secrets", () => {
  const valid = {
    householdId: "household-a",
    requestId: "request-account-1",
    name: "Daily cash",
    kind: "checking",
    currency: "USD",
  };
  assert.deepEqual(parseCreateLedgerAccountInput(valid), valid);

  for (const candidate of [
    { ...valid, kind: "depository" },
    { ...valid, providerToken: "secret" },
    { ...valid, actor: { role: "owner" } },
    { ...valid, name: " ".repeat(257) },
    { ...valid, currency: "EUR1" },
  ]) {
    assert.throws(() => parseCreateLedgerAccountInput(candidate), InvalidLedgerRequestError);
  }
});
