import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidTaxAssumptionsRequestError,
  parseSaveTaxAssumptionsRequest,
} from "../src/tax-assumptions.ts";

function request() {
  return {
    householdId: "household-a",
    requestId: "tax-assumptions-1",
    expectedRevision: 0,
    assumptions: {
      id: "assumptions-1",
      effectiveFrom: "2026-01-01",
      effectiveThrough: "2026-12-31",
      status: "approved",
      assetTaxProfile: "taxable-security",
      accountIds: ["account-1"],
      sourceEvidence: [
        {
          id: "evidence-1",
          title: "Primary rule",
          url: "https://example.com/rule",
          retrievedOn: "2026-01-02",
          effectiveFrom: "2025-01-01",
          effectiveThrough: "2027-01-01",
        },
      ],
      components: [
        {
          id: "federal",
          jurisdiction: "US",
          treatment: "supported",
          sourceEvidenceId: "evidence-1",
          shortTermRateBps: 2200,
          longTermRateBps: 1500,
        },
      ],
    },
  } as const;
}

test("parses a sourced approved assumption set and preserves exact values", () => {
  assert.deepEqual(parseSaveTaxAssumptionsRequest(request()), request());
});

test("accepts unknown components without rates or evidence and open-ended intervals", () => {
  const value = request();
  const assumptions = {
    ...value.assumptions,
    status: "draft" as const,
    effectiveThrough: null,
    sourceEvidence: [],
    components: [
      {
        id: "state",
        jurisdiction: "US-MI",
        treatment: "unknown" as const,
        sourceEvidenceId: null,
        shortTermRateBps: null,
        longTermRateBps: null,
      },
    ],
  };
  assert.deepEqual(
    parseSaveTaxAssumptionsRequest({ ...value, assumptions }).assumptions,
    assumptions,
  );
});

test("enforces rates, cross references, uniqueness, and approved evidence coverage", () => {
  const value = request();
  const invalid = [
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        components: [
          { ...value.assumptions.components[0], shortTermRateBps: 10001 },
        ],
      },
    },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        components: [
          { ...value.assumptions.components[0], sourceEvidenceId: "missing" },
        ],
      },
    },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        components: [
          value.assumptions.components[0],
          value.assumptions.components[0],
        ],
      },
    },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        sourceEvidence: [
          {
            ...value.assumptions.sourceEvidence[0],
            effectiveFrom: "2026-02-01",
          },
        ],
      },
    },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        components: [
          {
            ...value.assumptions.components[0],
            treatment: "unknown",
            sourceEvidenceId: null,
            shortTermRateBps: 1,
            longTermRateBps: null,
          },
        ],
      },
    },
  ];
  for (const candidate of invalid)
    assert.throws(
      () => parseSaveTaxAssumptionsRequest(candidate),
      InvalidTaxAssumptionsRequestError,
    );
});

test("requires open-ended evidence for an open-ended approved policy", () => {
  const value = request();
  const openPolicy = { ...value.assumptions, effectiveThrough: null };
  assert.throws(
    () => parseSaveTaxAssumptionsRequest({ ...value, assumptions: openPolicy }),
    InvalidTaxAssumptionsRequestError,
  );
  const openEvidence = {
    ...value.assumptions.sourceEvidence[0],
    effectiveThrough: null,
  };
  assert.deepEqual(
    parseSaveTaxAssumptionsRequest({
      ...value,
      assumptions: { ...openPolicy, sourceEvidence: [openEvidence] },
    }).assumptions.effectiveThrough,
    null,
  );
});

test("rejects malformed dates, reversed intervals, unsafe prototypes, credentials, and extra keys", () => {
  const value = request();
  const inherited = Object.create({ householdId: value.householdId }) as Record<
    string,
    unknown
  >;
  Object.assign(inherited, value);
  for (const candidate of [
    {
      ...value,
      assumptions: { ...value.assumptions, effectiveFrom: "2026-02-30" },
    },
    {
      ...value,
      assumptions: { ...value.assumptions, effectiveThrough: "2025-12-31" },
    },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        sourceEvidence: [
          {
            ...value.assumptions.sourceEvidence[0],
            url: "https://user:pass@example.com/rule",
          },
        ],
      },
    },
    { ...value, assumptions: { ...value.assumptions, extra: true } },
    inherited,
  ])
    assert.throws(
      () => parseSaveTaxAssumptionsRequest(candidate),
      InvalidTaxAssumptionsRequestError,
    );
});

test("enforces bounded nonempty accounts/components and collection limits", () => {
  const value = request();
  const tooMany = Array.from({ length: 101 }, (_, index) => `account-${index}`);
  for (const candidate of [
    { ...value, assumptions: { ...value.assumptions, accountIds: [] } },
    {
      ...value,
      assumptions: {
        ...value.assumptions,
        accountIds: ["account-1", "account-1"],
      },
    },
    { ...value, assumptions: { ...value.assumptions, accountIds: tooMany } },
    { ...value, assumptions: { ...value.assumptions, components: [] } },
  ])
    assert.throws(
      () => parseSaveTaxAssumptionsRequest(candidate),
      InvalidTaxAssumptionsRequestError,
    );

  const sparseAccounts = [] as unknown as string[];
  sparseAccounts.length = 1;
  assert.throws(
    () =>
      parseSaveTaxAssumptionsRequest({
        ...value,
        assumptions: { ...value.assumptions, accountIds: sparseAccounts },
      }),
    InvalidTaxAssumptionsRequestError,
  );
});
