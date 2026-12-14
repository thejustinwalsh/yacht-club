import assert from "node:assert/strict";
import test from "node:test";

import { InvalidSetupDraftError, parseSetupDraft, type SetupDraftDto } from "../src/index.ts";

const known = <T>(value: T) => ({ status: "known" as const, value });

function validDraft(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("Etc/UTC"),
    asOfOn: known("2028-02-28"),
    availableFunds: known({ currency: "USD", minor: "0" }),
    incomeSources: known([
      {
        id: "income-primary",
        label: "Primary income",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: { mode: "net", takeHome: known({ currency: "USD", minor: "1000" }) },
      },
    ]),
    obligations: known([
      {
        id: "housing",
        label: "Housing",
        amount: known({ currency: "USD", minor: "500" }),
        schedule: { kind: "monthly", day: { policy: "last-day" } },
        nextDueOn: "2028-02-29",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

test("strict setup parser preserves valid known and not-entered values", () => {
  const parsed = parseSetupDraft({
    ...validDraft(),
    availableFunds: { status: "not-entered" },
  });
  assert.deepEqual(parsed.availableFunds, { status: "not-entered" });
  assert.deepEqual(parsed.baseCurrency, known("USD"));
});

test("setup funds evidence is validated against its copied amount, currency, and household date", () => {
  const evidence = {
    kind: "provider-account-balance",
    accountId: "checking-1",
    balanceKind: "available-balance",
    amount: { currency: "USD", minor: "12345" },
    observedAt: "2028-02-29T23:30:00.000Z",
    receivedAt: "2028-03-01T00:00:00.000Z",
    snapshotId: "snapshot-1",
    localConnectionId: "connection-1",
    providerConnectionId: "provider-connection-1",
    providerAccountId: "provider-account-1",
  } as const;
  const draft = {
    ...validDraft(),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2028-02-29"),
    availableFunds: known(evidence.amount),
    availableFundsEvidence: evidence,
  };
  assert.deepEqual(parseSetupDraft(draft).availableFundsEvidence, evidence);
  assert.throws(
    () => parseSetupDraft({ ...draft, availableFunds: known({ currency: "USD", minor: "12346" }) }),
    InvalidSetupDraftError,
  );
  assert.throws(
    () => parseSetupDraft({ ...draft, asOfOn: known("2028-03-01") }),
    InvalidSetupDraftError,
  );
  assert.throws(
    () =>
      parseSetupDraft({
        ...draft,
        availableFundsEvidence: { ...evidence, invented: true },
      }),
    InvalidSetupDraftError,
  );
});

test("strict setup parser rejects unknown fields and malformed nested values", () => {
  const cases: readonly [string, (value: Record<string, unknown>) => void][] = [
    [
      "unknown top-level field",
      (value) => {
        value.extra = true;
      },
    ],
    [
      "unknown setup status",
      (value) => {
        value.availableFunds = { status: "later" };
      },
    ],
    [
      "wrong known value type",
      (value) => {
        value.baseCurrency = { status: "known", value: 9 };
      },
    ],
    [
      "unknown money field",
      (value) => {
        value.availableFunds = {
          status: "known",
          value: { currency: "USD", minor: "0", extra: true },
        };
      },
    ],
    [
      "noncanonical money",
      (value) => {
        value.availableFunds = { status: "known", value: { currency: "USD", minor: "0.5" } };
      },
    ],
    [
      "lowercase currency",
      (value) => {
        value.baseCurrency = { status: "known", value: "usd" };
      },
    ],
    [
      "invalid schedule day",
      (value) => {
        const incomes = (value.incomeSources as { value: { schedule: unknown }[] }).value;
        incomes[0]!.schedule = { kind: "monthly", day: { policy: "exact-day", day: 29 } };
      },
    ],
    [
      "blank id",
      (value) => {
        const incomes = (value.incomeSources as { value: { id: string }[] }).value;
        incomes[0]!.id = "  ";
      },
    ],
    [
      "duplicate income id",
      (value) => {
        const incomes = (value.incomeSources as { value: unknown[] }).value;
        incomes.push(structuredClone(incomes[0]!));
      },
    ],
    [
      "duplicate obligation id",
      (value) => {
        const obligations = (value.obligations as { value: unknown[] }).value;
        obligations.push(structuredClone(obligations[0]!));
      },
    ],
    [
      "duplicate payroll deduction id",
      (value) => {
        const incomes = (value.incomeSources as { value: { pay: unknown }[] }).value;
        incomes[0]!.pay = {
          mode: "gross",
          grossPay: { status: "known", value: { currency: "USD", minor: "1000" } },
          payrollDeductions: {
            status: "known",
            value: [
              { id: "tax", amount: { currency: "USD", minor: "100" } },
              { id: "tax", amount: { currency: "USD", minor: "10" } },
            ],
          },
        };
      },
    ],
    [
      "oversized label",
      (value) => {
        const obligations = (value.obligations as { value: { label: string }[] }).value;
        obligations[0]!.label = "x".repeat(257);
      },
    ],
  ];

  for (const [name, mutate] of cases) {
    const candidate = structuredClone(validDraft()) as unknown as Record<string, unknown>;
    mutate(candidate);
    assert.throws(() => parseSetupDraft(candidate), InvalidSetupDraftError, name);
  }
});
