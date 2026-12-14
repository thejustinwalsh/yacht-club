import { createMoney } from "./money.ts";
import { createPayPeriodBudget, type PayPeriodBudget } from "./pay-period.ts";

/**
 * Independent synthetic Wave 1 fixture. Its exact $3,580 split is the public
 * design example: $1,940 reserved + $360 savings + $1,280 flexible spending.
 */
export function createSyntheticPayPeriodFixture(): PayPeriodBudget {
  const currency = "USD";

  return createPayPeriodBudget({
    period: { startsOn: "2026-01-05", endsOn: "2026-01-18" },
    availableFunds: createMoney(currency, 358_000n),
    allocations: [
      {
        id: "reserved-obligations",
        label: "Reserved obligations",
        kind: "reserved",
        amount: createMoney(currency, 194_000n),
      },
      {
        id: "savings",
        label: "Savings",
        kind: "savings",
        amount: createMoney(currency, 36_000n),
      },
      {
        id: "flexible-spending",
        label: "Flexible spending",
        kind: "spendable",
        amount: createMoney(currency, 128_000n),
      },
    ],
  });
}
