import assert from "node:assert/strict";
import test from "node:test";
import {
  InvalidInvestmentDispositionsError,
  projectRemainingInvestmentLots,
  type InvestmentSaleAllocationDto,
} from "../src/investment-dispositions.ts";
import type { InvestmentLotDto } from "../src/investment-rules.ts";

const lot = (overrides: Partial<InvestmentLotDto> = {}): InvestmentLotDto => ({
  id: "lot-1",
  assetId: "asset-1",
  acquiredOn: "2024-01-01",
  quantity: { atoms: "1000", scale: 2 },
  costBasis: { currency: "USD", minor: "10000" },
  ...overrides,
});
const allocation = (
  overrides: Partial<InvestmentSaleAllocationDto> = {},
): InvestmentSaleAllocationDto => ({
  id: "sale-1",
  lotId: "lot-1",
  soldOn: "2025-01-01",
  quantity: { atoms: "125", scale: 2 },
  allocatedCostBasis: { currency: "USD", minor: "1250" },
  ...overrides,
});

test("projects partial and full dispositions using exact quantities and explicit basis", () => {
  const original = lot({ quantity: { atoms: "100000", scale: 4 } });
  const result = projectRemainingInvestmentLots({
    lots: [original],
    allocations: [
      allocation({
        quantity: { atoms: "25", scale: 1 },
        allocatedCostBasis: { currency: "USD", minor: "2500" },
      }),
      allocation({
        id: "sale-2",
        quantity: { atoms: "7000", scale: 3 },
        allocatedCostBasis: { currency: "USD", minor: "7000" },
      }),
    ],
  });
  assert.deepEqual(result.originalLots[0], original);
  assert.deepEqual(result.remainingLots[0], {
    ...original,
    quantity: { atoms: "5", scale: 1 },
    costBasis: { currency: "USD", minor: "500" },
  });
  const exhausted = projectRemainingInvestmentLots({
    lots: [lot()],
    allocations: [
      allocation({
        quantity: { atoms: "100", scale: 1 },
        allocatedCostBasis: { currency: "USD", minor: "10000" },
      }),
    ],
  });
  assert.deepEqual(exhausted.remainingLots, []);
});

test("rejects invalid and ambiguous allocations", () => {
  const cases: InvestmentSaleAllocationDto[] = [
    allocation({ lotId: "missing" }),
    allocation({ quantity: { atoms: "0", scale: 2 } }),
    allocation({ quantity: { atoms: "1001", scale: 2 } }),
    allocation({ soldOn: "2023-12-31" }),
    allocation({ allocatedCostBasis: { currency: "CAD", minor: "1" } }),
    allocation({ allocatedCostBasis: { currency: "USD", minor: "10001" } }),
    allocation({ allocatedCostBasis: { currency: "USD", minor: "-1" } }),
  ];
  for (const item of cases)
    assert.throws(
      () => projectRemainingInvestmentLots({ lots: [lot()], allocations: [item] }),
      InvalidInvestmentDispositionsError,
    );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({ lots: [lot()], allocations: [allocation(), allocation()] }),
    /unique/,
  );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({
        lots: [lot()],
        allocations: [{ ...allocation(), quantity: null } as never],
      }),
    InvalidInvestmentDispositionsError,
  );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({
        lots: [lot()],
        allocations: [{ ...allocation(), allocatedCostBasis: null } as never],
      }),
    InvalidInvestmentDispositionsError,
  );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({
        lots: [lot()],
        allocations: [allocation({ id: "x".repeat(129) })],
      }),
    InvalidInvestmentDispositionsError,
  );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({
        lots: [lot()],
        allocations: [allocation({ quantity: { atoms: "1".repeat(129), scale: 0 } })],
      }),
    InvalidInvestmentDispositionsError,
  );
  assert.throws(
    () =>
      projectRemainingInvestmentLots({
        lots: [lot()],
        allocations: [
          allocation({
            quantity: { atoms: "1000", scale: 2 },
            allocatedCostBasis: { currency: "USD", minor: "9999" },
          }),
        ],
      }),
    /fully disposed/,
  );
});

test("retains separate original lots and handles scale 18 without floating point", () => {
  const first = lot();
  const second = lot({
    id: "lot-2",
    quantity: { atoms: "1", scale: 0 },
    costBasis: { currency: "USD", minor: "50" },
  });
  const result = projectRemainingInvestmentLots({
    lots: [first, second],
    allocations: [
      allocation({
        quantity: { atoms: "1", scale: 18 },
        allocatedCostBasis: { currency: "USD", minor: "0" },
      }),
    ],
  });
  assert.deepEqual(result.remainingLots[0]?.quantity, { atoms: "9999999999999999999", scale: 18 });
  assert.deepEqual(result.remainingLots[1], second);
});
