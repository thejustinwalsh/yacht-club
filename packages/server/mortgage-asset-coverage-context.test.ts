import assert from "node:assert/strict";
import test from "node:test";
import { prepareMortgageAssetCoverage } from "./mortgage-asset-coverage-context.ts";

function fixture(): Parameters<typeof prepareMortgageAssetCoverage>[0] {
  const actor = { issuer: "https://synthetic.test", subject: "owner" };
  const stamp = { createdAt: "2028-06-01T12:00:00Z", createdBy: actor };
  const usd = (minor: string) => ({ currency: "USD", minor });
  return {
    householdId: "home",
    evaluatedAt: "2028-06-01T12:01:00Z",
    maxQuoteAgeSeconds: 3600,
    scenario: {
      id: "bridge",
      name: "Bridge",
      mortgageId: "mortgage",
      statementRevision: 1,
      termsRevision: 1,
      startsOn: "2028-06-01",
      endsOn: "2029-06-01",
      extraMonthlyPrincipal: usd("0"),
      contributions: [],
      selectedLots: [
        {
          lotId: "lot",
          quoteId: "quote",
          metadataRevision: 2,
          fees: usd("100"),
          taxAssumptionId: "tax",
          taxAssumptionRevision: 1,
        },
      ],
    },
    book: {
      rules: [],
      lots: [
        {
          ...stamp,
          lot: {
            id: "lot",
            assetId: "asset",
            acquiredOn: "2027-01-01",
            quantity: { atoms: "10", scale: 0 },
            costBasis: usd("10000"),
          },
        },
      ],
      quotes: [
        {
          ...stamp,
          id: "quote",
          quote: {
            assetId: "asset",
            unitPrice: { currency: "USD", minorAtoms: "1500", scale: 0 },
            observedAt: stamp.createdAt,
            source: "synthetic",
            delayed: false,
          },
        },
      ],
    },
    metadata: [
      {
        ...stamp,
        revision: 2,
        metadata: {
          lotId: "lot",
          accountId: "brokerage",
          assetTaxProfile: "taxable-security",
          adjustedCostBasis: usd("12000"),
          source: "synthetic",
          holdingPeriodEvidence: {
            eligibleLongTermOn: "2028-01-02",
            policyId: "tax",
            policyRevision: 1,
            sourceEvidenceId: "rule",
          },
        },
      },
    ],
    assumptions: [
      {
        householdId: "home",
        revision: 1,
        recordedAt: stamp.createdAt,
        recordedBy: actor,
        assumptions: {
          id: "tax",
          status: "approved",
          effectiveFrom: "2028-01-01",
          effectiveThrough: null,
          assetTaxProfile: "taxable-security",
          accountIds: ["brokerage"],
          sourceEvidence: [
            {
              id: "rule",
              title: "Synthetic rule",
              url: "https://example.com/tax",
              retrievedOn: "2028-01-01",
              effectiveFrom: "2028-01-01",
              effectiveThrough: null,
            },
          ],
          components: [
            {
              id: "federal",
              jurisdiction: "US",
              treatment: "supported",
              sourceEvidenceId: "rule",
              shortTermRateBps: 1000,
              longTermRateBps: 500,
            },
          ],
        },
      },
    ],
  };
}

test("uses pinned adjusted basis and holding evidence for exact after-tax coverage", () => {
  const result = prepareMortgageAssetCoverage(fixture());
  assert.equal(result.status, "evaluated");
  if (result.status !== "evaluated") return;
  assert.equal(result.coverage.kind, "estimated");
  if (result.coverage.kind !== "estimated") return;
  assert.equal(result.coverage.netProceeds.minor, "14755");
  assert.equal(result.coverage.totalTax.minor, "145");
});

test("never substitutes current metadata or another household's assumption", () => {
  const input = fixture();
  assert.deepEqual(
    prepareMortgageAssetCoverage({ ...input, metadata: [{ ...input.metadata[0]!, revision: 3 }] }),
    { status: "unavailable", reasons: ["pinned-metadata-unavailable"] },
  );
  const result = prepareMortgageAssetCoverage({
    ...input,
    assumptions: [{ ...input.assumptions[0]!, householdId: "foreign" }],
  });
  assert.equal(result.status, "evaluated");
  if (result.status === "evaluated") assert.equal(result.coverage.kind, "blocked");
});

test("empty selection, stale quotes and unknown holding evidence never become zero-tax coverage", () => {
  const input = fixture();
  assert.equal(
    prepareMortgageAssetCoverage({ ...input, scenario: { ...input.scenario, selectedLots: [] } })
      .status,
    "unavailable",
  );
  for (const overrides of [
    { evaluatedAt: "2028-06-02T12:00:00Z" },
    {
      metadata: [
        {
          ...input.metadata[0]!,
          metadata: { ...input.metadata[0]!.metadata, holdingPeriodEvidence: null },
        },
      ],
    },
  ]) {
    const result = prepareMortgageAssetCoverage({ ...input, ...overrides });
    assert.equal(result.status, "evaluated");
    if (result.status === "evaluated") assert.equal(result.coverage.kind, "blocked");
  }
});
