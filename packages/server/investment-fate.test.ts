import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../storage/index.ts";
import { createInvestmentService } from "./investment-service.ts";
import { createInvestmentFateApi } from "./investment-fate.ts";
import { AccessTokenVerificationError } from "./access.ts";

test("investment Fate boundary persists exact evidence, enforces roles, rejects injected authority and conflicts", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-investment-fate-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  const owner = { issuer: "https://access.example.test", subject: "owner" };
  try {
    storage.createHousehold({ id: "home", name: "Synthetic" });
    storage.createHousehold({ id: "other-home", name: "Other synthetic" });
    for (const [subject, role] of [
      ["owner", "owner"],
      ["reader", "read-only"],
    ] as const)
      storage.bootstrapMembership({
        householdId: "home",
        issuer: owner.issuer,
        subject,
        role,
        actor: owner,
      });
    storage.forHousehold("home").createAccount({
      id: "account-a",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
    storage.forHousehold("home").createAccount({
      id: "account-eur",
      name: "Synthetic foreign-currency brokerage",
      kind: "investment",
      currency: "EUR",
      actor: owner,
    });
    storage.forHousehold("other-home").createAccount({
      id: "account-foreign",
      name: "Other household brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
    const service = createInvestmentService({
      store: storage,
      clock: () => "2028-03-01T12:00:00Z",
      verifier: {
        async authenticate(token) {
          if (!["owner", "reader", "outsider"].includes(token))
            throw new AccessTokenVerificationError("Invalid");
          return { ...owner, subject: token };
        },
      },
    });
    const { handler } = createInvestmentFateApi({
      service,
      accessTokenFromRequest: (r) => r.headers.get("x-test") ?? "",
    });
    async function call(name: string, input: unknown, token = "owner", query = false) {
      const response = await handler(
        new Request("https://yacht.test/api/investments", {
          method: "POST",
          headers: { "content-type": "application/json", "x-test": token },
          body: JSON.stringify({
            version: 1,
            operations: [
              {
                id: "op",
                kind: query ? "query" : "mutation",
                name,
                select: [],
                ...(query ? { args: input } : { input }),
              },
            ],
          }),
        }),
      );
      const body = (await response.json()) as {
        results: Array<{ ok: boolean; error?: { code: string }; data?: any }>;
      };
      return body.results[0]!;
    }
    const input = {
      householdId: "home",
      requestId: "lot-create",
      lot: {
        id: "lot-a",
        assetId: "example-fund",
        acquiredOn: "2028-01-01",
        quantity: { atoms: "125", scale: 1 },
        costBasis: { currency: "USD", minor: "125000" },
      },
    };
    assert.equal((await call("investment.saveLot", input, "reader")).error?.code, "FORBIDDEN");
    assert.equal(
      (await call("investment.saveLot", { ...input, actor: owner })).error?.code,
      "VALIDATION_ERROR",
    );
    const saved = await call("investment.saveLot", input);
    assert.equal(saved.ok, true);
    assert.equal(saved.data.book.lots[0].lot.quantity.atoms, "125");
    assert.equal((await call("investment.saveLot", input)).data.book.lots.length, 1);
    const taxMetadata = {
      householdId: "home",
      requestId: "tax-lot-create",
      expectedRevision: 0,
      metadata: {
        lotId: "lot-a",
        accountId: "account-a",
        assetTaxProfile: "taxable-security",
        adjustedCostBasis: { currency: "USD", minor: "125000" },
        source: "Manual tax record",
        holdingPeriodEvidence: null,
      },
    };
    assert.equal(
      (await call("investment.saveTaxLotMetadata", taxMetadata, "reader")).error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await call("investment.saveTaxLotMetadata", {
          ...taxMetadata,
          requestId: "tax-lot-injected",
          actor: owner,
        })
      ).error?.code,
      "VALIDATION_ERROR",
    );
    const savedTaxMetadata = await call("investment.saveTaxLotMetadata", taxMetadata);
    assert.equal(savedTaxMetadata.ok, true);
    assert.equal(savedTaxMetadata.data.book.taxLotMetadata.length, 1);
    assert.equal(savedTaxMetadata.data.book.taxLotMetadata[0].revision, 1);
    assert.equal(
      (await call("investment.saveTaxLotMetadata", taxMetadata)).data.book.taxLotMetadata.length,
      1,
    );
    assert.equal(
      (
        await call("investment.saveTaxLotMetadata", {
          ...taxMetadata,
          requestId: "tax-lot-stale-revision",
          expectedRevision: 0,
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (
        await call("investment.saveTaxLotMetadata", {
          ...taxMetadata,
          requestId: "tax-lot-foreign-account",
          metadata: { ...taxMetadata.metadata, accountId: "account-foreign" },
        })
      ).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (
        await call("investment.saveTaxLotMetadata", {
          ...taxMetadata,
          requestId: "tax-lot-currency-mismatch",
          metadata: { ...taxMetadata.metadata, accountId: "account-eur" },
        })
      ).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (
        await call("investment.appendQuote", {
          householdId: "home",
          requestId: "future-quote",
          id: "future-quote",
          quote: {
            assetId: "example-fund",
            unitPrice: { currency: "USD", minorAtoms: "20000", scale: 0 },
            observedAt: "2028-03-02T12:00:00Z",
            source: "Manual observation",
            delayed: false,
          },
        })
      ).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(storage.getInvestmentBook("home").quotes.length, 0);
    assert.equal(
      (
        await call("investment.appendQuote", {
          householdId: "home",
          requestId: "quote-create",
          id: "quote-a",
          quote: {
            assetId: "example-fund",
            unitPrice: { currency: "USD", minorAtoms: "20000", scale: 0 },
            observedAt: "2028-03-01T11:59:00Z",
            source: "Manual observation",
            delayed: true,
          },
        })
      ).ok,
      true,
    );
    const rule = {
      id: "rule-a",
      lotId: "lot-a",
      kind: "cost-basis-multiple",
      multipleBps: 20000,
      sellFractionBps: 2500,
    };
    const ruled = await call("investment.saveRule", {
      householdId: "home",
      requestId: "rule-create",
      expectedRevision: 0,
      rule,
    });
    assert.equal(ruled.data.ruleEvaluations[0].evaluation.status, "met");
    assert.equal(ruled.data.ruleEvaluations[0].evaluation.proposal.grossProceeds.minor, "62500");
    assert.equal(ruled.data.ruleEvaluations[0].evaluation.proposal.netProceeds, null);
    const decisionRequest = {
      householdId: "home",
      requestId: "decision-save",
      id: "decision-a",
      ruleId: "rule-a",
      expectedRuleRevision: 1,
      quoteId: "quote-a",
      choice: "consider-sale",
      note: "Synthetic decision note",
    };
    assert.equal(
      (await call("investment.recordDecision", decisionRequest, "reader")).error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await call("investment.recordDecision", {
          ...decisionRequest,
          evaluation: { status: "met" },
        })
      ).error?.code,
      "VALIDATION_ERROR",
    );
    const decision = await call("investment.recordDecision", decisionRequest);
    assert.equal(decision.ok, true);
    assert.equal(decision.data.decisions[0].decision.evaluation.proposal.quantity.atoms, "3125");
    assert.equal(decision.data.decisions[0].decision.evaluation.proposal.quantity.scale, 3);
    assert.equal(
      (await call("investment.recordDecision", decisionRequest)).data.decisions.length,
      1,
    );
    assert.equal(
      (
        await call("investment.recordDecision", {
          ...decisionRequest,
          requestId: "decision-stale",
          id: "decision-stale",
          expectedRuleRevision: 2,
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (
        await call("investment.saveRule", {
          householdId: "home",
          requestId: "conflict",
          expectedRevision: 0,
          rule,
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    const ruleCandidates = [
      {
        sourceKey: "goal-core",
        basis: "Cost basis multiple",
        source: "Prepared household plan: sell rules",
        triggers: [
          { kind: "cost-basis-multiple", multipleBasisPoints: 15_000, saleBasisPoints: 2_000 },
        ],
        retainedBasisPoints: 8_000,
        salePercentageScope: null,
        unresolved: [],
      },
    ];
    const stagedRuleReview = await call("investment.stageRuleReview", {
      householdId: "home",
      requestId: "rule-review-stage",
      expectedStageId: null,
      candidates: ruleCandidates,
    });
    assert.equal(stagedRuleReview.ok, true);
    assert.equal(stagedRuleReview.data.pendingRuleReview.candidates[0].sourceKey, "goal-core");
    assert.equal(
      stagedRuleReview.data.book.rules.length,
      1,
      "prepared intent does not create an active sell rule",
    );
    assert.equal(
      (await call("investments", { householdId: "home" }, "reader", true)).data.pendingRuleReview,
      null,
    );
    assert.equal(
      (
        await call(
          "investment.stageRuleReview",
          {
            householdId: "home",
            requestId: "rule-review-reader",
            expectedStageId: stagedRuleReview.data.pendingRuleReview.id,
            candidates: null,
          },
          "reader",
        )
      ).error?.code,
      "FORBIDDEN",
    );
    const discardedRuleReview = await call("investment.stageRuleReview", {
      householdId: "home",
      requestId: "rule-review-discard",
      expectedStageId: stagedRuleReview.data.pendingRuleReview.id,
      candidates: null,
    });
    assert.equal(discardedRuleReview.data.pendingRuleReview, null);
    const readerInvestments = await call("investments", { householdId: "home" }, "reader", true);
    assert.equal(readerInvestments.data.role, "read-only");
    assert.equal(readerInvestments.data.book.taxLotMetadata.length, 1);
    assert.equal(readerInvestments.data.book.taxLotMetadata[0].metadata.lotId, "lot-a");
    assert.equal(
      (await call("investments", { householdId: "home" }, "outsider", true)).error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (await call("investments", { householdId: "home" }, "expired", true)).error?.code,
      "UNAUTHORIZED",
    );
    assert.equal(storage.getInvestmentBook("home").rules.length, 1);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
