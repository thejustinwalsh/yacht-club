import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidSetupInputError,
  createSetupPayPeriodPreview,
  evaluateSetupCompleteness,
  previewIncomeNetAmount,
  type SetupDraftDto,
} from "../src/index.ts";

const known = <T>(value: T) => ({ status: "known" as const, value });
const estimated = <T>(value: T) => ({ status: "estimated" as const, value });
const unknown = { status: "not-entered" as const };
const usd = (minor: string) => ({ currency: "USD", minor });

function completeDraft(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("Etc/UTC"),
    asOfOn: known("2028-02-28"),
    availableFunds: known(usd("10000")),
    incomeSources: known([
      {
        id: "income-primary",
        label: "Primary income",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: { mode: "net", takeHome: known(usd("5000")) },
      },
    ]),
    obligations: known([
      {
        id: "housing",
        label: "Housing commitment",
        amount: known(usd("4000")),
        schedule: { kind: "monthly", day: { policy: "last-day" } },
        nextDueOn: "2028-02-29",
        essential: true,
      },
      {
        id: "later",
        label: "Later commitment",
        amount: known(usd("1000")),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 5 } },
        nextDueOn: "2028-03-05",
        essential: false,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

function firstObligation() {
  const obligations = completeDraft().obligations;
  if (obligations.status === "not-entered")
    throw new Error("Test fixture must include obligations.");
  return obligations.value[0]!;
}

test("preview reserves calendar obligations through the next payday without inventing its deposit", () => {
  const preview = createSetupPayPeriodPreview(completeDraft());

  assert.equal(preview.status, "ready");
  assert.equal(preview.nextExpectedPaydayOn, "2028-03-01");
  assert.deepEqual(preview.period, { startsOn: "2028-02-28", endsOn: "2028-02-29" });
  assert.deepEqual(
    preview.reservations.map((reservation) => reservation.obligationId),
    ["housing"],
  );
  assert.deepEqual(preview.reserved, usd("4000"));
  assert.deepEqual(preview.safeToSpend, usd("6000"));
});

test("preview reserves a declared upcoming due date even when an irregular schedule has no generated dates", () => {
  const preview = createSetupPayPeriodPreview({
    ...completeDraft(),
    obligations: known([
      {
        ...firstObligation(),
        schedule: { kind: "irregular", expectedOn: [] },
        nextDueOn: "2028-02-29",
      },
    ]),
  });

  assert.equal(preview.status, "ready");
  assert.deepEqual(preview.reservations, [
    {
      obligationId: "housing",
      dueOn: "2028-02-29",
      amount: usd("4000"),
      essential: true,
    },
  ]);
});

test("zero and estimated values remain distinct from unknown setup inputs", () => {
  const zero = completeDraft();
  const zeroDraft: SetupDraftDto = {
    ...zero,
    availableFunds: known(usd("0")),
    obligations: known([]),
    emptyObligationsAcknowledged: true,
  };
  assert.equal(createSetupPayPeriodPreview(zeroDraft).status, "ready");
  assert.deepEqual(createSetupPayPeriodPreview(zeroDraft).safeToSpend, usd("0"));

  const estimatedDraft: SetupDraftDto = {
    ...completeDraft(),
    availableFunds: estimated(usd("10000")),
  };
  assert.equal(createSetupPayPeriodPreview(estimatedDraft).status, "estimated");

  const incompleteDraft: SetupDraftDto = {
    ...completeDraft(),
    obligations: unknown,
  };
  const incomplete = createSetupPayPeriodPreview(incompleteDraft);
  assert.equal(incomplete.status, "incomplete");
  assert.equal(incomplete.safeToSpend, null);
  assert.ok(incomplete.missing.includes("obligations"));
});

test("an empty commitment list needs acknowledgement and an overdue next due date blocks certainty", () => {
  const unacknowledged: SetupDraftDto = {
    ...completeDraft(),
    obligations: known([]),
    emptyObligationsAcknowledged: false,
  };
  assert.ok(
    evaluateSetupCompleteness(unacknowledged).missing.includes("empty-obligations-acknowledgement"),
  );

  const overdue: SetupDraftDto = {
    ...completeDraft(),
    obligations: known([
      {
        ...firstObligation(),
        nextDueOn: "2028-02-27",
      },
    ]),
  };
  const preview = createSetupPayPeriodPreview(overdue);
  assert.equal(preview.status, "incomplete");
  assert.ok(preview.missing.includes("overdue-obligation:housing"));
});

test("net-pay mode never deducts payroll lines twice, while gross mode requires and subtracts them once", () => {
  assert.deepEqual(
    previewIncomeNetAmount({ mode: "net", takeHome: known(usd("900")) }, "USD"),
    known({ currency: "USD", minor: 900n }),
  );
  assert.deepEqual(
    previewIncomeNetAmount(
      {
        mode: "gross",
        grossPay: known(usd("1000")),
        payrollDeductions: known([{ id: "deduction", amount: usd("100") }]),
      },
      "USD",
    ),
    known({ currency: "USD", minor: 900n }),
  );
  assert.deepEqual(
    previewIncomeNetAmount(
      { mode: "gross", grossPay: known(usd("1000")), payrollDeductions: unknown },
      "USD",
    ),
    unknown,
  );
});

test("negative commitments fail rather than quietly reducing reservations", () => {
  const invalid: SetupDraftDto = {
    ...completeDraft(),
    obligations: known([
      {
        ...firstObligation(),
        amount: known(usd("-1")),
      },
    ]),
  };
  assert.throws(() => createSetupPayPeriodPreview(invalid), InvalidSetupInputError);
});

test("an unsupported household time zone withholds completion and the preview", () => {
  const invalid: SetupDraftDto = {
    ...completeDraft(),
    householdTimeZone: known("Example/Unknown"),
  };
  assert.ok(evaluateSetupCompleteness(invalid).missing.includes("household-time-zone"));
  assert.equal(createSetupPayPeriodPreview(invalid).status, "incomplete");
  assert.equal(createSetupPayPeriodPreview(invalid).safeToSpend, null);
});
