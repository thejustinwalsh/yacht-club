import assert from "node:assert/strict";
import test from "node:test";

import { CurrencyMismatchError } from "../src/money.ts";
import {
  InvalidMortgageAssetScenarioProjectionError,
  projectMortgageAssetScenario,
} from "../src/mortgage-asset-scenario-projection.ts";
import type { MortgageAssetScenarioInput } from "../src/mortgage-asset-scenario-input.ts";
import type { MortgageProjectionRowDto } from "../src/mortgage-projection.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function scenario(
  overrides: Partial<MortgageAssetScenarioInput> = {},
): MortgageAssetScenarioInput {
  return {
    id: "bridge",
    name: "Bridge",
    mortgageId: "mortgage-1",
    statementRevision: 1,
    termsRevision: 1,
    extraMonthlyPrincipal: usd("0"),
    startsOn: "2028-01-01",
    endsOn: "2028-04-01",
    selectedLots: [],
    contributions: [
      { id: "deposit", date: "2028-02-01", amount: usd("50") },
      { id: "withdrawal", date: "2028-03-01", amount: usd("-25") },
    ],
    ...overrides,
  };
}

function row(
  paymentOn: string,
  openingPrincipal: string,
  closingPrincipal: string,
): MortgageProjectionRowDto {
  return {
    paymentOn,
    openingPrincipal: usd(openingPrincipal),
    interest: usd("0"),
    scheduledPI: usd("0"),
    extraPrincipal: usd("0"),
    principalPaid: usd(
      (BigInt(openingPrincipal) - BigInt(closingPrincipal)).toString(),
    ),
    closingPrincipal: usd(closingPrincipal),
    escrow: usd("0"),
    totalCashOutflow: usd("0"),
  };
}

function input(
  overrides: Partial<Parameters<typeof projectMortgageAssetScenario>[0]> = {},
) {
  return {
    scenario: scenario(),
    revision: 3,
    evidenceIds: ["statement:1", "terms:1"],
    mortgage: {
      openingPrincipal: usd("1000"),
      asOfOn: "2028-01-01",
      rows: [
        row("2028-02-01", "1000", "700"),
        row("2028-03-01", "700", "400"),
        row("2028-04-01", "400", "0"),
      ],
    },
    openingAfterTaxAssets: usd("100"),
    ...overrides,
  };
}

test("aligns scenario endpoints, payments, and contributions without interpolation", () => {
  const result = projectMortgageAssetScenario(input());
  assert.deepEqual(
    result.samples.map((sample) => sample.date),
    ["2028-01-01", "2028-02-01", "2028-03-01", "2028-04-01"],
  );
  assert.deepEqual(
    result.samples.map((sample) => sample.mortgagePrincipal.minor),
    ["1000", "700", "400", "0"],
  );
  assert.deepEqual(
    result.samples.map((sample) => sample.afterTaxAssets?.minor),
    ["100", "150", "125", "125"],
  );
  assert.deepEqual(
    result.samples.map((sample) => sample.gap?.minor),
    ["900", "550", "275", "-125"],
  );
  assert.equal(result.assumptionRevision, 3);
});

test("carries a paid-off mortgage at zero and preserves unknown assets", () => {
  const result = projectMortgageAssetScenario(
    input({
      scenario: scenario({
        startsOn: "2028-04-01",
        endsOn: "2028-06-01",
        contributions: [],
      }),
      openingAfterTaxAssets: null,
    }),
  );
  assert.deepEqual(
    result.samples.map((sample) => sample.mortgagePrincipal.minor),
    ["0", "0"],
  );
  assert.deepEqual(
    result.samples.map((sample) => sample.afterTaxAssets),
    [null, null],
  );
  assert.equal(result.horizonStatus, "unavailable");
});

test("rejects pre-evidence starts, incomplete horizons, negative assets, and unlike currencies", () => {
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({ scenario: scenario({ startsOn: "2027-12-31" }) }),
      ),
    InvalidMortgageAssetScenarioProjectionError,
  );
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({
          scenario: scenario({ endsOn: "2028-05-01" }),
          mortgage: {
            openingPrincipal: usd("1000"),
            asOfOn: "2028-01-01",
            rows: [
              row("2028-02-01", "1000", "700"),
              row("2028-03-01", "700", "400"),
              row("2028-04-01", "400", "200"),
            ],
          },
        }),
      ),
    /does not cover/,
  );
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({
          scenario: scenario({
            contributions: [
              { id: "withdrawal", date: "2028-02-01", amount: usd("-101") },
            ],
          }),
        }),
      ),
    /negative assets/,
  );
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({ openingAfterTaxAssets: { currency: "CAD", minor: "100" } }),
      ),
    CurrencyMismatchError,
  );
});

test("validates saved scenario bounds even when opening assets are unknown", () => {
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({
          scenario: scenario({
            contributions: [
              { id: "outside", date: "2028-05-01", amount: usd("10") },
            ],
          }),
          openingAfterTaxAssets: null,
        }),
      ),
    /inside the scenario horizon/,
  );
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({
          scenario: scenario({ startsOn: "2028-04-01", endsOn: "2028-03-01" }),
          openingAfterTaxAssets: null,
        }),
      ),
    /cannot precede/,
  );
});

test("rejects a payment row that fabricates principal conservation", () => {
  assert.throws(
    () =>
      projectMortgageAssetScenario(
        input({
          mortgage: {
            openingPrincipal: usd("1000"),
            asOfOn: "2028-01-01",
            rows: [
              {
                ...row("2028-02-01", "1000", "700"),
                principalPaid: usd("200"),
              },
            ],
          },
        }),
      ),
    /principalPaid/,
  );
});
