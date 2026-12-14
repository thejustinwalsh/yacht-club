import test from "node:test";
import assert from "node:assert/strict";
import type { CreditCardBudgetProjectionRow } from "../domain/src/credit-card-budget-projection.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import { createDebtPayoffGeometry } from "./debt-payoff-geometry.ts";

const usd = (minor: string): MoneyDto => ({ currency: "USD", minor });
function row(
  paymentOn: string,
  opening: string,
  interest: string,
  payment: string,
  closing: string,
): CreditCardBudgetProjectionRow {
  return {
    paymentOn,
    openingBalance: usd(opening),
    interest: usd(interest),
    payment: usd(payment),
    closingBalance: usd(closing),
    appliedPayments: [],
    minimumShortfall: usd("0"),
  };
}

test("empty input emits the known opening balance, including known zero", () => {
  const zero = createDebtPayoffGeometry({ asOfOn: "2024-02-29", balance: usd("0"), rows: [] });
  assert.deepEqual(zero.samples, [
    { id: "2024-02-29", date: "2024-02-29", balance: usd("0"), x: 0, y: 1 },
  ]);
  assert.equal(zero.maximumMinor, "0");
  const positive = createDebtPayoffGeometry({ asOfOn: "2024-02-29", balance: usd("9"), rows: [] });
  assert.equal(positive.samples.length, 1);
  assert.equal(positive.samples[0]?.balance.minor, "9");
});

test("samples preserve scheduled values, nonzero terminal values, and calendar-day spacing", () => {
  const geometry = createDebtPayoffGeometry({
    asOfOn: "2024-02-28",
    balance: usd("100"),
    rows: [row("2024-02-29", "100", "0", "20", "80"), row("2024-03-02", "80", "0", "30", "50")],
  });
  assert.deepEqual(
    geometry.samples.map(({ date, balance, x }) => ({ date, balance: balance.minor, x })),
    [
      { date: "2024-02-28", balance: "100", x: 0 },
      { date: "2024-02-29", balance: "80", x: 1 / 3 },
      { date: "2024-03-02", balance: "50", x: 1 },
    ],
  );
  assert.ok(Math.abs(geometry.samples[1]!.y - 0.2) < 1e-9);
  assert.equal(geometry.samples[2]?.y, 0.5);
  assert.equal(geometry.maximumMinor, "100");
});

test("ratios retain precision for very large minor values", () => {
  const huge = "9".repeat(80);
  const geometry = createDebtPayoffGeometry({
    asOfOn: "2026-01-01",
    balance: usd(huge),
    rows: [row("2026-02-01", huge, "0", "1", (BigInt(huge) - 1n).toString())],
  });
  assert.ok(
    geometry.samples.every((sample) => Number.isFinite(sample.y) && sample.y >= 0 && sample.y <= 1),
  );
  assert.ok(Math.abs(geometry.samples[1]!.y - 1 / 1_000_000_000) < 1e-9);
});

test("scheduled growth is represented and can establish the maximum", () => {
  const geometry = createDebtPayoffGeometry({
    asOfOn: "2026-01-01",
    balance: usd("100"),
    rows: [row("2026-02-01", "100", "10", "0", "110")],
  });
  assert.equal(geometry.maximumMinor, "110");
  assert.ok(Math.abs(geometry.samples[0]!.y - (1 - 100 / 110)) < 1e-9);
  assert.equal(geometry.samples[1]?.y, 0);
});

test("rejects duplicate or descending dates, mismatched currencies, negative values, bad continuity, and overlong schedules", () => {
  const base: { asOfOn: string; balance: MoneyDto; rows: CreditCardBudgetProjectionRow[] } = {
    asOfOn: "2026-01-01",
    balance: usd("10"),
    rows: [],
  };
  assert.throws(() =>
    createDebtPayoffGeometry({ ...base, rows: [row("2026-01-01", "10", "0", "0", "10")] }),
  );
  assert.throws(() =>
    createDebtPayoffGeometry({
      ...base,
      rows: [row("2026-01-03", "10", "0", "0", "10"), row("2026-01-02", "10", "0", "0", "10")],
    }),
  );
  assert.throws(() =>
    createDebtPayoffGeometry({
      ...base,
      rows: [
        { ...row("2026-01-02", "10", "0", "0", "10"), payment: { currency: "CAD", minor: "0" } },
      ],
    }),
  );
  assert.throws(() => createDebtPayoffGeometry({ ...base, balance: usd("-1") }));
  assert.throws(() =>
    createDebtPayoffGeometry({ ...base, rows: [row("2026-01-02", "9", "0", "0", "9")] }),
  );
  assert.throws(() =>
    createDebtPayoffGeometry({ ...base, rows: [row("2026-01-02", "10", "0", "0", "9")] }),
  );
  assert.throws(() =>
    createDebtPayoffGeometry({
      ...base,
      rows: Array.from({ length: 601 }, (_, i) =>
        row(
          `2027-${String(Math.floor(i / 28) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
          "10",
          "0",
          "0",
          "10",
        ),
      ),
    }),
  );
});
