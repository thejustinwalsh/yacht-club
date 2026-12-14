import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSaveMortgageAssetScenarioRequest,
  InvalidMortgageAssetScenarioInputError,
} from "../src/mortgage-asset-scenario-input.ts";

function request(overrides: Record<string, unknown> = {}) {
  return {
    householdId: "home",
    requestId: "scenario-request-1",
    expectedRevision: 0,
    scenario: {
      id: "scenario-1",
      name: "  Mortgage bridge  ",
      mortgageId: "mortgage-1",
      statementRevision: 2,
      termsRevision: 1,
      extraMonthlyPrincipal: { currency: "USD", minor: "10000" },
      startsOn: "2026-01-01",
      endsOn: "2027-01-01",
      selectedLots: [
        {
          lotId: "lot-1",
          quoteId: null,
          fees: { currency: "USD", minor: "25" },
          taxAssumptionId: null,
          taxAssumptionRevision: null,
        },
      ],
      contributions: [
        { id: "contribution-1", date: "2026-06-01", amount: { currency: "USD", minor: "-500" } },
      ],
    },
    ...overrides,
  };
}

test("parses explicit scenario inputs and canonicalizes the name", () => {
  const parsed = parseSaveMortgageAssetScenarioRequest(request());
  assert.equal(parsed.scenario.name, "Mortgage bridge");
  assert.equal(parsed.scenario.contributions[0]?.amount.minor, "-500");
  assert.equal(parsed.scenario.selectedLots[0]?.fees.minor, "25");
  assert.equal(parsed.scenario.selectedLots[0]?.metadataRevision, null);
});

test("preserves an explicitly pinned tax-lot metadata revision", () => {
  const parsed = parseSaveMortgageAssetScenarioRequest({
    ...request(),
    scenario: {
      ...request().scenario,
      selectedLots: [{ ...request().scenario.selectedLots[0], metadataRevision: 3 }],
    },
  });
  assert.equal(parsed.scenario.selectedLots[0]?.metadataRevision, 3);
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          selectedLots: [{ ...request().scenario.selectedLots[0], metadataRevision: 0 }],
        },
      }),
    /positive/,
  );
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          selectedLots: [{ ...request().scenario.selectedLots[0], metadataRevision: "latest" }],
        },
      }),
    /positive/,
  );
});

test("rejects unknown keys, duplicate references, and negative principal", () => {
  assert.throws(
    () => parseSaveMortgageAssetScenarioRequest({ ...request(), unexpected: true }),
    InvalidMortgageAssetScenarioInputError,
  );
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          selectedLots: [request().scenario.selectedLots[0], request().scenario.selectedLots[0]],
        },
      }),
    /unique/,
  );
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          extraMonthlyPrincipal: { currency: "USD", minor: "-1" },
        },
      }),
    /nonnegative/,
  );
});

test("enforces horizon, currency, revision, and signed-zero rules", () => {
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          contributions: [{ id: "c", date: "2025-12-31", amount: { currency: "USD", minor: "1" } }],
        },
      }),
    /inside/,
  );
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          contributions: [{ id: "c", date: "2026-06-01", amount: { currency: "EUR", minor: "1" } }],
        },
      }),
    /currency/,
  );
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: {
          ...request().scenario,
          contributions: [
            { id: "c", date: "2026-06-01", amount: { currency: "USD", minor: "-0" } },
          ],
        },
      }),
    /canonical signed/,
  );
  assert.throws(
    () => parseSaveMortgageAssetScenarioRequest({ ...request(), expectedRevision: -1 }),
    /non-negative/,
  );
});

test("allows empty selections and contributions but rejects a horizon over 100 years", () => {
  const parsed = parseSaveMortgageAssetScenarioRequest({
    ...request(),
    scenario: { ...request().scenario, selectedLots: [], contributions: [] },
  });
  assert.deepEqual(parsed.scenario.selectedLots, []);
  assert.throws(
    () =>
      parseSaveMortgageAssetScenarioRequest({
        ...request(),
        scenario: { ...request().scenario, endsOn: "2127-01-02" },
      }),
    /100 years/,
  );
});
