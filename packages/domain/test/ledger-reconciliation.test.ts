import assert from "node:assert/strict";
import test from "node:test";

import {
  CurrencyMismatchError,
  DuplicateLedgerPairConflictError,
  DuplicateLedgerSourceConflictError,
  InvalidLedgerReconciliationInputError,
  reconcileLedgerImport,
  type LedgerSourceTransactionDto,
} from "../src/index.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function transaction(
  sourceId: string,
  classification: LedgerSourceTransactionDto["classification"],
  amount: string,
  overrides: Partial<LedgerSourceTransactionDto> = {},
): LedgerSourceTransactionDto {
  return {
    sourceId,
    accountId: "account-cash",
    postedAt: "2028-03-01T12:00:00.000Z",
    amount: usd(amount),
    status: "posted",
    classification,
    ...overrides,
  };
}

test("canonical posted totals exclude opening balances, pending facts, transfers, and card repayments", () => {
  const result = reconcileLedgerImport({
    transactions: [
      transaction("purchase-posted", "purchase", "-1250"),
      transaction("income-posted", "income", "7000"),
      transaction("paycheck-posted", "paycheck", "5000"),
      transaction("opening-balance", "opening-balance", "20000"),
      transaction("purchase-pending", "purchase", "-999", { status: "pending" }),
      transaction("transfer-debit", "transfer", "-1000", { accountId: "account-cash" }),
      transaction("transfer-credit", "transfer", "1000", { accountId: "account-savings" }),
      transaction("repayment-debit", "card-repayment", "-400", { accountId: "account-cash" }),
      transaction("repayment-credit", "card-repayment", "400", { accountId: "account-card" }),
    ],
    pairs: [
      {
        id: "transfer-1",
        kind: "transfer",
        debitSourceId: "transfer-debit",
        creditSourceId: "transfer-credit",
      },
      {
        id: "repayment-1",
        kind: "card-repayment",
        debitSourceId: "repayment-debit",
        creditSourceId: "repayment-credit",
      },
    ],
  });

  assert.equal(result.created.length, 9);
  assert.deepEqual(result.unresolvedMovements, []);
  assert.deepEqual(result.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("12000"),
      paychecks: usd("5000"),
      spending: usd("1250"),
      netActivity: usd("10750"),
    },
  ]);
});

test("posted refunds reduce spending without becoming income or paycheck activity", () => {
  const result = reconcileLedgerImport({
    transactions: [
      transaction("purchase", "purchase", "-1000"),
      transaction("refund", "refund", "250"),
      transaction("paycheck", "paycheck", "5000"),
      transaction("pending-refund", "refund", "125", { status: "pending" }),
    ],
    pairs: [],
  });

  assert.deepEqual(result.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("5000"),
      paychecks: usd("5000"),
      spending: usd("750"),
      netActivity: usd("4250"),
    },
  ]);
});

test("a refund-only posted period can have negative net spending", () => {
  const result = reconcileLedgerImport({
    transactions: [transaction("refund-only", "refund", "250")],
    pairs: [],
  });

  assert.deepEqual(result.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("0"),
      paychecks: usd("0"),
      spending: usd("-250"),
      netActivity: usd("250"),
    },
  ]);
});

test("default import deltas retain zero-net currency groups", () => {
  const result = reconcileLedgerImport({
    transactions: [
      transaction("balanced-purchase", "purchase", "-100"),
      transaction("balanced-income", "income", "100"),
    ],
    pairs: [],
  });
  assert.deepEqual(result.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("100"),
      paychecks: usd("0"),
      spending: usd("100"),
      netActivity: usd("0"),
    },
  ]);
});

test("exact source replays are idempotent, while an immutable source conflict rejects the batch", () => {
  const existing = reconcileLedgerImport({
    transactions: [transaction("provider:cash:1", "purchase", "-100")],
    pairs: [],
  }).created;
  const replay = reconcileLedgerImport(
    {
      transactions: [transaction("provider:cash:1", "purchase", "-100")],
      pairs: [],
    },
    existing,
  );
  assert.deepEqual(replay.created, []);
  assert.deepEqual(replay.duplicateSourceIds, ["provider:cash:1"]);
  assert.deepEqual(replay.createdPostedTotals, []);

  assert.throws(
    () =>
      reconcileLedgerImport(
        { transactions: [transaction("provider:cash:1", "purchase", "-101")], pairs: [] },
        existing,
      ),
    DuplicateLedgerSourceConflictError,
  );
});

test("a posted observation can explicitly supersede a pending observation with a distinct source id", () => {
  const pending = reconcileLedgerImport({
    transactions: [
      transaction("provider:cash:pending-1", "purchase", "-100", { status: "pending" }),
    ],
    pairs: [],
  }).created;
  const posted = reconcileLedgerImport(
    {
      transactions: [
        transaction("provider:cash:posted-1", "purchase", "-103", {
          supersedesSourceId: "provider:cash:pending-1",
        }),
      ],
      pairs: [],
    },
    pending,
  );
  assert.equal(posted.created.length, 1);
  assert.deepEqual(posted.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("0"),
      paychecks: usd("0"),
      spending: usd("103"),
      netActivity: usd("-103"),
    },
  ]);

  assert.throws(
    () =>
      reconcileLedgerImport(
        {
          transactions: [
            transaction("provider:cash:posted-2", "purchase", "-103", {
              supersedesSourceId: "provider:cash:posted-1",
            }),
          ],
          pairs: [],
        },
        [...pending, ...posted.created],
      ),
    InvalidLedgerReconciliationInputError,
  );
});

test("separately imported transfer legs reconcile later, and pair replays remain idempotent", () => {
  const first = reconcileLedgerImport({
    transactions: [transaction("transfer-debit", "transfer", "-700")],
    pairs: [],
  });
  assert.deepEqual(first.unresolvedMovements, [
    { sourceId: "transfer-debit", classification: "transfer" },
  ]);
  assert.deepEqual(first.createdPostedTotals, []);
  const unchanged = reconcileLedgerImport({ transactions: [], pairs: [] }, first.created);
  assert.deepEqual(unchanged.unresolvedMovements, [
    { sourceId: "transfer-debit", classification: "transfer" },
  ]);

  const pair = {
    id: "transfer-later",
    kind: "transfer" as const,
    debitSourceId: "transfer-debit",
    creditSourceId: "transfer-credit",
  };
  const second = reconcileLedgerImport(
    {
      transactions: [
        transaction("transfer-credit", "transfer", "700", { accountId: "account-savings" }),
      ],
      pairs: [pair],
    },
    first.created,
  );
  assert.deepEqual(second.createdPairs, [pair]);
  assert.deepEqual(second.unresolvedMovements, []);

  const replay = reconcileLedgerImport(
    { transactions: [], pairs: [pair] },
    [...first.created, ...second.created],
    second.createdPairs,
  );
  assert.deepEqual(replay.createdPairs, []);
  assert.deepEqual(replay.duplicatePairIds, ["transfer-later"]);
  assert.throws(
    () =>
      reconcileLedgerImport(
        {
          transactions: [],
          pairs: [{ ...pair, debitSourceId: "transfer-credit", creditSourceId: "transfer-debit" }],
        },
        [...first.created, ...second.created],
        second.createdPairs,
      ),
    DuplicateLedgerPairConflictError,
  );
});

test("paired transfer and card repayment legs must preserve exact currency, signs, and posting state", () => {
  const transferDebit = transaction("transfer-debit", "transfer", "-100");
  const transferCredit = transaction("transfer-credit", "transfer", "100", {
    accountId: "account-savings",
    amount: { currency: "EUR", minor: "100" },
  });
  assert.throws(
    () =>
      reconcileLedgerImport({
        transactions: [transferDebit, transferCredit],
        pairs: [
          {
            id: "bad-currency",
            kind: "transfer",
            debitSourceId: "transfer-debit",
            creditSourceId: "transfer-credit",
          },
        ],
      }),
    CurrencyMismatchError,
  );
  assert.throws(
    () =>
      reconcileLedgerImport({
        transactions: [
          transaction("card-debit", "card-repayment", "-100"),
          transaction("card-credit", "card-repayment", "100", {
            accountId: "account-card",
            status: "pending",
          }),
        ],
        pairs: [
          {
            id: "mixed-state",
            kind: "card-repayment",
            debitSourceId: "card-debit",
            creditSourceId: "card-credit",
          },
        ],
      }),
    InvalidLedgerReconciliationInputError,
  );
  assert.throws(
    () =>
      reconcileLedgerImport({
        transactions: [
          transaction("same-account-debit", "transfer", "-100"),
          transaction("same-account-credit", "transfer", "100"),
        ],
        pairs: [
          {
            id: "same-account",
            kind: "transfer",
            debitSourceId: "same-account-debit",
            creditSourceId: "same-account-credit",
          },
        ],
      }),
    InvalidLedgerReconciliationInputError,
  );
});

test("runtime classification and amount signs fail before a misleading total is produced", () => {
  const unknown = transaction("unknown-kind", "purchase", "-1", {
    classification: "bonus" as never,
  });
  assert.throws(
    () => reconcileLedgerImport({ transactions: [unknown], pairs: [] }),
    InvalidLedgerReconciliationInputError,
  );
  assert.throws(
    () =>
      reconcileLedgerImport({
        transactions: [transaction("positive-purchase", "purchase", "1")],
        pairs: [],
      }),
    InvalidLedgerReconciliationInputError,
  );
  assert.throws(
    () =>
      reconcileLedgerImport({
        transactions: [transaction("negative-refund", "refund", "-1")],
        pairs: [],
      }),
    InvalidLedgerReconciliationInputError,
  );
});

test("a pending observation cannot be counted through two posted replacements", () => {
  const pending = transaction("pending-one", "purchase", "-100", { status: "pending" });
  const posted = transaction("posted-one", "purchase", "-125", {
    supersedesSourceId: pending.sourceId,
  });
  const duplicate = transaction("posted-two", "purchase", "-125", {
    supersedesSourceId: pending.sourceId,
  });
  assert.throws(
    () => reconcileLedgerImport({ transactions: [duplicate], pairs: [] }, [pending, posted]),
    InvalidLedgerReconciliationInputError,
  );
  assert.throws(
    () => reconcileLedgerImport({ transactions: [posted, duplicate], pairs: [] }, [pending]),
    InvalidLedgerReconciliationInputError,
  );
  const replay = reconcileLedgerImport({ transactions: [posted], pairs: [] }, [pending, posted]);
  assert.deepEqual(replay.duplicateSourceIds, [posted.sourceId]);
});

test("a posted replacement preserves signed direction and validates in either batch order", () => {
  const pending = transaction("pending-transfer", "transfer", "-100", { status: "pending" });
  const reversed = transaction("posted-transfer-reversed", "transfer", "100", {
    supersedesSourceId: pending.sourceId,
  });
  assert.throws(
    () => reconcileLedgerImport({ transactions: [pending, reversed], pairs: [] }),
    InvalidLedgerReconciliationInputError,
  );

  const posted = transaction("posted-purchase", "purchase", "-103", {
    supersedesSourceId: "pending-purchase",
  });
  const purchasePending = transaction("pending-purchase", "purchase", "-100", {
    status: "pending",
  });
  const forward = reconcileLedgerImport({ transactions: [purchasePending, posted], pairs: [] });
  const reverse = reconcileLedgerImport({ transactions: [posted, purchasePending], pairs: [] });
  assert.deepEqual(forward.createdPostedTotals, reverse.createdPostedTotals);
  assert.deepEqual(
    [...forward.created].map((entry) => entry.sourceId).sort(),
    [...reverse.created].map((entry) => entry.sourceId).sort(),
  );
});

test("opt-in posted correction chains preserve provenance and count only effective posted versions", () => {
  const original = transaction("purchase-v1", "purchase", "-100");
  const firstCorrection = transaction("purchase-v2", "purchase", "-125", {
    supersedesSourceId: original.sourceId,
  });
  const finalCorrection = transaction("purchase-v3", "purchase", "-150", {
    supersedesSourceId: firstCorrection.sourceId,
  });
  const batch = [original, firstCorrection, finalCorrection];
  assert.throws(
    () => reconcileLedgerImport({ transactions: batch, pairs: [] }),
    InvalidLedgerReconciliationInputError,
  );

  const result = reconcileLedgerImport(
    { transactions: batch, pairs: [] },
    [],
    [],
    { allowPostedCorrections: true },
  );
  assert.deepEqual(
    result.created.map((entry) => [entry.sourceId, entry.supersedesSourceId ?? null]),
    [
      ["purchase-v1", null],
      ["purchase-v2", "purchase-v1"],
      ["purchase-v3", "purchase-v2"],
    ],
  );
  assert.deepEqual(result.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("0"),
      paychecks: usd("0"),
      spending: usd("150"),
      netActivity: usd("-150"),
    },
  ]);

  const replay = reconcileLedgerImport(
    { transactions: [finalCorrection], pairs: [] },
    result.created,
    [],
    { allowPostedCorrections: true },
  );
  assert.deepEqual(replay.created, []);
  assert.deepEqual(replay.duplicateSourceIds, ["purchase-v3"]);
  assert.deepEqual(replay.createdPostedTotals, []);

  const appendCorrection = reconcileLedgerImport(
    {
      transactions: [
        transaction("purchase-v2", "purchase", "-125", {
          supersedesSourceId: original.sourceId,
        }),
      ],
      pairs: [],
    },
    [original],
    [],
    { allowPostedCorrections: true },
  );
  assert.deepEqual(appendCorrection.createdPostedTotals, [
    {
      currency: "USD",
      income: usd("0"),
      paychecks: usd("0"),
      spending: usd("25"),
      netActivity: usd("-25"),
    },
  ]);
});

test("opt-in correction rejects forks, cycles, account/classification/currency changes, and reversed direction", () => {
  const options = { allowPostedCorrections: true } as const;
  const first = transaction("posted-v1", "purchase", "-100");
  const correction = transaction("posted-v2", "purchase", "-125", {
    supersedesSourceId: first.sourceId,
  });
  const fork = transaction("posted-v3", "purchase", "-130", {
    supersedesSourceId: first.sourceId,
  });
  assert.throws(
    () =>
      reconcileLedgerImport(
        { transactions: [first, correction, fork], pairs: [] },
        [],
        [],
        options,
      ),
    InvalidLedgerReconciliationInputError,
  );

  const cycleA = transaction("cycle-a", "purchase", "-100", {
    supersedesSourceId: "cycle-b",
  });
  const cycleB = transaction("cycle-b", "purchase", "-100", {
    supersedesSourceId: "cycle-a",
  });
  assert.throws(
    () =>
      reconcileLedgerImport({ transactions: [cycleA, cycleB], pairs: [] }, [], [], options),
    /cannot contain cycles/,
  );

  for (const invalid of [
    transaction("other-account", "purchase", "-125", {
      accountId: "account-card",
      supersedesSourceId: first.sourceId,
    }),
    transaction("other-classification", "refund", "125", {
      supersedesSourceId: first.sourceId,
    }),
    {
      ...transaction("other-currency", "purchase", "-125", {
        supersedesSourceId: first.sourceId,
      }),
      amount: { currency: "EUR", minor: "-125" },
    },
    transaction("reversed", "purchase", "125", {
      supersedesSourceId: first.sourceId,
    }),
  ]) {
    assert.throws(() =>
      reconcileLedgerImport({ transactions: [first, invalid], pairs: [] }, [], [], options),
    );
  }
});

test("effective unresolved movements exclude superseded posted chain entries", () => {
  const original = transaction("transfer-v1", "transfer", "-100");
  const corrected = transaction("transfer-v2", "transfer", "-125", {
    supersedesSourceId: original.sourceId,
  });
  const result = reconcileLedgerImport(
    { transactions: [original, corrected], pairs: [] },
    [],
    [],
    { allowPostedCorrections: true },
  );
  assert.deepEqual(result.unresolvedMovements, [
    { sourceId: "transfer-v2", classification: "transfer" },
  ]);
});

test("opt-in posted corrections cannot replace a source already assigned to a pair", () => {
  const originalDebit = transaction("transfer-v1", "transfer", "-100");
  const otherLeg = transaction("transfer-credit", "transfer", "100", {
    accountId: "account-savings",
  });
  const pair = {
    id: "transfer-pair",
    kind: "transfer" as const,
    debitSourceId: originalDebit.sourceId,
    creditSourceId: otherLeg.sourceId,
  };
  const corrected = transaction("transfer-v2", "transfer", "-125", {
    supersedesSourceId: originalDebit.sourceId,
  });
  assert.throws(
    () =>
      reconcileLedgerImport(
        { transactions: [corrected], pairs: [] },
        [originalDebit, otherLeg],
        [pair],
        { allowPostedCorrections: true },
      ),
    /cannot replace a source already assigned/,
  );
});
