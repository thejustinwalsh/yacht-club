import assert from "node:assert/strict";
import test from "node:test";

import {
  createPaycheckReview,
  parseSavePaycheckAttributionRequestInput,
  InvalidPaycheckReviewRequestError,
  parseCompletePaycheckReviewRequestInput,
  parseConfigurePaycheckReviewRequestInput,
  parseRebasePaycheckReviewStrategyRequestInput,
} from "../src/index.ts";

function configureRequest() {
  return {
    householdId: "household-a",
    sourceId: "provider/checking?transaction=paycheck-1",
    sourceIncomeId: "income-primary",
    savingsAllocation: { status: "known", value: { currency: "USD", minor: "1500" } },
    expectedPlanRevision: 3,
    expectedInboxRevision: 1,
    expectedReviewRevision: null,
    requestId: "configure-paycheck-1",
  };
}

function completeRequest() {
  return {
    householdId: "household-a",
    reviewId: "review-paycheck-1",
    expectedPlanRevision: 3,
    expectedReviewRevision: 2,
    proposalId: "proposal-paycheck-1",
    proposalVersion: 1,
    requestId: "complete-paycheck-1",
  };
}

test("strict public paycheck review parsers preserve valid exact values", () => {
  assert.deepEqual(
    parseConfigurePaycheckReviewRequestInput(configureRequest()),
    configureRequest(),
  );
  assert.deepEqual(parseCompletePaycheckReviewRequestInput(completeRequest()), completeRequest());
  const estimated = parseConfigurePaycheckReviewRequestInput({
    ...configureRequest(),
    savingsAllocation: { status: "estimated", value: { currency: "USD", minor: "0" } },
    expectedReviewRevision: 4,
  });
  assert.deepEqual(estimated.savingsAllocation, {
    status: "estimated",
    value: { currency: "USD", minor: "0" },
  });
  assert.equal(
    parseConfigurePaycheckReviewRequestInput({ ...configureRequest(), expectedReviewRevision: 0 })
      .expectedReviewRevision,
    0,
  );
  assert.equal(
    parseCompletePaycheckReviewRequestInput({ ...completeRequest(), expectedReviewRevision: 0 })
      .expectedReviewRevision,
    0,
  );
  const missing = parseConfigurePaycheckReviewRequestInput({
    ...configureRequest(),
    savingsAllocation: { status: "not-entered" },
  });
  assert.deepEqual(missing.savingsAllocation, { status: "not-entered" });
  const withGross = parseConfigurePaycheckReviewRequestInput({
    ...configureRequest(),
    confirmedGrossPay: { currency: "USD", minor: "525000" },
  });
  assert.deepEqual(withGross.confirmedGrossPay, { currency: "USD", minor: "525000" });
});

test("optional confirmed gross pay accepts exact nonnegative money and rejects invalid or mismatched values", () => {
  for (const confirmedGrossPay of [
    { currency: "USD", minor: "-1" },
    { currency: "usd", minor: "100" },
    { currency: "USD", minor: "1.25" },
    { currency: "USD", minor: "9".repeat(31) },
    { currency: "CAD", minor: "100" },
  ]) {
    assert.throws(
      () => parseConfigurePaycheckReviewRequestInput({ ...configureRequest(), confirmedGrossPay }),
      InvalidPaycheckReviewRequestError,
    );
  }
});

test("public review revision parsers accept the initial revision created by a paycheck review", () => {
  const created = createPaycheckReview({
    reviewId: "review-initial",
    deposit: {
      eventId: "event-initial",
      kind: "paycheck",
      confirmedOn: "2028-03-01",
      sourceIncomeId: "income-primary",
      amount: { currency: "USD", minor: "5000" },
    },
    savingsAllocation: { status: "known", value: { currency: "USD", minor: "0" } },
    setup: {
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "known", value: "Etc/UTC" },
      asOfOn: { status: "known", value: "2028-03-01" },
      availableFunds: { status: "known", value: { currency: "USD", minor: "0" } },
      incomeSources: {
        status: "known",
        value: [
          {
            id: "income-primary",
            label: "Primary income",
            schedule: { kind: "weekly", anchorOn: "2028-03-08" },
            pay: {
              mode: "net",
              takeHome: { status: "known", value: { currency: "USD", minor: "5000" } },
            },
          },
        ],
      },
      obligations: { status: "known", value: [] },
      emptyObligationsAcknowledged: true,
    },
  });
  assert.equal(created.kind, "created");
  const initialRevision = created.review.revision;
  assert.equal(initialRevision, 0);

  assert.equal(
    parseConfigurePaycheckReviewRequestInput({
      ...configureRequest(),
      expectedReviewRevision: initialRevision,
    }).expectedReviewRevision,
    initialRevision,
  );
  assert.equal(
    parseCompletePaycheckReviewRequestInput({
      ...completeRequest(),
      expectedReviewRevision: initialRevision,
    }).expectedReviewRevision,
    initialRevision,
  );
});

test("configure request rejects actor injection, malformed SetupValue shapes, and unsafe financial values", () => {
  const cases: readonly [string, (value: Record<string, unknown>) => void][] = [
    [
      "actor injection",
      (value) => {
        value.actor = { issuer: "untrusted", subject: "untrusted" };
      },
    ],
    [
      "nested role injection",
      (value) => {
        (value.savingsAllocation as Record<string, unknown>).role = "owner";
      },
    ],
    [
      "missing value for known",
      (value) => {
        value.savingsAllocation = { status: "known" };
      },
    ],
    [
      "unexpected not-entered value",
      (value) => {
        value.savingsAllocation = { status: "not-entered", value: { currency: "USD", minor: "0" } };
      },
    ],
    [
      "negative savings",
      (value) => {
        (value.savingsAllocation as { value: { minor: string } }).value.minor = "-1";
      },
    ],
    [
      "decimal savings",
      (value) => {
        (value.savingsAllocation as { value: { minor: string } }).value.minor = "1.5";
      },
    ],
    [
      "unsafe minor length",
      (value) => {
        (value.savingsAllocation as { value: { minor: string } }).value.minor = "9".repeat(31);
      },
    ],
    [
      "lowercase currency",
      (value) => {
        (value.savingsAllocation as { value: { currency: string } }).value.currency = "usd";
      },
    ],
    [
      "zero plan revision",
      (value) => {
        value.expectedPlanRevision = 0;
      },
    ],
    [
      "fractional inbox revision",
      (value) => {
        value.expectedInboxRevision = 1.5;
      },
    ],
    [
      "negative review revision",
      (value) => {
        value.expectedReviewRevision = -1;
      },
    ],
    [
      "missing request id",
      (value) => {
        delete value.requestId;
      },
    ],
  ];
  for (const [name, mutate] of cases) {
    const candidate = structuredClone(configureRequest()) as Record<string, unknown>;
    mutate(candidate);
    assert.throws(
      () => parseConfigurePaycheckReviewRequestInput(candidate),
      InvalidPaycheckReviewRequestError,
      name,
    );
  }
});

test("completion request rejects injected authority, unknown fields, and nonpositive revision values", () => {
  for (const candidate of [
    { ...completeRequest(), actor: { issuer: "untrusted", subject: "untrusted" } },
    { ...completeRequest(), role: "owner" },
    { ...completeRequest(), expectedPlanRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...completeRequest(), expectedReviewRevision: -1 },
    { ...completeRequest(), proposalVersion: -1 },
    { ...completeRequest(), requestId: "" },
    { ...completeRequest(), proposalId: " ".repeat(129) },
  ]) {
    assert.throws(
      () => parseCompletePaycheckReviewRequestInput(candidate),
      InvalidPaycheckReviewRequestError,
    );
  }
});

test("rebase request binds an explicit savings treatment and rejects malformed or injected choices", () => {
  const base = {
    householdId: "household-a",
    reviewId: "review-a",
    expectedPlanRevision: 2,
    expectedReviewRevision: 3,
    expectedStrategyRevision: 4,
    proposalId: "proposal-a",
    proposalVersion: 1,
    requestId: "rebase-a",
  };
  assert.deepEqual(
    parseRebasePaycheckReviewStrategyRequestInput({
      ...base,
      savingsTreatment: { kind: "included-in-reserve", targetId: "reserve-emergency" },
    }).savingsTreatment,
    { kind: "included-in-reserve", targetId: "reserve-emergency" },
  );
  assert.deepEqual(
    parseRebasePaycheckReviewStrategyRequestInput({
      ...base,
      savingsTreatment: { kind: "separate" },
    }).savingsTreatment,
    { kind: "separate" },
  );
  for (const savingsTreatment of [
    { kind: "separate", targetId: "forbidden-extra" },
    { kind: "included-in-reserve" },
    { kind: "included-in-reserve", targetId: " " },
    { kind: "unknown" },
    { kind: "separate", actor: { role: "owner" } },
  ]) {
    assert.throws(
      () => parseRebasePaycheckReviewStrategyRequestInput({ ...base, savingsTreatment }),
      InvalidPaycheckReviewRequestError,
    );
  }
});

test("payment assignment boundary preserves exact splits and rejects injected or ambiguous inputs", () => {
  const split = {
    obligationId: "rent",
    dueOn: "2026-10-01",
    amount: { currency: "USD", minor: "-12525" },
  };
  const request = {
    householdId: "household-a",
    reviewId: "review-1",
    sourceId: "provider/account/payment",
    expectedRevision: 0,
    requestId: "assign-1",
    splits: [split],
  };
  assert.deepEqual(parseSavePaycheckAttributionRequestInput(request), request);
  assert.deepEqual(parseSavePaycheckAttributionRequestInput({ ...request, splits: [] }).splits, []);
  for (const value of [
    { ...request, actor: { subject: "owner" } },
    { ...request, expectedRevision: -1 },
    { ...request, splits: [split, { ...split, amount: { currency: "USD", minor: "-1" } }] },
    { ...request, splits: [{ ...split, dueOn: "2026-02-30" }] },
    { ...request, splits: [{ ...split, amount: { currency: "USD", minor: "0" } }] },
    { ...request, splits: [{ ...split, sourceId: "other-payment" }] },
  ])
    assert.throws(
      () => parseSavePaycheckAttributionRequestInput(value),
      InvalidPaycheckReviewRequestError,
    );
});
