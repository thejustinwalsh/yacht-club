import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidTaxLotMetadataRequestError,
  parseSaveTaxLotMetadataRequest,
} from "../src/tax-lot-metadata.ts";

function request() {
  return {
    householdId: "household-a",
    requestId: "tax-lot-metadata-1",
    expectedRevision: 0,
    metadata: {
      lotId: "lot-1",
      accountId: "account-1",
      assetTaxProfile: "taxable-security",
      adjustedCostBasis: { currency: "USD", minor: "125000" },
      source: "authorized manual record",
      holdingPeriodEvidence: {
        eligibleLongTermOn: "2028-02-29",
        policyId: "policy-1",
        policyRevision: 2,
        sourceEvidenceId: "source-1",
      },
    },
  } as const;
}

test("parses exact account-linked tax metadata with explicit holding-period evidence", () => {
  assert.deepEqual(parseSaveTaxLotMetadataRequest(request()), request());
  assert.equal(
    parseSaveTaxLotMetadataRequest({ ...request(), metadata: { ...request().metadata, holdingPeriodEvidence: null } }).metadata.holdingPeriodEvidence,
    null,
  );
});

test("rejects injected authority, rates, and unknown keys at every request level", () => {
  for (const candidate of [
    { ...request(), actor: { subject: "injected" } },
    { ...request(), metadata: { ...request().metadata, taxRate: "0" } },
    { ...request(), metadata: { ...request().metadata, adjustedCostBasis: { ...request().metadata.adjustedCostBasis, source: "injected" } } },
    { ...request(), metadata: { ...request().metadata, holdingPeriodEvidence: { ...request().metadata.holdingPeriodEvidence, rate: "0" } } },
  ]) {
    assert.throws(() => parseSaveTaxLotMetadataRequest(candidate), InvalidTaxLotMetadataRequestError);
  }
});

test("rejects unsupported profiles, invalid exact money, invalid calendar evidence, and revisions", () => {
  for (const candidate of [
    { ...request(), expectedRevision: -1 },
    { ...request(), expectedRevision: 1.5 },
    { ...request(), metadata: { ...request().metadata, assetTaxProfile: "fund" } },
    { ...request(), metadata: { ...request().metadata, adjustedCostBasis: { currency: "usd", minor: "125000" } } },
    { ...request(), metadata: { ...request().metadata, adjustedCostBasis: { currency: "USD", minor: "-1" } } },
    { ...request(), metadata: { ...request().metadata, adjustedCostBasis: { currency: "USD", minor: "001" } } },
    { ...request(), metadata: { ...request().metadata, adjustedCostBasis: { currency: "USD", minor: "1".repeat(31) } } },
    { ...request(), metadata: { ...request().metadata, holdingPeriodEvidence: { ...request().metadata.holdingPeriodEvidence, eligibleLongTermOn: "2027-02-29" } } },
    { ...request(), metadata: { ...request().metadata, holdingPeriodEvidence: { ...request().metadata.holdingPeriodEvidence, policyRevision: 0 } } },
  ]) {
    assert.throws(() => parseSaveTaxLotMetadataRequest(candidate), InvalidTaxLotMetadataRequestError);
  }
});

test("rejects unsafe prototypes and unbounded source strings", () => {
  const inherited = Object.create({ householdId: "household-a" }) as Record<string, unknown>;
  Object.assign(inherited, request());
  assert.throws(() => parseSaveTaxLotMetadataRequest(inherited), InvalidTaxLotMetadataRequestError);
  assert.throws(
    () => parseSaveTaxLotMetadataRequest({ ...request(), metadata: { ...request().metadata, source: "x".repeat(257) } }),
    InvalidTaxLotMetadataRequestError,
  );
});
