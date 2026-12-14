import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createPaycheckReviewFateApi } from "./paycheck-review-fate.ts";
import { createPaycheckReviewService } from "./paycheck-review-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });
const draft = (): SetupDraftDto => ({
  baseCurrency: known("USD"), householdTimeZone: known("America/Detroit"), asOfOn: known("2028-02-28"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([{ id: "salary", label: "Salary", schedule: { kind: "fortnightly", anchorOn: "2028-03-01" }, pay: { mode: "net", takeHome: known({ currency: "USD", minor: "250000" }) } }]),
  obligations: known([]), emptyObligationsAcknowledged: true,
});

async function call(handler: (request: Request) => Promise<Response>, operation: unknown, token = "owner") {
  const response = await handler(new Request("https://yacht-club.test/api/fate", {
    method: "POST", headers: { "content-type": "application/json", "x-access": token },
    body: JSON.stringify({ version: 1, operations: [operation] }),
  }));
  return (await response.json()) as { results: Array<{ ok: boolean; data?: unknown; error?: { code: string } }> };
}

test("native Fate paycheck review procedures scope the collection and refresh it after mutations", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-paycheck-fate-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.bootstrapMembership({ householdId: "household-a", ...owner, role: "owner", actor: owner });
    storage.bootstrapMembership({ householdId: "household-a", issuer, subject: "reader", role: "read-only", actor: owner });
    storage.forHousehold("household-a").createAccount({ id: "checking-a", name: "Checking", kind: "checking", currency: "USD" });
    const saved = storage.saveSetupDraft({ householdId: "household-a", expectedRevision: 0, draft: draft(), actor: owner });
    const plan = storage.completeSetup({ householdId: "household-a", expectedRevision: saved.revision, actor: owner });
    storage.importLedger({ householdId: "household-a", actor: owner, pairs: [], transactions: [{ sourceId: "paycheck:1", accountId: "checking-a", postedAt: "2028-03-01T12:00:00Z", amount: { currency: "USD", minor: "250000" }, status: "posted", classification: "paycheck" }] });
    const service = createPaycheckReviewService({
      store: storage,
      verifier: { async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        throw new AccessTokenVerificationError("invalid");
      } },
    });
    const { handler } = createPaycheckReviewFateApi({ service, accessTokenFromRequest: request => request.headers.get("x-access") ?? "" });

    const query = await call(handler, { id: "read", kind: "query", name: "paycheckReviews", select: [], args: { householdId: "household-a" } });
    const initial = query.results[0]?.data as { __typename: string; pendingInbox: unknown[]; currentPlan: { setupRevision: number } };
    assert.equal(initial.__typename, "HouseholdPaycheckReviews");
    assert.equal(initial.pendingInbox.length, 1);
    assert.equal(initial.currentPlan.setupRevision, plan.setupRevision);

    const configured = await call(handler, {
      id: "configure", kind: "mutation", name: "paycheckReview.configure", select: [], input: {
        householdId: "household-a", sourceId: "paycheck:1", sourceIncomeId: "salary", savingsAllocation: known({ currency: "USD", minor: "0" }),
        expectedPlanRevision: plan.setupRevision, expectedInboxRevision: 1, expectedReviewRevision: null, requestId: "configure-1",
      },
    });
    const configuredRecord = configured.results[0]?.data as { reviews: Array<{ review: { id: string; revision: number } }>; pendingInbox: unknown[] };
    assert.equal(configuredRecord.pendingInbox.length, 0);
    assert.equal(configuredRecord.reviews.length, 1);
    const configureReplay = await call(handler, {
      id: "configure-replay", kind: "mutation", name: "paycheckReview.configure", select: [], input: {
        householdId: "household-a", sourceId: "paycheck:1", sourceIncomeId: "salary", savingsAllocation: known({ currency: "USD", minor: "0" }),
        expectedPlanRevision: plan.setupRevision, expectedInboxRevision: 1, expectedReviewRevision: null, requestId: "configure-1",
      },
    });
    assert.equal((configureReplay.results[0]?.data as { reviews: unknown[] }).reviews.length, 1);

    const complete = await call(handler, {
      id: "complete", kind: "mutation", name: "paycheckReview.complete", select: [], input: {
        householdId: "household-a", reviewId: configuredRecord.reviews[0]?.review.id,
        expectedPlanRevision: plan.setupRevision, expectedReviewRevision: configuredRecord.reviews[0]?.review.revision,
        proposalId: "proposal-1", proposalVersion: 1, requestId: "complete-1",
      },
    });
    assert.equal((complete.results[0]?.data as { proposals: unknown[] }).proposals.length, 1);
    const completeReplay = await call(handler, {
      id: "complete-replay", kind: "mutation", name: "paycheckReview.complete", select: [], input: {
        householdId: "household-a", reviewId: configuredRecord.reviews[0]?.review.id,
        expectedPlanRevision: plan.setupRevision, expectedReviewRevision: configuredRecord.reviews[0]?.review.revision,
        proposalId: "proposal-1", proposalVersion: 1, requestId: "complete-1",
      },
    });
    assert.equal((completeReplay.results[0]?.data as { proposals: unknown[] }).proposals.length, 1);

    const reader = await call(handler, {
      id: "reader", kind: "mutation", name: "paycheckReview.configure", select: [], input: {
        householdId: "household-a", sourceId: "paycheck:1", sourceIncomeId: "salary", savingsAllocation: known({ currency: "USD", minor: "0" }),
        expectedPlanRevision: plan.setupRevision, expectedInboxRevision: 2, expectedReviewRevision: 0, requestId: "reader",
      },
    }, "reader");
    assert.equal(reader.results[0]?.error?.code, "FORBIDDEN");
    const malformed = await call(handler, { id: "bad", kind: "mutation", name: "paycheckReview.configure", select: [], input: { householdId: "household-a", role: "owner" } });
    assert.equal(malformed.results[0]?.error?.code, "VALIDATION_ERROR");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
