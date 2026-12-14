import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import { createInvestmentService, InvestmentAuthorizationError } from "./investment-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const now = "2028-03-01T12:01:00Z";
const preparedCandidates = [
  {
    sourceKey: "goal-growth",
    basis: "Cost basis multiple",
    source: "Prepared household plan: sell rules",
    triggers: [
      { kind: "cost-basis-multiple", multipleBasisPoints: 12_500, saleBasisPoints: 1_000 },
    ],
    retainedBasisPoints: 9_000,
    salePercentageScope: null,
    unresolved: [],
  },
] as const;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-investment-service-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.createHousehold({ id: "household-b", name: "B" });
  storage.bootstrapMembership({
    householdId: "household-a",
    ...owner,
    role: "owner",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-b",
    issuer,
    subject: "other",
    role: "owner",
    actor: { issuer, subject: "other" },
  });
  const service = createInvestmentService({
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        if (token === "other") return { issuer, subject: "other" };
        throw new Error("unverified");
      },
    },
    store: storage,
    clock: () => now,
    maxQuoteAgeSeconds: 60,
  });
  return { directory, storage, service };
}

const lotInput = {
  householdId: "household-a",
  requestId: "lot-write-1",
  lot: {
    id: "lot-1",
    assetId: "asset-1",
    acquiredOn: "2028-02-29",
    quantity: { atoms: "125", scale: 2 },
    costBasis: { currency: "USD", minor: "100" },
  },
};

const taxMetadataInput = {
  householdId: "household-a",
  requestId: "tax-metadata-1",
  expectedRevision: 0,
  metadata: {
    lotId: "lot-1",
    accountId: "account-1",
    assetTaxProfile: "taxable-security" as const,
    adjustedCostBasis: { currency: "USD", minor: "100" },
    source: "Manual tax record",
    holdingPeriodEvidence: null,
  },
};

test("authorized investment writes derive the actor and return deterministic, non-executing evaluations", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "quote-write-1",
        id: "quote-1",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
          observedAt: "2028-03-01T12:00:00Z",
          source: "synthetic-market-feed",
          delayed: false,
        },
      },
    });
    const snapshot = await service.saveRule({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "rule-write-1",
        expectedRevision: 0,
        rule: {
          id: "rule-1",
          lotId: "lot-1",
          kind: "price-above",
          threshold: { currency: "USD", minorAtoms: "2", scale: 0 },
          sellFractionBps: 5_000,
        },
      },
    });
    assert.equal(snapshot.evaluatedAt, now);
    assert.equal(snapshot.maxQuoteAgeSeconds, 60);
    assert.deepEqual(snapshot.lotSummaries[0]?.summary.currentMarketValue, {
      currency: "USD",
      minor: "2",
    });
    assert.equal(snapshot.ruleEvaluations[0]?.evaluation.status, "met");
    assert.deepEqual(snapshot.ruleEvaluations[0]?.evaluation.proposal?.grossProceeds, {
      currency: "USD",
      minor: "1",
    });
    assert.equal(snapshot.ruleEvaluations[0]?.evaluation.proposal?.taxEstimate, null);
    assert.deepEqual(snapshot.book.lots[0]?.createdBy, owner);
    assert.deepEqual(snapshot.book.rules[0]?.updatedBy, owner);
    assert.deepEqual(snapshot.decisions, []);
    assert.equal(snapshot.ruleEvaluations[0]?.saleEconomics?.allocatedBasis, null);
    assert.equal(snapshot.ruleEvaluations[0]?.saleEconomics?.proceedsAfterFees, null);
    assert.equal(snapshot.ruleEvaluations[0]?.basisEvidence, null);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Alpaca IEX observations use their disclosed one-hour freshness throughout UI reevaluation", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({ accessToken: "owner", householdId: "household-a", input: lotInput });
    const snapshot = await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "quote-iex-freshness",
        id: "quote-iex-freshness",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "20000", scale: 2 },
          observedAt: "2028-03-01T11:40:00Z",
          source: "Alpaca IEX",
          delayed: true,
        },
      },
    });
    const withRule = await service.saveRule({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "rule-iex-freshness",
        expectedRevision: 0,
        rule: {
          id: "rule-iex-freshness",
          lotId: "lot-1",
          kind: "price-above",
          threshold: { currency: "USD", minorAtoms: "1", scale: 0 },
          sellFractionBps: 5_000,
        },
      },
    });
    assert.equal(snapshot.lotSummaries[0]?.quoteMaxAgeSeconds, 3600);
    assert.equal(snapshot.lotSummaries[0]?.summary.freshness, "fresh");
    assert.equal(withRule.ruleEvaluations[0]?.quoteMaxAgeSeconds, 3600);
    assert.equal(withRule.ruleEvaluations[0]?.evaluation.status, "met");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("investment service authorizes every read/write, rejects household mismatch, and preserves parse failures", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    const readerBook = await service.getBook({
      accessToken: "reader",
      householdId: "household-a",
    });
    assert.equal(readerBook.role, "read-only");
    await assert.rejects(
      service.appendQuote({
        accessToken: "reader",
        householdId: "household-a",
        input: {
          householdId: "household-a",
          requestId: "reader-quote",
          id: "quote-reader",
          quote: {
            assetId: "asset-1",
            unitPrice: { currency: "USD", minorAtoms: "1", scale: 0 },
            observedAt: "2028-03-01T12:00:00Z",
            source: "synthetic",
            delayed: false,
          },
        },
      }),
      InvestmentAuthorizationError,
    );
    await assert.rejects(
      service.saveLot({
        accessToken: "owner",
        householdId: "household-a",
        input: {
          ...lotInput,
          householdId: "household-b",
          requestId: "wrong-household",
        },
      }),
      InvestmentAuthorizationError,
    );
    await assert.rejects(
      service.saveLot({
        accessToken: "owner",
        householdId: "household-a",
        input: { ...lotInput, requestId: "injected", actor: owner },
      }),
      /investment lot request\.actor is not allowed/,
    );
    await assert.rejects(
      service.getBook({ accessToken: "owner", householdId: "household-b" }),
      InvestmentAuthorizationError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("prepared investment rule review is owner-only, persisted, and discarded only by explicit null", async () => {
  const { directory, storage, service } = fixture();
  try {
    const initialReader = await service.getBook({
      accessToken: "reader",
      householdId: "household-a",
    });
    assert.equal(initialReader.pendingRuleReview, null);
    const staged = await service.stageRuleReview({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "rule-review-1",
        expectedStageId: null,
        candidates: preparedCandidates,
      },
    });
    assert.equal(staged.pendingRuleReview?.candidates[0]?.sourceKey, "goal-growth");
    assert.equal(staged.book.rules.length, 0, "staging intent must not activate a sell rule");
    assert.equal(
      (await service.getBook({ accessToken: "reader", householdId: "household-a" }))
        .pendingRuleReview,
      null,
    );
    assert.equal(
      (await service.getBook({ accessToken: "owner", householdId: "household-a" }))
        .pendingRuleReview?.id,
      staged.pendingRuleReview?.id,
    );
    await assert.rejects(
      service.stageRuleReview({
        accessToken: "reader",
        householdId: "household-a",
        input: {
          householdId: "household-a",
          requestId: "reader-review",
          expectedStageId: staged.pendingRuleReview!.id,
          candidates: null,
        },
      }),
      InvestmentAuthorizationError,
    );
    const discarded = await service.stageRuleReview({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "rule-review-discard",
        expectedStageId: staged.pendingRuleReview!.id,
        candidates: null,
      },
    });
    assert.equal(discarded.pendingRuleReview, null);
    assert.equal(storage.getPendingInvestmentRuleReview("household-a"), null);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("tax-lot metadata writes are household-scoped, authorized, and returned as revisioned evidence", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    storage.forHousehold("household-a").createAccount({
      id: "account-1",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
    const saved = await service.saveTaxLotMetadata({
      accessToken: "owner",
      householdId: "household-a",
      input: taxMetadataInput,
    });
    assert.equal(saved.book.taxLotMetadata.length, 1);
    assert.equal(saved.book.taxLotMetadata[0]?.revision, 1);
    assert.equal(saved.book.taxLotMetadata[0]?.metadata.holdingPeriodEvidence, null);
    assert.deepEqual(saved.book.taxLotMetadata[0]?.createdBy, owner);
    storage.appendInvestmentQuote({
      householdId: "household-a",
      id: "basis-quote",
      actor: owner,
      quote: {
        assetId: "asset-1",
        unitPrice: { currency: "USD", minorAtoms: "200", scale: 0 },
        observedAt: now,
        source: "Synthetic",
        delayed: true,
      },
    });
    storage.saveSellRule({
      householdId: "household-a",
      actor: owner,
      expectedRevision: 0,
      rule: {
        id: "basis-rule",
        lotId: "lot-1",
        kind: "price-above",
        threshold: { currency: "USD", minorAtoms: "100", scale: 0 },
        sellFractionBps: 2500,
      },
    });
    const first = await service.getBook({ accessToken: "owner", householdId: "household-a" });
    assert.deepEqual(first.ruleEvaluations[0]?.saleEconomics?.allocatedBasis, {
      currency: "USD",
      minor: "25",
    });
    const changed = await service.saveTaxLotMetadata({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        ...taxMetadataInput,
        requestId: "basis-update",
        expectedRevision: 1,
        metadata: {
          ...taxMetadataInput.metadata,
          adjustedCostBasis: { currency: "USD", minor: "200" },
        },
      },
    });
    assert.deepEqual(changed.ruleEvaluations[0]?.saleEconomics?.allocatedBasis, {
      currency: "USD",
      minor: "50",
    });
    assert.deepEqual(changed.ruleEvaluations[0]?.saleEconomics?.remainingBasis, {
      currency: "USD",
      minor: "150",
    });
    assert.equal(changed.ruleEvaluations[0]?.basisEvidence?.revision, 2);
    assert.equal(changed.ruleEvaluations[0]?.saleEconomics?.gainAfterFees, null);
    assert.equal(changed.ruleEvaluations[0]?.evaluation.proposal?.netProceeds, null);
    assert.deepEqual(changed.book.lots[0]?.lot.costBasis, lotInput.lot.costBasis);

    await assert.rejects(
      service.saveTaxLotMetadata({
        accessToken: "reader",
        householdId: "household-a",
        input: { ...taxMetadataInput, requestId: "tax-reader" },
      }),
      InvestmentAuthorizationError,
    );
    await assert.rejects(
      service.saveTaxLotMetadata({
        accessToken: "owner",
        householdId: "household-a",
        input: { ...taxMetadataInput, requestId: "tax-injected", actor: owner },
      }),
      /tax-lot metadata request\.actor is not allowed/,
    );
    await assert.rejects(
      service.saveTaxLotMetadata({
        accessToken: "owner",
        householdId: "household-a",
        input: {
          ...taxMetadataInput,
          householdId: "household-b",
          requestId: "tax-other-household",
        },
      }),
      InvestmentAuthorizationError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("investment decisions store server-derived evidence and appear in later authorized reads", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "decision-quote",
        id: "decision-quote",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
          observedAt: "2028-03-01T12:00:00Z",
          source: "synthetic-market-feed",
          delayed: false,
        },
      },
    });
    await service.saveRule({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "decision-rule",
        expectedRevision: 0,
        rule: {
          id: "decision-rule",
          lotId: "lot-1",
          kind: "price-above",
          threshold: { currency: "USD", minorAtoms: "2", scale: 0 },
          sellFractionBps: 5_000,
        },
      },
    });

    const recorded = await service.recordDecision({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "decision-write",
        id: "decision-1",
        ruleId: "decision-rule",
        expectedRuleRevision: 1,
        quoteId: "decision-quote",
        choice: "consider-sale",
        note: "Review the proposed partial sale.",
      },
    });
    assert.equal(recorded.decisions.length, 1);
    assert.equal(recorded.decisions[0]?.recordedBy.subject, "owner");
    assert.equal(recorded.decisions[0]?.decision.recordedAt, now);
    assert.equal(recorded.decisions[0]?.decision.maxQuoteAgeSeconds, 60);
    assert.equal(recorded.decisions[0]?.decision.evaluation.status, "met");
    assert.equal(recorded.decisions[0]?.decision.evaluation.proposal?.quantity.atoms, "625");

    const readerBook = await service.getBook({
      accessToken: "reader",
      householdId: "household-a",
    });
    assert.equal(readerBook.decisions.length, 1);
    assert.equal(readerBook.decisions[0]?.decision.id, "decision-1");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("investment decision requests reject client evidence and read-only writes", async () => {
  const { directory, storage, service } = fixture();
  try {
    const baseInput = {
      householdId: "household-a",
      requestId: "decision-invalid",
      id: "decision-invalid",
      ruleId: "rule-1",
      expectedRuleRevision: 1,
      quoteId: null,
      choice: "keep" as const,
      note: "Wait for a usable quote.",
    };
    await assert.rejects(
      service.recordDecision({
        accessToken: "reader",
        householdId: "household-a",
        input: baseInput,
      }),
      InvestmentAuthorizationError,
    );
    await assert.rejects(
      service.recordDecision({
        accessToken: "owner",
        householdId: "household-a",
        input: {
          ...baseInput,
          recordedAt: "2000-01-01T00:00:00Z",
          evaluation: {},
        },
      }),
      /investment decision request\.recordedAt is not allowed/,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("authorized holding-period evidence survives the investment read model with its revision", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    storage.forHousehold("household-a").createAccount({
      id: "account-1",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
    const evidence = {
      eligibleLongTermOn: "2028-03-01",
      policyId: "tax-policy",
      policyRevision: 2,
      sourceEvidenceId: "irs-publication",
    } as const;
    const saved = await service.saveTaxLotMetadata({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        ...taxMetadataInput,
        requestId: "tax-evidence-1",
        metadata: { ...taxMetadataInput.metadata, holdingPeriodEvidence: evidence },
      },
    });
    assert.deepEqual(saved.book.taxLotMetadata[0]?.metadata.holdingPeriodEvidence, evidence);
    assert.equal(saved.book.taxLotMetadata[0]?.revision, 1);

    const reloaded = await service.getBook({
      accessToken: "owner",
      householdId: "household-a",
    });
    assert.deepEqual(reloaded.book.taxLotMetadata[0]?.metadata.holdingPeriodEvidence, evidence);
    assert.equal(reloaded.book.taxLotMetadata[0]?.revision, 1);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("read exposes a stale observation as evidence but not a current value", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    const snapshot = await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "quote-stale",
        id: "quote-stale",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
          observedAt: "2028-03-01T11:59:00Z",
          source: "synthetic-market-feed",
          delayed: true,
        },
      },
    });
    assert.equal(snapshot.lotSummaries[0]?.summary.freshness, "stale");
    assert.deepEqual(snapshot.lotSummaries[0]?.summary.observedMarketValue, {
      currency: "USD",
      minor: "2",
    });
    assert.equal(snapshot.lotSummaries[0]?.summary.currentMarketValue, null);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("future observations fail before persistence, while legacy future rows remain raw evidence only", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    await assert.rejects(
      service.appendQuote({
        accessToken: "owner",
        householdId: "household-a",
        input: {
          householdId: "household-a",
          requestId: "quote-future",
          id: "quote-future",
          quote: {
            assetId: "asset-1",
            unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
            observedAt: "2028-03-01T12:01:01Z",
            source: "synthetic-market-feed",
            delayed: false,
          },
        },
      }),
      /future quote observation/,
    );
    assert.equal(storage.getInvestmentBook("household-a").quotes.length, 0);

    storage.appendInvestmentQuote({
      householdId: "household-a",
      requestId: "legacy-future",
      id: "legacy-future",
      actor: owner,
      quote: {
        assetId: "asset-1",
        unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
        observedAt: "2028-03-01T12:01:01Z",
        source: "synthetic-market-feed",
        delayed: false,
      },
    });
    const snapshot = await service.getBook({
      accessToken: "owner",
      householdId: "household-a",
    });
    assert.equal(snapshot.book.quotes.length, 1);
    assert.equal(snapshot.lotSummaries[0]?.quoteId, null);
    assert.equal(snapshot.lotSummaries[0]?.summary.freshness, "unavailable");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("newest quote selection compares instants rather than RFC 3339 string shapes", async () => {
  const { directory, storage, service } = fixture();
  try {
    await service.saveLot({
      accessToken: "owner",
      householdId: "household-a",
      input: lotInput,
    });
    await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "quote-fraction",
        id: "quote-fraction",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "100", scale: 2 },
          observedAt: "2028-03-01T12:00:00.900Z",
          source: "synthetic-market-feed",
          delayed: false,
        },
      },
    });
    const snapshot = await service.appendQuote({
      accessToken: "owner",
      householdId: "household-a",
      input: {
        householdId: "household-a",
        requestId: "quote-offset",
        id: "quote-offset",
        quote: {
          assetId: "asset-1",
          unitPrice: { currency: "USD", minorAtoms: "300", scale: 2 },
          observedAt: "2028-03-01T11:00:01-01:00",
          source: "synthetic-market-feed",
          delayed: false,
        },
      },
    });
    assert.equal(snapshot.lotSummaries[0]?.quoteId, "quote-offset");
    assert.deepEqual(snapshot.lotSummaries[0]?.summary.currentMarketValue, {
      currency: "USD",
      minor: "3",
    });
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
