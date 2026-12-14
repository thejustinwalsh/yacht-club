import assert from "node:assert/strict";
import test from "node:test";

import {
  completePaycheckReview,
  createPaycheckReview,
  rebasePaycheckReviewStrategy,
  CurrencyMismatchError,
  InvalidPaycheckReviewInputError,
  PaycheckReviewBlockedError,
  PaycheckReviewRevisionConflictError,
  PaycheckReviewShortfallError,
  PaycheckSavingsTreatmentRequiredError,
  type PaycheckReviewInput,
  type SetupDraftDto,
} from "../src/index.ts";
import { paycheckProposalBaseline } from "../src/paycheck-proposal-baseline.ts";

const known = <T>(value: T) => ({ status: "known" as const, value });
const estimated = <T>(value: T) => ({ status: "estimated" as const, value });
const unknown = { status: "not-entered" as const };
const usd = (minor: string) => ({ currency: "USD", minor });

function setup(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("Etc/UTC"),
    asOfOn: known("2028-03-01"),
    availableFunds: known(usd("0")),
    incomeSources: known([
      {
        id: "income-primary",
        label: "Primary income",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-14" },
        pay: { mode: "net", takeHome: known(usd("9000")) },
      },
    ]),
    obligations: known([
      {
        id: "housing",
        label: "Housing commitment",
        amount: known(usd("2000")),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 5 } },
        nextDueOn: "2028-03-05",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

function input(overrides: Partial<PaycheckReviewInput> = {}): PaycheckReviewInput {
  return {
    reviewId: "review-paycheck-1",
    setup: setup(),
    deposit: {
      eventId: "event-paycheck-1",
      kind: "paycheck",
      confirmedOn: "2028-03-01",
      sourceIncomeId: "income-primary",
      amount: usd("10000"),
    },
    savingsAllocation: known(usd("1500")),
    ...overrides,
  };
}

test("a confirmed paycheck produces a conserved proposal review without moving money", () => {
  const result = createPaycheckReview(input());
  assert.equal(result.kind, "created");
  if (result.kind !== "created") throw new Error("Expected a new review.");

  const review = result.review;
  assert.equal(review.status, "ready");
  assert.deepEqual(review.period, { startsOn: "2028-03-01", endsOn: "2028-03-13" });
  assert.deepEqual(review.expectedIncome, usd("9000"));
  assert.deepEqual(review.actualIncome, usd("10000"));
  assert.deepEqual(review.incomeVariance, usd("1000"));
  assert.deepEqual(review.reservations, [
    { obligationId: "housing", dueOn: "2028-03-05", amount: usd("2000"), essential: true },
  ]);
  assert.deepEqual(review.allocation, {
    reserved: usd("2000"),
    savings: usd("1500"),
    flexibleRemainder: usd("6500"),
  });
  assert.equal(
    BigInt(review.allocation.reserved!.minor) +
      BigInt(review.allocation.savings!.minor) +
      BigInt(review.allocation.flexibleRemainder!.minor),
    BigInt(review.actualIncome.minor),
  );

  const completed = completePaycheckReview({
    review,
    expectedRevision: 0,
    proposalId: "proposal-paycheck-1",
    proposalVersion: 4,
  });
  assert.equal(completed.review.status, "completed");
  assert.equal(completed.review.revision, 1);
  assert.deepEqual(completed.proposal, {
    id: "proposal-paycheck-1",
    version: 4,
    status: "proposed",
    sourceReviewId: "review-paycheck-1",
    sourceDepositEventId: "event-paycheck-1",
    period: { startsOn: "2028-03-01", endsOn: "2028-03-13" },
    allocations: [
      { id: "obligations", kind: "reserved", amount: usd("2000") },
      { id: "savings", kind: "savings", amount: usd("1500") },
      { id: "flexible-remainder", kind: "spendable", amount: usd("6500") },
    ],
  });
  assert.equal("transfer" in completed.proposal, false);
});

test("confirmed gross pay is preserved through completion and must be nonnegative in deposit currency", () => {
  const result = createPaycheckReview({
    ...input(),
    confirmedGrossPay: usd("12000"),
  });
  assert.equal(result.kind, "created");
  if (result.kind !== "created") throw new Error("Expected a new review.");
  assert.deepEqual(result.review.confirmedGrossPay, usd("12000"));
  const completed = completePaycheckReview({
    review: result.review,
    expectedRevision: 0,
    proposalId: "proposal-gross-pay",
    proposalVersion: 1,
  });
  assert.deepEqual(completed.review.confirmedGrossPay, usd("12000"));

  assert.throws(
    () => createPaycheckReview({ ...input(), confirmedGrossPay: usd("-1") }),
    /gross pay cannot be negative/i,
  );
  assert.throws(
    () =>
      createPaycheckReview({
        ...input(),
        confirmedGrossPay: { currency: "EUR", minor: "12000" },
      }),
    CurrencyMismatchError,
  );
});

test("event identity retries return the persisted review, while conflicting payloads fail", () => {
  const first = createPaycheckReview(input());
  if (first.kind !== "created") throw new Error("Expected a new review.");
  const duplicate = createPaycheckReview({ ...input(), reviewId: "retry-review" }, [first.review]);
  assert.deepEqual(duplicate, { kind: "duplicate", review: first.review });

  assert.throws(
    () =>
      createPaycheckReview({ ...input(), deposit: { ...input().deposit, amount: usd("10001") } }, [
        first.review,
      ]),
    InvalidPaycheckReviewInputError,
  );
});

test("only an explicit paycheck classification opens a review; no transfer or bonus is inferred", () => {
  const nonPaycheck = {
    ...input(),
    deposit: { ...input().deposit, kind: "transfer" },
  } as unknown as PaycheckReviewInput;
  assert.throws(() => createPaycheckReview(nonPaycheck), InvalidPaycheckReviewInputError);

  const unknownSource = createPaycheckReview({
    ...input(),
    deposit: { ...input().deposit, sourceIncomeId: "unmatched" },
  });
  assert.equal(unknownSource.kind, "created");
  if (unknownSource.kind === "created") {
    assert.equal(unknownSource.review.status, "blocked");
    assert.deepEqual(unknownSource.review.missing, ["income-source:unmatched"]);
  }
});

test("missing obligations, expected income, or savings block completion rather than becoming zero", () => {
  const blocked = createPaycheckReview({
    ...input(),
    setup: {
      ...setup(),
      incomeSources: known([{ ...setupIncome(), pay: { mode: "net", takeHome: unknown } }]),
      obligations: unknown,
    },
    savingsAllocation: unknown,
  });
  assert.equal(blocked.kind, "created");
  if (blocked.kind !== "created") throw new Error("Expected a new blocked review.");
  assert.equal(blocked.review.status, "blocked");
  assert.deepEqual(blocked.review.missing, [
    "income-pay:income-primary",
    "obligations",
    "savings-allocation",
  ]);
  assert.throws(
    () =>
      completePaycheckReview({
        review: blocked.review,
        expectedRevision: 0,
        proposalId: "proposal-blocked",
        proposalVersion: 1,
      }),
    PaycheckReviewBlockedError,
  );
});

test("a known unpaid due date is reserved even when an irregular recurrence is empty", () => {
  const irregularOnly: SetupDraftDto = {
    ...setup(),
    obligations: known([
      {
        id: "manual-bill",
        label: "Manually confirmed bill",
        amount: known(usd("2300")),
        schedule: { kind: "irregular", expectedOn: [] },
        nextDueOn: "2028-03-09",
        essential: true,
      },
    ]),
  };
  const result = createPaycheckReview({ ...input(), setup: irregularOnly });
  assert.equal(result.kind, "created");
  if (result.kind !== "created") throw new Error("Expected a new review.");
  assert.deepEqual(result.review.reservations, [
    { obligationId: "manual-bill", dueOn: "2028-03-09", amount: usd("2300"), essential: true },
  ]);
  assert.deepEqual(result.review.allocation.reserved, usd("2300"));
});

test("estimated inputs remain visible and a negative remainder blocks an unfunded proposal", () => {
  const estimatedResult = createPaycheckReview({
    ...input(),
    savingsAllocation: estimated(usd("1500")),
  });
  assert.equal(estimatedResult.kind, "created");
  if (estimatedResult.kind === "created") assert.equal(estimatedResult.review.status, "estimated");

  const shortfall = createPaycheckReview({ ...input(), savingsAllocation: known(usd("9000")) });
  assert.equal(shortfall.kind, "created");
  if (shortfall.kind !== "created") throw new Error("Expected a new review.");
  assert.equal(shortfall.review.status, "shortfall");
  assert.deepEqual(shortfall.review.allocation.flexibleRemainder, usd("-1000"));
  assert.throws(
    () =>
      completePaycheckReview({
        review: shortfall.review,
        expectedRevision: 0,
        proposalId: "proposal-shortfall",
        proposalVersion: 1,
      }),
    PaycheckReviewShortfallError,
  );
});

test("currency and revision boundaries are exact", () => {
  assert.throws(
    () =>
      createPaycheckReview({
        ...input(),
        savingsAllocation: known({ currency: "EUR", minor: "1500" }),
      }),
    CurrencyMismatchError,
  );
  const result = createPaycheckReview(input());
  if (result.kind !== "created") throw new Error("Expected a new review.");
  assert.throws(
    () =>
      completePaycheckReview({
        review: result.review,
        expectedRevision: 1,
        proposalId: "proposal-revision",
        proposalVersion: 1,
      }),
    PaycheckReviewRevisionConflictError,
  );
});

test("strategy rebases keep refunds as separate activity and validate typed entries", () => {
  const created = createPaycheckReview(input());
  if (created.kind !== "created") throw new Error("Expected a new review.");
  const completed = completePaycheckReview({
    review: created.review,
    expectedRevision: 0,
    proposalId: "proposal-refund-base",
    proposalVersion: 1,
  }).review;
  const proposal = rebasePaycheckReviewStrategy({
    review: completed,
    strategyRevision: 1,
    reserved: usd("0"),
    strategyAllocations: [],
    spentSinceDeposit: usd("-250"),
    proposalId: "proposal-refund-rebase",
    proposalVersion: 1,
  });
  assert.equal(proposal.spentSinceDeposit?.minor, "-250");
  assert.equal(
    proposal.allocations.find((item) => item.id === "flexible-remainder")?.amount.minor,
    "8500",
  );
  assert.throws(
    () =>
      rebasePaycheckReviewStrategy({
        review: completed,
        strategyRevision: 1,
        reserved: usd("0"),
        strategyAllocations: [
          {
            allocationId: "bad",
            target: { kind: "reserve", id: "r" },
            on: "2028-02-30",
            funding: "available-cash",
            amount: usd("1"),
          },
        ],
        spentSinceDeposit: usd("0"),
        proposalId: "proposal-invalid-entry",
        proposalVersion: 1,
      }),
    /calendar date/i,
  );
});

test("savings treatment explicitly links or keeps additional savings when reserve intent overlaps", () => {
  const created = createPaycheckReview(input());
  if (created.kind !== "created") throw new Error("Expected a new review.");
  const completed = completePaycheckReview({
    review: created.review,
    expectedRevision: 0,
    proposalId: "proposal-savings-treatment-base",
    proposalVersion: 1,
  }).review;
  const allocations = [
    {
      allocationId: "reserve-1",
      target: { kind: "reserve" as const, id: "emergency" },
      on: "2028-03-02",
      funding: "available-cash" as const,
      amount: usd("400"),
    },
    {
      allocationId: "reserve-2",
      target: { kind: "reserve" as const, id: "emergency" },
      on: "2028-03-08",
      funding: "available-cash" as const,
      amount: usd("600"),
    },
    {
      allocationId: "payroll-reserve",
      target: { kind: "reserve" as const, id: "payroll-only" },
      on: "2028-03-04",
      funding: "payroll-withheld" as const,
      amount: usd("500"),
    },
    {
      allocationId: "next-period-reserve",
      target: { kind: "reserve" as const, id: "next-period" },
      on: "2028-03-15",
      funding: "available-cash" as const,
      amount: usd("700"),
    },
  ];
  const base = {
    review: completed,
    strategyRevision: 2,
    reserved: usd("0"),
    strategyAllocations: allocations,
    spentSinceDeposit: usd("0"),
    proposalVersion: 1,
  };
  assert.throws(
    () => rebasePaycheckReviewStrategy({ ...base, proposalId: "proposal-needs-choice" }),
    PaycheckSavingsTreatmentRequiredError,
  );
  const nonoverlapping = rebasePaycheckReviewStrategy({
    ...base,
    proposalId: "proposal-no-overlap",
    strategyAllocations: allocations.slice(2),
  });
  assert.equal(nonoverlapping.savingsTreatment?.kind, "separate");

  const zeroSavingsCreated = createPaycheckReview(input({ savingsAllocation: known(usd("0")) }));
  if (zeroSavingsCreated.kind !== "created") throw new Error("Expected a new review.");
  const zeroSavingsCompleted = completePaycheckReview({
    review: zeroSavingsCreated.review,
    expectedRevision: 0,
    proposalId: "zero-savings-base",
    proposalVersion: 1,
  }).review;
  assert.doesNotThrow(() =>
    rebasePaycheckReviewStrategy({
      ...base,
      review: zeroSavingsCompleted,
      proposalId: "zero-savings-rebase",
    }),
  );

  const separate = rebasePaycheckReviewStrategy({
    ...base,
    proposalId: "proposal-separate-savings",
    savingsTreatment: { kind: "separate" },
  });
  assert.deepEqual(separate.savingsTreatment, {
    kind: "separate",
    originalAmount: usd("1500"),
  });
  assert.equal(separate.allocations.find((item) => item.id === "savings")?.amount.minor, "1500");
  assert.equal(
    separate.allocations.find((item) => item.id === "flexible-remainder")?.amount.minor,
    "6800",
  );

  const linked = rebasePaycheckReviewStrategy({
    ...base,
    proposalId: "proposal-linked-savings",
    savingsTreatment: { kind: "included-in-reserve", targetId: "emergency" },
  });
  assert.deepEqual(linked.savingsTreatment, {
    kind: "included-in-reserve",
    targetId: "emergency",
    originalAmount: usd("1500"),
    budgetAmount: usd("1000"),
  });
  assert.equal(linked.allocations.find((item) => item.id === "savings")?.amount.minor, "0");
  assert.equal(paycheckProposalBaseline(completed, linked).savings?.minor, "0");
  assert.equal(
    linked.allocations.find((item) => item.id === "flexible-remainder")?.amount.minor,
    "8300",
  );
  assert.throws(
    () =>
      rebasePaycheckReviewStrategy({
        ...base,
        proposalId: "proposal-invalid-link",
        savingsTreatment: { kind: "included-in-reserve", targetId: "payroll-only" },
      }),
    InvalidPaycheckReviewInputError,
  );
});

function setupIncome() {
  const incomes = setup().incomeSources;
  if (incomes.status === "not-entered") throw new Error("Test setup must include income.");
  return incomes.value[0]!;
}
