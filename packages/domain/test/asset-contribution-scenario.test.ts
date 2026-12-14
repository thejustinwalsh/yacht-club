import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateAssetContributionScenario,
  InvalidAssetContributionScenarioError,
  type AssetContributionEvent,
} from "../src/asset-contribution-scenario.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const event = (id: string, date: string, minor: string): AssetContributionEvent => ({
  id,
  date,
  amount: usd(minor),
});

test("applies same-day deposits and withdrawals through exact samples", () => {
  const result = calculateAssetContributionScenario({
    scenarioId: "baseline-contributions",
    startsOn: "2030-01-01",
    openingAfterTaxAssets: usd("1000"),
    events: [event("withdrawal", "2030-01-03", "-200"), event("deposit", "2030-01-03", "500")],
    sampleDates: ["2030-01-01", "2030-01-03", "2030-01-04"],
  });
  assert.deepEqual(
    result.samples.map((sample) => sample.afterTaxAssets),
    [usd("1000"), usd("1300"), usd("1300")],
  );
  assert.deepEqual(result.samples[0]?.appliedEventIds, []);
  assert.deepEqual(result.samples[1]?.appliedEventIds, ["deposit", "withdrawal"]);
});

test("handles huge exact values without mutating input events", () => {
  const events = [event("later", "2031-01-01", "9007199254740993000")];
  const before = structuredClone(events);
  const result = calculateAssetContributionScenario({
    scenarioId: "large",
    startsOn: "2030-01-01",
    openingAfterTaxAssets: usd("9007199254740992000"),
    events,
    sampleDates: ["2030-01-01", "2031-01-01"],
  });
  assert.deepEqual(events, before);
  assert.deepEqual(result.samples[1]?.afterTaxAssets, usd("18014398509481985000"));
});

test("nets same-day events before checking the balance", () => {
  const result = calculateAssetContributionScenario({
    scenarioId: "same-day",
    startsOn: "2030-01-01",
    openingAfterTaxAssets: usd("0"),
    events: [event("z", "2030-01-02", "-100"), event("a", "2030-01-02", "100")],
    sampleDates: ["2030-01-02"],
  });
  assert.deepEqual(result.samples[0]?.afterTaxAssets, usd("0"));
  assert.deepEqual(result.samples[0]?.appliedEventIds, ["a", "z"]);
});

test("rejects invalid dates, duplicate IDs, negative results, currencies, and ordering", () => {
  const base = {
    scenarioId: "invalid",
    startsOn: "2030-01-01",
    openingAfterTaxAssets: usd("100"),
    events: [],
    sampleDates: ["2030-01-01"],
  } as const;
  assert.throws(
    () =>
      calculateAssetContributionScenario({
        ...base,
        events: [event("same", "2030-01-01", "1"), event("same", "2030-01-02", "1")],
      }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () =>
      calculateAssetContributionScenario({ ...base, events: [event("bad", "2029-12-31", "1")] }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () =>
      calculateAssetContributionScenario({
        ...base,
        events: [event("overdraw", "2030-01-01", "-101")],
      }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () =>
      calculateAssetContributionScenario({
        ...base,
        events: [{ ...event("eur", "2030-01-01", "1"), amount: { currency: "EUR", minor: "1" } }],
      }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () =>
      calculateAssetContributionScenario({ ...base, sampleDates: ["2030-01-02", "2030-01-01"] }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () => calculateAssetContributionScenario({ ...base, sampleDates: ["2029-12-31"] }),
    InvalidAssetContributionScenarioError,
  );
  assert.throws(
    () =>
      calculateAssetContributionScenario({
        ...base,
        events: [event("later", "2030-01-02", "1")],
      }),
    InvalidAssetContributionScenarioError,
  );
});
