import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../storage/index.ts";
import { createMonthEndReviewService } from "./month-end-review-service.ts";
import { createMonthEndReviewFateApi } from "./month-end-review-fate.ts";
import { AccessTokenVerificationError } from "./access.ts";

const money = (minor: string) => ({ currency: "USD", minor });
test("Fate monthly review saves exact policy-bound proposal, replays original and enforces access", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-month-end-fate-"));
  const storage = openStorage({ path: join(dir, "test.sqlite") });
  try {
    const householdId = "household-a";
    const actor = { issuer: "https://example.invalid", subject: "owner" };
    storage.createHousehold({ id: householdId, name: "Synthetic" });
    storage.bootstrapMembership({ householdId, ...actor, role: "owner", actor });
    storage.bootstrapMembership({
      householdId,
      issuer: actor.issuer,
      subject: "reader",
      role: "read-only",
      actor,
    });
    const owner = { ...actor, role: "owner" as const };
    storage.householdStrategy().saveSnapshot({
      householdId,
      currency: "USD",
      allocations: [],
      expectedRevision: 0,
      requestId: "strategy",
      actor: owner,
    });
    storage.goalPolicies().saveSnapshot({
      householdId,
      asOfOn: "2026-09-01",
      goals: [
        {
          id: "mortgage",
          label: "Mortgage",
          target: money("80000"),
          targetOn: null,
          priority: 1,
          source: "Synthetic policy",
        },
      ],
      reserves: [
        {
          id: "reserve",
          label: "Reserve",
          minimum: money("30000"),
          target: null,
          source: "Synthetic policy",
        },
      ],
      coverageInputs: [],
      expectedRevision: 0,
      requestId: "policy",
      actor: owner,
    });
    const reviews = storage.monthEndReviews();
    const service = createMonthEndReviewService({
      verifier: {
        async authenticate(token) {
          if (token !== "owner" && token !== "reader")
            throw new AccessTokenVerificationError("invalid");
          return { ...actor, subject: token };
        },
      },
      now: () => new Date("2026-10-01T12:00:00Z"),
      store: {
        save: (input) => reviews.save(input),
        latestBefore: (id, month) => reviews.latestBefore(id, month),
        latest: (id, month) => reviews.latest(id, month),
        atRevision: (id, month, revision) => reviews.atRevision(id, month, revision),
        receipt: (id, request) => reviews.receipt(id, request),
        getMembership: (input) => storage.getMembership(input),
        transaction: (work) => storage.transaction(work),
        latestGoalPolicy: (id) => storage.goalPolicies().latestSnapshot(id),
        latestHouseholdStrategy: (id) => storage.householdStrategy().latestSnapshot(id),
        householdTimezone: () => "America/Detroit",
        insertAudit: (...args) => storage.goalPolicies().insertAudit(...args),
      },
    });
    const { handler } = createMonthEndReviewFateApi({
      service,
      accessTokenFromRequest: (request) => request.headers.get("x-access") ?? "",
    });
    const reference = (sourceId: string) => ({
      sourceId,
      revision: 1,
      provenance: "owner-reconciled: synthetic statement",
    });
    const review = {
      requestId: "september",
      expectedRevision: 0,
      expectedGoalRevision: 1,
      expectedStrategyRevision: 1,
      reconciliation: {
        month: "2026-09",
        closingOn: "2026-09-30",
        closingCash: money("100000"),
        closingCashSource: "owner-reconciled: statement",
        obligations: money("20000"),
        obligationsSource: "owner-reconciled: unpaid bills",
        existingEarmarks: money("10000"),
        earmarksSource: "owner-reconciled: goals",
        references: {
          cashAccounts: reference("cash"),
          obligations: reference("bills"),
          earmarks: reference("goals"),
        },
        coverage: { cashAccounts: "complete", obligations: "complete", earmarks: "complete" },
        reconciliationFlags: [],
        fundedGoals: [
          {
            goalId: "mortgage",
            funded: money("10000"),
            source: "owner-reconciled: goal",
            reference: reference("mortgage"),
          },
        ],
      },
    };
    async function call(operation: unknown, token = "owner") {
      const response = await handler(
        new Request("https://example.invalid/api/month-end-reviews", {
          method: "POST",
          headers: { "content-type": "application/json", "x-access": token },
          body: JSON.stringify({ version: 1, operations: [operation] }),
        }),
      );
      return response.json();
    }
    const mutation = {
      id: "save",
      kind: "mutation",
      name: "monthEndReview.save",
      select: [],
      input: { householdId, review },
    };
    const saved = await call(mutation);
    assert.equal(saved.results[0].ok, true, JSON.stringify(saved));
    assert.equal(saved.results[0].data.result.surplus.minor, "40000");
    assert.equal(reviews.latest(householdId, "2026-09")?.revision, 1);
    const replay = await call(mutation);
    assert.equal(replay.results[0].data.record.revision, 1);
    const denied = await call(mutation, "reader");
    assert.equal(denied.results[0].error.code, "FORBIDDEN");
    const query = {
      id: "read",
      kind: "query",
      name: "monthEndReview",
      args: { householdId, month: "2026-09" },
      select: [],
    };
    assert.equal((await call(query, "reader")).results[0].ok, true);
    const latestQuery = {
      id: "latest",
      kind: "query",
      name: "latestMonthEndReview",
      args: { householdId },
      select: [],
    };
    const latest = (await call(latestQuery, "reader")).results[0];
    assert.equal(latest.ok, true);
    assert.equal(latest.data.record.revision, 1);
    assert.equal(latest.data.record.month, "2026-09");
    assert.equal(
      (await call({ ...latestQuery, args: { householdId: "other" } }, "reader")).results[0].error
        .code,
      "FORBIDDEN",
    );
    assert.equal(
      (await call({ ...query, args: { householdId: "other", month: "2026-09" } }, "reader"))
        .results[0].error.code,
      "FORBIDDEN",
    );
    assert.equal((await call(query, "invalid")).results[0].error.code, "UNAUTHORIZED");
  } finally {
    storage.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
