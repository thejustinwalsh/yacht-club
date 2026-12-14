import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeChargeCategoryBatchOutput,
  decodeChargeCategoryModelOutput,
  normalizeChargeMerchant,
  resolveChargeCategoryMatch,
} from "../src/charge-categories.ts";

const categories = ["food", "transport", "home"];

test("model decoder accepts only an allowed category identifier", () => {
  assert.deepEqual(decodeChargeCategoryModelOutput('{"categoryId":"food"}', categories), {
    categoryId: "food",
  });
  for (const value of [
    '{"categoryId":"unknown"}',
    '{"categoryId":"food","kind":"paycheck"}',
    '{"categoryId":"food","amount":"100"}',
    '{"categoryId":null,"reason":"unsure"}',
    "not json",
  ]) {
    assert.throws(() => decodeChargeCategoryModelOutput(value, categories));
  }
  assert.deepEqual(decodeChargeCategoryModelOutput('{"categoryId":null}', categories), {
    categoryId: null,
  });
});

test("bounded batch decoder binds every answer to the exact source revision", () => {
  const sources = [
    { sourceId: "purchase-1", sourceRevision: 2 },
    { sourceId: "purchase-2", sourceRevision: 1 },
  ];
  assert.deepEqual(
    decodeChargeCategoryBatchOutput(
      [
        { sourceId: "purchase-2", sourceRevision: 1, categoryId: null },
        { sourceId: "purchase-1", sourceRevision: 2, categoryId: "food" },
      ],
      sources,
      categories,
    ),
    [
      { sourceId: "purchase-2", sourceRevision: 1, categoryId: null },
      { sourceId: "purchase-1", sourceRevision: 2, categoryId: "food" },
    ],
  );
  assert.throws(() =>
    decodeChargeCategoryBatchOutput(
      [{ sourceId: "purchase-1", sourceRevision: 1, categoryId: "food" }],
      sources,
      categories,
    ),
  );
});

test("merchant normalization is exact and strips provider punctuation and accents", () => {
  assert.equal(normalizeChargeMerchant("  CAFÉ*Market #041  "), "cafe market 041");
});

test("matching combines explicit rules and confirmed history, abstaining when evidence conflicts", () => {
  const base = {
    merchantKey: "Corner Store",
    allowedCategoryIds: categories,
  };
  assert.deepEqual(
    resolveChargeCategoryMatch({
      ...base,
      rules: [{ merchantKey: "corner-store", categoryId: "food" }],
      confirmedMatches: [{ merchantKey: "CORNER STORE", categoryId: "food" }],
    }),
    { kind: "matched", categoryId: "food", sources: ["merchant-rule", "confirmed-merchant"] },
  );
  assert.deepEqual(
    resolveChargeCategoryMatch({
      ...base,
      rules: [{ merchantKey: "corner store", categoryId: "food" }],
      confirmedMatches: [{ merchantKey: "corner store", categoryId: "home" }],
    }),
    { kind: "abstain", reason: "conflict" },
  );
  assert.deepEqual(
    resolveChargeCategoryMatch({
      ...base,
      rules: [],
      confirmedMatches: [
        { merchantKey: "corner store", categoryId: "food" },
        { merchantKey: "corner store", categoryId: "home" },
      ],
    }),
    { kind: "abstain", reason: "ambiguous" },
  );
});
