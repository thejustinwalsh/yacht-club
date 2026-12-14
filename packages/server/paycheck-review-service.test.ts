import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { openStorage } from "../storage/index.ts";
import {
  createPaycheckReviewService,
  PaycheckReviewAuthorizationError,
} from "./paycheck-review-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });
const draft = (): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2028-02-28"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([
    {
      id: "salary",
      label: "Salary",
      schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "250000" }) },
    },
  ]),
  obligations: known([]),
  emptyObligationsAcknowledged: true,
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-paycheck-service-"));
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
    subject: "editor",
    role: "editor",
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
  storage
    .forHousehold("household-a")
    .createAccount({ id: "checking-a", name: "Checking", kind: "checking", currency: "USD" });
  const saved = storage.saveSetupDraft({
    householdId: "household-a",
    expectedRevision: 0,
    draft: draft(),
    actor: owner,
  });
  const plan = storage.completeSetup({
    householdId: "household-a",
    expectedRevision: saved.revision,
    actor: owner,
  });
  storage.importLedger({
    householdId: "household-a",
    actor: owner,
    pairs: [],
    transactions: [
      {
        sourceId: "paycheck:1",
        accountId: "checking-a",
        postedAt: "2028-03-01T12:00:00Z",
        amount: { currency: "USD", minor: "250000" },
        status: "posted",
        classification: "paycheck",
      },
    ],
  });
  const service = createPaycheckReviewService({
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        if (token === "editor") return { issuer, subject: "editor" };
        if (token === "other") return { issuer, subject: "other" };
        throw new Error("unverified");
      },
    },
    store: storage,
  });
  return { directory, storage, service, planRevision: plan.setupRevision };
}

test("rechecks membership after authentication before mutating the review", async () => {
  const { directory, storage, planRevision } = fixture();
  try {
    const db = (
      storage as unknown as {
        database: { prepare(sql: string): { run(...values: unknown[]): unknown } };
      }
    ).database;
    const service = createPaycheckReviewService({
      verifier: {
        async authenticate(token) {
          assert.equal(token, "editor");
          db.prepare(
            "UPDATE household_memberships SET role = ? WHERE household_id = ? AND issuer = ? AND subject = ?",
          ).run("read-only", "household-a", issuer, "editor");
          return { issuer, subject: "editor" };
        },
      },
      store: storage,
    });
    await assert.rejects(
      service.configure({
        accessToken: "editor",
        householdId: "household-a",
        sourceId: "paycheck:1",
        sourceIncomeId: "salary",
        savingsAllocation: known({ currency: "USD", minor: "0" }),
        expectedPlanRevision: planRevision,
        expectedInboxRevision: 1,
        expectedReviewRevision: null,
        requestId: "downgrade-during-auth",
      }),
      PaycheckReviewAuthorizationError,
    );
    assert.equal(storage.listPaycheckReviews("household-a").length, 0);
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 1);

    const ownerService = createPaycheckReviewService({
      verifier: {
        async authenticate() {
          return owner;
        },
      },
      store: storage,
    });
    const configured = await ownerService.configure({
      accessToken: "owner",
      householdId: "household-a",
      sourceId: "paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "configure-before-complete",
    });
    const review = configured.reviews[0]!;
    const completeService = createPaycheckReviewService({
      verifier: {
        async authenticate() {
          db.prepare(
            "UPDATE household_memberships SET role = ? WHERE household_id = ? AND issuer = ? AND subject = ?",
          ).run("read-only", "household-a", issuer, "owner");
          return owner;
        },
      },
      store: storage,
    });
    await assert.rejects(
      completeService.complete({
        accessToken: "owner",
        householdId: "household-a",
        reviewId: review.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: review.review.revision,
        proposalId: "proposal-denied",
        proposalVersion: 1,
        requestId: "complete-denied",
      }),
      PaycheckReviewAuthorizationError,
    );
    assert.equal(storage.listPaycheckReviewProposals("household-a").length, 0);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("snapshots mutation input before asynchronous authentication", async () => {
  const { directory, storage, planRevision } = fixture();
  try {
    let release!: (identity: typeof owner) => void;
    let authenticateCalls = 0;
    const service = createPaycheckReviewService({
      verifier: {
        authenticate() {
          authenticateCalls += 1;
          if (authenticateCalls > 1) return Promise.resolve(owner);
          return new Promise((resolve) => {
            release = resolve;
          });
        },
      },
      store: storage,
    });
    const request = {
      accessToken: "owner",
      householdId: "household-a",
      sourceId: "paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "snapshot-1",
    };
    const result = service.configure(request);
    request.householdId = "household-b";
    request.sourceId = "tampered";
    request.savingsAllocation.value.minor = "999999";
    release(owner);
    const reviews = await result;
    assert.equal(reviews.reviews[0]?.sourceId, "paycheck:1");
    assert.equal(reviews.householdId, "household-a");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("paycheck review service authorizes every collection read and refreshes after writer configuration", async () => {
  const { directory, storage, service, planRevision } = fixture();
  try {
    const initial = await service.getReviews({ accessToken: "owner", householdId: "household-a" });
    assert.equal(initial.role, "owner");
    assert.equal(initial.currentPlan?.setupRevision, planRevision);
    assert.equal(initial.pendingInbox.length, 1);
    const configured = await service.configure({
      accessToken: "owner",
      householdId: "household-a",
      sourceId: "paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "configure-1",
    });
    assert.equal(configured.pendingInbox.length, 0);
    assert.equal(configured.reviews.length, 1);
    await assert.rejects(
      service.configure({
        accessToken: "reader",
        householdId: "household-a",
        sourceId: "paycheck:1",
        sourceIncomeId: "salary",
        savingsAllocation: known({ currency: "USD", minor: "0" }),
        expectedPlanRevision: planRevision,
        expectedInboxRevision: 2,
        expectedReviewRevision: 0,
        requestId: "reader",
      }),
      PaycheckReviewAuthorizationError,
    );
    await assert.rejects(
      service.getReviews({ accessToken: "owner", householdId: "household-b" }),
      PaycheckReviewAuthorizationError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
