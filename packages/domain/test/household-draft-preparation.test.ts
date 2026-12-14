import assert from "node:assert/strict";
import test from "node:test";
import {
  InvalidPreparedIncomeCandidatesError,
  InvalidPreparedBudgetCandidatesError,
  parsePreparedBudgetCandidates,
  parsePreparedIncomeCandidates,
  parsePreparedReserveReviewDraft,
  prepareHouseholdDraft,
  type HouseholdDraftMapping,
} from "../src/household-draft-preparation.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const source = (allocationKey = "mortgage-extra") => ({
  setup: {
    currency: { value: "USD", status: "known" },
    householdTimeZone: null,
    asOfOn: null,
    availableFunds: { status: "unknown" },
    income: {
      label: "Synthetic income",
      annualGross: usd("5200000"),
      paychecksPerYear: 26,
      grossPerPaycheck: usd("200000"),
      scheduleKind: "semimonthly",
      firstPayDay: null,
      secondPayDay: null,
      takeHome: null,
      evidence: {
        sourceSection: "synthetic",
        certainty: "confirmed",
        currentEvidenceConfirmed: true,
      },
    },
  },
  strategy: {
    allocations: [
      {
        key: allocationKey,
        label: "Extra principal",
        targetKind: "mortgage-principal",
        targetId: null,
        funding: "available-cash",
        amount: { kind: "fixed", amount: usd("25000") },
        sourceCadence: "monthly",
        proposedCadence: null,
        cadenceStatus: "unresolved",
        startsOn: null,
        evidence: { certainty: "confirmed", currentEvidenceConfirmed: true },
      },
    ],
    monthlyCategories: [],
  },
});

const fullMapping: HouseholdDraftMapping = {
  setup: {
    incomeSourceId: "income-main",
    incomeSchedule: {
      kind: "semimonthly",
      firstDay: { policy: "exact-day", day: 1 },
      secondDay: { policy: "exact-day", day: 15 },
    },
    householdTimeZone: "America/Detroit",
    asOfOn: "2026-10-02",
    availableFunds: usd("0"),
    obligations: [],
    emptyObligationsAcknowledged: true,
  },
  strategy: {
    allocationIds: { "mortgage-extra": "allocation-extra" },
    targets: { "mortgage-extra": { kind: "mortgage-principal", id: "mortgage-existing" } },
    schedules: {
      "mortgage-extra": { kind: "monthly", day: { policy: "exact-day", day: 1 } },
    },
    startsOn: { "mortgage-extra": "2026-10-02" },
    endsOn: { "mortgage-extra": null },
  },
};

test("requires an explicit income schedule and never infers one from cadence fields", () => {
  const result = prepareHouseholdDraft(source(), {
    setup: { incomeSourceId: "income-main" },
  });
  assert.ok(result.setupDraft);
  assert.deepEqual(result.setupDraft.incomeSources, { status: "not-entered" });
  assert.ok(result.missing.includes("setup.income.schedule-mapping-required"));
  assert.deepEqual(result.incomeCandidates, [
    {
      sourceRow: 0,
      label: "Synthetic income",
      grossPay: { status: "known", value: usd("200000") },
      scheduleKindHint: "semimonthly",
    },
  ]);
  assert.equal(result.strategyDraft, null);
});

test("retains historical gross as estimated and keeps deductions unknown", () => {
  const synthetic = source();
  synthetic.setup.income.evidence.currentEvidenceConfirmed = false;
  const result = prepareHouseholdDraft(synthetic, fullMapping);
  assert.equal(result.setupDraft?.incomeSources.status, "estimated");
  if (result.setupDraft?.incomeSources.status !== "estimated")
    assert.fail("expected income source");
  const income = result.setupDraft.incomeSources.value[0];
  assert.equal(income.pay.mode, "gross");
  assert.equal(income.pay.grossPay.status, "estimated");
  assert.deepEqual(income.pay.payrollDeductions, { status: "not-entered" });
  assert.deepEqual(result.incomeCandidates, []);
});

test("income candidate parser preserves known and estimated gross and schedule hints", () => {
  const monthly = source();
  monthly.setup.income.scheduleKind = "monthly";
  const known = prepareHouseholdDraft(monthly, { setup: { incomeSourceId: "income-main" } });
  const historical = source();
  historical.setup.income.evidence.currentEvidenceConfirmed = false;
  const estimated = prepareHouseholdDraft(historical, {
    setup: { incomeSourceId: "income-main" },
  });
  const knownCandidate = parsePreparedIncomeCandidates(known.incomeCandidates)[0];
  const estimatedCandidate = parsePreparedIncomeCandidates(estimated.incomeCandidates)[0];
  assert.equal(knownCandidate?.grossPay.status, "known");
  assert.equal(estimatedCandidate?.grossPay.status, "estimated");
  assert.equal(knownCandidate?.scheduleKindHint, "monthly");
});

test("income candidate parser rejects malformed rows atomically", () => {
  const valid = {
    sourceRow: 0,
    label: "Synthetic income",
    grossPay: { status: "estimated", value: usd("200000") },
    scheduleKindHint: null,
  };
  assert.throws(
    () => parsePreparedIncomeCandidates([{ ...valid, extra: "field" }]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () =>
      parsePreparedIncomeCandidates([
        { ...valid, grossPay: { status: "known", value: usd("-1") } },
      ]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () => parsePreparedIncomeCandidates([{ ...valid, sourceRow: -1 }]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () => parsePreparedIncomeCandidates([{ ...valid, label: "x".repeat(257) }]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () =>
      parsePreparedIncomeCandidates([
        { ...valid, grossPay: { status: "known", value: { currency: "usd", minor: "200000" } } },
      ]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () => parsePreparedIncomeCandidates([{ ...valid, scheduleKindHint: "per-paycheck" }]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () => parsePreparedIncomeCandidates([valid, valid]),
    InvalidPreparedIncomeCandidatesError,
  );
  assert.throws(
    () =>
      parsePreparedIncomeCandidates(
        Array.from({ length: 101 }, (_, sourceRow) => ({ ...valid, sourceRow })),
      ),
    InvalidPreparedIncomeCandidatesError,
  );
});

test("keeps source-context currency as estimated and unknown statuses not-entered", () => {
  const synthetic = source();
  synthetic.setup.currency.status = "source-context";
  const mapped = prepareHouseholdDraft(synthetic, fullMapping);
  assert.deepEqual(mapped.setupDraft?.baseCurrency, { status: "estimated", value: "USD" });

  synthetic.setup.currency.status = "future-unrecognized-status";
  const unknown = prepareHouseholdDraft(synthetic, fullMapping);
  assert.deepEqual(unknown.setupDraft?.baseCurrency, { status: "not-entered" });
});

test("does not guess target IDs or current balances", () => {
  const privateKey = "PRIVATE-HOUSEHOLD-MAPPING-LABEL";
  const result = prepareHouseholdDraft(source(privateKey), {
    setup: { incomeSourceId: "income-main", incomeSchedule: fullMapping.setup?.incomeSchedule },
  });
  assert.deepEqual(result.setupDraft?.availableFunds, { status: "not-entered" });
  assert.ok(result.missing.includes("setup.available-funds.mapping-required"));
  assert.ok(result.missing.includes("strategy.allocation.0.target-mapping-required"));
  assert.ok(!result.missing.some((code) => code.includes(privateKey)));
  assert.equal(result.strategyDraft, null);
});

test("preserves explicit known zero separately from unknown and validates resolved strategy", () => {
  const result = prepareHouseholdDraft(source(), fullMapping);
  assert.deepEqual(result.setupDraft?.availableFunds, { status: "known", value: usd("0") });
  assert.equal(result.setupDraft?.incomeSources.status, "known");
  assert.ok(result.strategyDraft);
  assert.equal(result.strategyDraft.allocations[0].target.id, "mortgage-existing");
  assert.equal(result.strategyDraft.allocations[0].startsOn, "2026-10-02");
  assert.ok(result.missing.includes("source.other-sections-not-prepared"));
});

test("rejects unsupported mapping fields without echoing their values", () => {
  const result = prepareHouseholdDraft(source(), {
    setup: { incomeSourceId: "income-main" },
    apiKey: "synthetic-secret",
  });
  assert.ok(result.missing.includes("mapping.invalid-shape-or-unsupported-fields"));
  assert.ok(!JSON.stringify(result).includes("synthetic-secret"));
});

test("rejects malformed mappings with bounded codes", () => {
  for (const invalidMapping of [null, [], { setup: null }]) {
    const result = prepareHouseholdDraft(source(), invalidMapping);
    assert.ok(result.missing.includes("mapping.invalid-shape-or-unsupported-fields"));
  }
});

test("monthly category targets require an explicitly monthly schedule", () => {
  const baseSource = source();
  const synthetic = {
    ...baseSource,
    strategy: {
      ...baseSource.strategy,
      monthlyCategories: [
        { label: "Synthetic category", monthlyTarget: usd("15000"), schedule: null },
      ],
    },
  };
  const mapping = {
    ...fullMapping,
    strategy: {
      ...fullMapping.strategy,
      monthlyCategoryIds: { "Synthetic category": "category-1" },
      monthlyCategoryAllocationIds: { "Synthetic category": "category-allocation-1" },
      monthlyCategoryFunding: { "Synthetic category": "available-cash" },
      monthlyCategorySchedules: {
        "Synthetic category": { kind: "per-paycheck", incomeSourceId: "income-main" },
      },
      monthlyCategoryStartsOn: { "Synthetic category": "2026-10-02" },
      monthlyCategoryEndsOn: { "Synthetic category": null },
    },
  };

  const result = prepareHouseholdDraft(synthetic, mapping);
  assert.ok(result.missing.includes("strategy.monthly-category.0.unsupported-cadence"));
  assert.equal(result.strategyDraft, null);
});

test("emits bounded budget candidates for unresolved rows without inferring IDs or dates", () => {
  const base = source();
  const synthetic = {
    ...base,
    strategy: {
      allocations: [
        ...base.strategy.allocations,
        {
          key: "invest-save",
          label: "Synthetic investing",
          targetKind: "investment",
          targetId: null,
          funding: "available-cash",
          amount: {
            kind: "percentage",
            basis: "confirmed-net-pay",
            basisPoints: 1250,
            incomeSourceId: "private-source",
          },
          sourceCadence: "per-paycheck",
          startsOn: null,
        },
      ],
      monthlyCategories: [{ label: "Food", monthlyTarget: usd("31000"), schedule: null }],
    },
  };
  const result = prepareHouseholdDraft(synthetic, {});
  assert.deepEqual(result.budgetCandidates, [
    {
      sourceKey: "mortgage-extra",
      label: "Extra principal",
      targetKind: "mortgage-principal",
      funding: "available-cash",
      amount: { kind: "fixed", amount: usd("25000") },
      cadenceHint: "monthly",
    },
    {
      sourceKey: "invest-save",
      label: "Synthetic investing",
      targetKind: "investment",
      funding: "available-cash",
      amount: { kind: "percentage", basis: "confirmed-net-pay", basisPoints: 1250 },
      cadenceHint: "per-paycheck",
    },
    {
      sourceKey: "monthly-category:0",
      label: "Food",
      targetKind: "budget-category",
      funding: "available-cash",
      amount: { kind: "fixed", amount: usd("31000") },
      cadenceHint: "monthly",
    },
  ]);
  assert.ok(!JSON.stringify(result.budgetCandidates).includes("private-source"));
  assert.ok(!JSON.stringify(result.budgetCandidates).includes("startsOn"));
  assert.deepEqual(parsePreparedBudgetCandidates(result.budgetCandidates), result.budgetCandidates);
});

test("omits successfully mapped budget rows from candidates", () => {
  const base = source();
  const synthetic = {
    ...base,
    strategy: {
      ...base.strategy,
      monthlyCategories: [{ label: "Food", monthlyTarget: usd("15000"), schedule: null }],
    },
  };
  const mapped = {
    ...fullMapping,
    strategy: {
      ...fullMapping.strategy,
      monthlyCategoryIds: { Food: "food" },
      monthlyCategoryAllocationIds: { Food: "food-plan" },
      monthlyCategoryFunding: { Food: "available-cash" as const },
      monthlyCategorySchedules: {
        Food: { kind: "monthly" as const, day: { policy: "last-day" as const } },
      },
      monthlyCategoryStartsOn: { Food: "2026-10-02" },
      monthlyCategoryEndsOn: { Food: null },
    },
  };
  const result = prepareHouseholdDraft(synthetic, mapped);
  assert.deepEqual(result.budgetCandidates, []);
  assert.equal(result.strategyDraft?.allocations.length, 2);
});

test("budget candidate parser rejects malformed arrays atomically", () => {
  const valid = {
    sourceKey: "allocation-one",
    label: "Synthetic row",
    targetKind: "reserve",
    funding: "available-cash",
    amount: { kind: "percentage", basis: "gross-pay", basisPoints: 1000 },
    cadenceHint: null,
  };
  for (const invalid of [
    [{ ...valid, extra: true }],
    [{ ...valid, amount: { ...valid.amount, incomeSourceId: "invented" } }],
    [{ ...valid, amount: { ...valid.amount, basisPoints: 10001 } }],
    [{ ...valid, funding: "payroll-withheld", targetKind: "mortgage-principal" }],
    [{ ...valid, label: "x".repeat(161) }],
    [{ ...valid, amount: { kind: "fixed", amount: { currency: "USD", minor: "1", extra: true } } }],
    [{ ...valid, amount: { kind: "fixed", amount: { currency: "USD", minor: "1".repeat(65) } } }],
    [valid, valid],
    Array.from({ length: 257 }, (_, index) => ({ ...valid, sourceKey: `row-${index}` })),
  ])
    assert.throws(
      () => parsePreparedBudgetCandidates(invalid),
      InvalidPreparedBudgetCandidatesError,
    );
});

test("duplicate source keys are omitted with bounded missing codes", () => {
  const base = source();
  const duplicate = {
    ...base,
    strategy: {
      ...base.strategy,
      allocations: [
        ...base.strategy.allocations,
        { ...base.strategy.allocations[0], label: "Second extra" },
      ],
      monthlyCategories: [{ label: "Food", monthlyTarget: usd("15000"), schedule: null }],
    },
  };
  const duplicateResult = prepareHouseholdDraft(duplicate, {});
  assert.deepEqual(
    duplicateResult.budgetCandidates.map((candidate) => candidate.sourceKey),
    ["monthly-category:0"],
  );
  assert.ok(
    duplicateResult.missing.includes("strategy.allocation.0.candidate-source-key-duplicate"),
  );
  assert.ok(
    duplicateResult.missing.includes("strategy.allocation.1.candidate-source-key-duplicate"),
  );
  assert.deepEqual(
    parsePreparedBudgetCandidates(duplicateResult.budgetCandidates),
    duplicateResult.budgetCandidates,
  );

  const collision = {
    ...base,
    strategy: {
      ...base.strategy,
      allocations: [{ ...base.strategy.allocations[0], key: "monthly-category:0" }],
      monthlyCategories: [{ label: "Food", monthlyTarget: usd("15000"), schedule: null }],
    },
  };
  const collisionResult = prepareHouseholdDraft(collision, {});
  assert.deepEqual(
    collisionResult.budgetCandidates.map((candidate) => candidate.sourceKey),
    ["monthly-category:0"],
  );
  assert.ok(
    collisionResult.missing.includes("strategy.monthly-category.0.candidate-source-key-duplicate"),
  );
  assert.deepEqual(
    parsePreparedBudgetCandidates(collisionResult.budgetCandidates),
    collisionResult.budgetCandidates,
  );
});

test("prepares reserve candidates with only explicit source values and structural defaults", () => {
  const base = source();
  const withReserve = {
    ...base,
    goals: {
      emergencyReserve: {
        essentialMonths: 6,
        essentialMonthlySpending: usd("100000"),
        currentBalance: usd("400000"),
        evidence: { sourceSection: "goals.emergencyReserve", accountName: "PRIVATE ACCOUNT" },
      },
    },
  };
  const result = prepareHouseholdDraft(withReserve, {
    goals: {
      emergencyReserve: {
        id: "reserve-main",
        label: "Emergency reserve",
        minimum: usd("50000"),
        reportedBalanceOn: "2026-10-01",
      },
    },
  });
  assert.deepEqual(result.reserveDraft, {
    id: "reserve-main",
    label: "Emergency reserve",
    months: 6,
    monthlySpending: usd("100000"),
    minimum: usd("50000"),
    reportedBalance: usd("400000"),
    reportedBalanceOn: "2026-10-01",
    source: "Prepared household plan: emergency reserve",
  });
  assert.ok(!JSON.stringify(result).includes("PRIVATE ACCOUNT"));
  const unresolved = prepareHouseholdDraft({
    ...base,
    goals: { emergencyReserve: { evidence: {} } },
  });
  assert.equal(unresolved.reserveDraft?.months, null);
  assert.equal(unresolved.reserveDraft?.monthlySpending, null);
  assert.equal(unresolved.reserveDraft?.reportedBalance, null);
  assert.equal(unresolved.reserveDraft?.minimum, null);
  assert.equal(unresolved.reserveDraft?.reportedBalanceOn, null);
  assert.equal(unresolved.reserveDraft?.id, "emergency-reserve");
});

test("prepared reserve parser rejects malformed and cross-currency candidates", () => {
  const valid = {
    id: "reserve",
    label: "Emergency reserve",
    months: 6,
    monthlySpending: usd("100"),
    minimum: usd("0"),
    reportedBalance: usd("20"),
    reportedBalanceOn: null,
    source: "Prepared household plan",
  };
  assert.deepEqual(parsePreparedReserveReviewDraft(valid), valid);
  assert.throws(() => parsePreparedReserveReviewDraft({ ...valid, extra: true }));
  assert.throws(() => parsePreparedReserveReviewDraft({ ...valid, months: 121 }));
  assert.throws(() =>
    parsePreparedReserveReviewDraft({ ...valid, minimum: { currency: "EUR", minor: "0" } }),
  );
  assert.throws(() =>
    parsePreparedReserveReviewDraft({
      ...valid,
      reportedBalance: null,
      reportedBalanceOn: "2026-10-01",
    }),
  );
  assert.deepEqual(
    parsePreparedReserveReviewDraft({ ...valid, reportedBalanceOn: null }).reportedBalance,
    usd("20"),
  );
});

test("honors explicit reserve review mappings and blocks malformed mapped values", () => {
  const base = source();
  const withReserve = {
    ...base,
    goals: {
      emergencyReserve: {
        essentialMonths: 8,
        essentialMonthlySpending: usd("1000"),
        currentBalance: usd("5000"),
        evidence: { sourceSection: "private-value-that-must-not-leak" },
      },
    },
  };
  const mapped = prepareHouseholdDraft(withReserve, {
    goals: {
      emergencyReserve: {
        monthlySpending: usd("1200"),
        source: "Confirmed monthly essentials",
        reportedBalanceOn: "2026-10-01",
      },
    },
  });
  assert.equal(mapped.reserveDraft?.months, 8);
  assert.deepEqual(mapped.reserveDraft?.monthlySpending, usd("1200"));
  assert.equal(mapped.reserveDraft?.source, "Confirmed monthly essentials");
  assert.ok(!JSON.stringify(mapped).includes("private-value-that-must-not-leak"));

  const malformed = prepareHouseholdDraft(withReserve, {
    goals: { emergencyReserve: { id: "bad id", label: "  ", monthlySpending: usd("-1") } },
  });
  assert.equal(malformed.reserveDraft, null);
  assert.ok(malformed.missing.includes("goals.emergency-reserve.id-mapping-invalid"));
  assert.ok(malformed.missing.includes("goals.emergency-reserve.label-mapping-invalid"));
  assert.ok(malformed.missing.includes("goals.emergency-reserve.monthly-spending-mapping-invalid"));
});

test("attaches prepared sell-rule candidates without inferring holdings or hiding invalid groups", () => {
  const base = source();
  const withRules = {
    ...base,
    proposedSellRules: {
      employerEquity: {
        basis: "Independent cost basis",
        triggers: [{ basisMultiple: "1.2", saleBasisPoints: 2500 }],
        retainedBasisPoints: 5000,
        evidence: {
          sourceSection: "proposedSellRules",
          certainty: "estimated",
          currentEvidenceConfirmed: false,
        },
        unresolved: ["Sale percentage scope requires review"],
      },
      malformed: { unexpected: true },
    },
  };
  const result = prepareHouseholdDraft(withRules, {});
  assert.deepEqual(result.investmentRuleCandidates, [
    {
      sourceKey: "employerEquity",
      basis: "Independent cost basis",
      source: "Prepared household plan: sell rules",
      triggers: [
        { kind: "cost-basis-multiple", multipleBasisPoints: 12000, saleBasisPoints: 2500 },
      ],
      retainedBasisPoints: 5000,
      salePercentageScope: null,
      unresolved: ["Sale percentage scope requires review"],
    },
  ]);
  assert.ok(result.missing.includes("investments.sell-rule.1.invalid-or-unsupported"));
  assert.ok(!JSON.stringify(result).includes("assetId"));
  assert.ok(!JSON.stringify(result).includes("lotId"));
});
