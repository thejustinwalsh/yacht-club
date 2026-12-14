import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  InvalidSetupInputError,
  createSetupPayPeriodPreview,
  type SetupDraftDto,
} from "../domain/src/setup.ts";
import {
  openStorage,
  SetupDraftRevisionConflictError,
  type Account,
  type ProviderAccountBalancesProjection,
  type SetupSaveReceipt,
} from "../storage/index.ts";
import {
  createSetupService,
  SetupAuthorizationError,
  SetupAccountsRequiredError,
  SetupObservedBalanceConflictError,
  SetupObservedBalanceUnavailableError,
  type SetupDraftStore,
} from "./setup-service.ts";

const issuer = "https://access.example.test";
const identities = new Map([
  ["owner-token", { issuer, subject: "owner-a" }],
  ["reader-token", { issuer, subject: "reader-a" }],
  ["editor-token", { issuer, subject: "editor-a" }],
  ["other-token", { issuer, subject: "owner-b" }],
]);

const draft = (): SetupDraftDto => ({
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "not-entered" },
  asOfOn: { status: "not-entered" },
  availableFunds: { status: "not-entered" },
  incomeSources: { status: "not-entered" },
  obligations: { status: "not-entered" },
  emptyObligationsAcknowledged: false,
});

const completableDraft = (): SetupDraftDto => ({
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "known", value: "America/Detroit" },
  asOfOn: { status: "known", value: "2028-02-28" },
  availableFunds: { status: "known", value: { currency: "USD", minor: "10000" } },
  incomeSources: {
    status: "known",
    value: [
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: {
          mode: "net",
          takeHome: { status: "known", value: { currency: "USD", minor: "5000" } },
        },
      },
    ],
  },
  obligations: { status: "known", value: [] },
  emptyObligationsAcknowledged: true,
});

function temporaryPath(): { path: string; dispose(): void } {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-server-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

test("setup service verifies identity, scopes households, enforces roles, and preserves revisions", async () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "Household A" });
    storage.createHousehold({ id: "household-b", name: "Household B" });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "owner-a",
      role: "owner",
      actor: { issuer, subject: "owner-a" },
    });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "reader-a",
      role: "read-only",
      actor: { issuer, subject: "owner-a" },
    });
    storage.bootstrapMembership({
      householdId: "household-b",
      issuer,
      subject: "owner-b",
      role: "owner",
      actor: { issuer, subject: "owner-b" },
    });
    const service = createSetupService({
      store: storage,
      verifier: {
        async authenticate(token) {
          const identity = identities.get(token);
          if (!identity) throw new Error("unverified");
          return identity;
        },
      },
    });

    const saved = await service.saveSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 0,
      draft: draft(),
      requestId: "setup-a-1",
    });
    assert.equal(saved.revision, 1);
    assert.equal(saved.replayed, false);
    assert.equal(
      (await service.getSetup({ accessToken: "owner-token", householdId: "household-a" })).draft
        ?.baseCurrency.status,
      "known",
    );

    await assert.rejects(
      service.saveSetup({
        accessToken: "reader-token",
        householdId: "household-a",
        expectedRevision: 1,
        draft: draft(),
      }),
      SetupAuthorizationError,
    );
    await assert.rejects(
      service.getSetup({ accessToken: "owner-token", householdId: "household-b" }),
      SetupAuthorizationError,
    );
    await assert.rejects(
      service.saveSetup({
        accessToken: "owner-token",
        householdId: "household-a",
        expectedRevision: 0,
        draft: draft(),
      }),
      SetupDraftRevisionConflictError,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("setup service fails closed when a membership store returns an unknown role", async () => {
  const service = createSetupService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: {
      getPreparedBudgetReview() {
        return null;
      },
      getPreparedBudgetReviewById() {
        return null;
      },
      discardPreparedBudgetReview() {
        return false;
      },
      getMembership() {
        return { householdId: "household-a", role: "administrator" as never };
      },
      getSetupDraft() {
        return null;
      },
      saveSetupDraft() {
        throw new Error("must not write");
      },
      getHouseholdPlan() {
        return null;
      },
      getCurrentPaycheckAllocation() {
        return null;
      },
      completeSetup() {
        throw new Error("must not complete");
      },
    },
  });
  await assert.rejects(
    service.getSetup({ accessToken: "unused", householdId: "household-a" }),
    SetupAuthorizationError,
  );
});

test("prepared budget stage is owner-only and hidden from readers", async () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "Household A" });
    for (const [subject, role] of [
      ["owner-a", "owner"],
      ["editor-a", "editor"],
      ["reader-a", "read-only"],
    ] as const)
      storage.bootstrapMembership({
        householdId: "household-a",
        issuer,
        subject,
        role,
        actor: { issuer, subject: "owner-a" },
      });
    const service = createSetupService({
      verifier: {
        async authenticate(token) {
          const identity = identities.get(token);
          if (!identity) throw new Error("unknown identity");
          return identity;
        },
      },
      store: storage,
    });
    const saved = await service.saveSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 0,
      draft: draft(),
      requestId: "setup-stage",
      preparedBudgetUpdate: {
        expectedStageId: null,
        budget: { currency: "USD", allocations: [], categories: [], candidates: [] },
      },
    });
    assert.ok(saved.preparedBudgetReview?.id);
    assert.equal(
      (await service.getSetup({ accessToken: "reader-token", householdId: "household-a" }))
        .preparedBudgetReview,
      null,
    );
    await assert.rejects(
      service.saveSetup({
        accessToken: "editor-token",
        householdId: "household-a",
        expectedRevision: saved.revision!,
        draft: draft(),
        requestId: "editor-stage",
        preparedBudgetUpdate: {
          expectedStageId: saved.preparedBudgetReview!.id,
          budget: { currency: "USD", allocations: [], categories: [], candidates: [] },
        },
      }),
      SetupAuthorizationError,
    );
    assert.equal(
      storage.getPreparedBudgetReview("household-a")?.id,
      saved.preparedBudgetReview!.id,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("writers complete an immutable plan for the current setup revision", async () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "Household A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "owner-a",
      role: "owner",
      actor: { issuer, subject: "owner-a" },
    });
    const service = createSetupService({
      store: storage,
      verifier: {
        async authenticate() {
          return { issuer, subject: "owner-a" };
        },
      },
    });
    const saved = await service.saveSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 0,
      draft: completableDraft(),
    });
    await assert.rejects(
      service.completeSetup({
        accessToken: "owner-token",
        householdId: "household-a",
        expectedRevision: saved.revision!,
      }),
      SetupAccountsRequiredError,
    );
    await assert.rejects(
      service.saveSetup({
        accessToken: "owner-token",
        householdId: "household-a",
        expectedRevision: saved.revision!,
        draft: {
          ...completableDraft(),
          householdTimeZone: { status: "known", value: "Example/Unknown" },
        },
      }),
      InvalidSetupInputError,
    );
    assert.equal(storage.getHouseholdPlan("household-a"), null);
    storage.forHousehold("household-a").createAccount({
      id: "checking",
      name: "Synthetic checking",
      kind: "checking",
      currency: "USD",
    });
    const completed = await service.completeSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: saved.revision!,
    });
    assert.equal(completed.completion?.setupRevision, saved.revision);
    assert.equal(completed.replayed, false);
    assert.equal(
      (await service.getPlan({ accessToken: "owner-token", householdId: "household-a" })).plan
        ?.payPeriodPreview.status,
      "ready",
    );
    assert.equal(
      (
        await service.completeSetup({
          accessToken: "owner-token",
          householdId: "household-a",
          expectedRevision: saved.revision!,
        })
      ).replayed,
      true,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("a legacy plan with an unsupported time zone remains readable without a current allocation", async () => {
  const original = completableDraft();
  const legacyDraft: SetupDraftDto = {
    ...original,
    householdTimeZone: { status: "known", value: "Example/Unknown" },
  };
  const service = createSetupService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: {
      getPreparedBudgetReview() {
        return null;
      },
      getPreparedBudgetReviewById() {
        return null;
      },
      discardPreparedBudgetReview() {
        return false;
      },
      getMembership() {
        return { householdId: "household-a", role: "owner" };
      },
      getSetupDraft() {
        return null;
      },
      saveSetupDraft() {
        throw new Error("must not write");
      },
      completeSetup() {
        throw new Error("must not complete");
      },
      getCurrentPaycheckAllocation() {
        throw new Error("must not infer a current date");
      },
      getHouseholdPlan() {
        return {
          householdId: "household-a",
          setupRevision: 1,
          sourceDraft: legacyDraft,
          payPeriodPreview: createSetupPayPeriodPreview(original),
          completedAt: "2028-02-28T12:00:00Z",
          completedBy: { issuer, subject: "owner-a" },
        };
      },
    },
  });
  const result = await service.getPlan({ accessToken: "owner-token", householdId: "household-a" });
  assert.equal(result.plan?.sourceDraft.householdTimeZone.status, "known");
  assert.equal(result.currentAllocation, null);
});

test("plan reads the completed allocation for the current day and omits stale periods", async () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  const actor = { issuer, subject: "owner-a" };
  try {
    storage.createHousehold({ id: "household-a", name: "Household A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "owner-a",
      role: "owner",
      actor: { issuer, subject: "owner-a" },
    });
    storage.forHousehold("household-a").createAccount({
      id: "checking",
      name: "Checking",
      kind: "checking",
      currency: "USD",
    });
    const service = createSetupService({
      store: storage,
      verifier: {
        async authenticate() {
          return { issuer, subject: "owner-a" };
        },
      },
      clock: () => new Date("2028-02-29T15:00:00.000Z"),
    });
    const saved = await service.saveSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 0,
      draft: completableDraft(),
    });
    await service.completeSetup({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: saved.revision!,
    });
    storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "paycheck-import",
      pairs: [],
      transactions: [
        {
          sourceId: "paycheck-1",
          accountId: "checking",
          postedAt: "2028-02-29T12:00:00.000Z",
          amount: { currency: "USD", minor: "500000" },
          status: "posted",
          classification: "paycheck",
        },
      ],
    });
    const plan = storage.getHouseholdPlan("household-a")!;
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "paycheck-1",
      sourceIncomeId: "income",
      savingsAllocation: { status: "known", value: { currency: "USD", minor: "0" } },
      expectedPlanRevision: plan.setupRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: plan.setupRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "proposal-1",
      proposalVersion: 1,
      actor,
    });
    const current = await service.getPlan({
      accessToken: "owner-token",
      householdId: "household-a",
    });
    assert.equal(current.currentAllocation?.proposal.id, "proposal-1");
    assert.equal(current.currentAllocation?.review.actualIncome.minor, "500000");
    assert.deepEqual(current.providerDataHealth, {
      connectedConnectionCount: 0,
      attentionConnectionCount: 0,
      unmappedAccountCount: 0,
      unreviewedTransactionCount: 0,
      mappedAccountCount: 0,
      staleMappedAccountCount: 0,
      latestSyncAt: null,
      evaluatedAt: "2028-02-29T15:00:00.000Z",
    });

    const futureService = createSetupService({
      store: storage,
      verifier: {
        async authenticate() {
          return { issuer, subject: "owner-a" };
        },
      },
      clock: () => new Date("2029-01-01T00:00:00.000Z"),
    });
    assert.equal(
      (await futureService.getPlan({ accessToken: "owner-token", householdId: "household-a" }))
        .currentAllocation,
      null,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("Plan health is household scoped and membership is rechecked before returning it", async () => {
  const calls: string[] = [];
  let membershipReads = 0;
  const health = {
    connectedConnectionCount: 2,
    attentionConnectionCount: 1,
    unmappedAccountCount: 3,
    unreviewedTransactionCount: 4,
    mappedAccountCount: 5,
    staleMappedAccountCount: 1,
    latestSyncAt: "2028-02-29T14:00:00.000Z",
    evaluatedAt: "2028-02-29T15:00:00.000Z",
  };
  const service = createSetupService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: {
      getMembership({ householdId }: { issuer: string; subject: string; householdId: string }) {
        calls.push(`membership:${householdId}`);
        membershipReads++;
        return membershipReads === 1 ? { householdId, role: "owner" } : null;
      },
      getSetupDraft() {
        return null;
      },
      saveSetupDraft() {
        throw new Error("unused");
      },
      getHouseholdPlan(householdId: string) {
        calls.push(`plan:${householdId}`);
        return null;
      },
      getCurrentPaycheckAllocation() {
        return null;
      },
      getProviderDataHealth(householdId: string, nowMs?: number) {
        calls.push(`health:${householdId}:${nowMs}`);
        return health;
      },
      completeSetup() {
        throw new Error("unused");
      },
    } as never,
    clock: () => new Date("2028-02-29T15:00:00.000Z"),
  });

  await assert.rejects(
    service.getPlan({ accessToken: "owner-token", householdId: "household-a" }),
    SetupAuthorizationError,
  );
  assert.deepEqual(calls, [
    "membership:household-a",
    "plan:household-a",
    `health:household-a:${Date.parse("2028-02-29T15:00:00.000Z")}`,
    "membership:household-a",
  ]);
});

test("Plan returns null health when the optional reader is unavailable and denies cross-household reads", async () => {
  let healthReads = 0;
  const store = {
    getMembership({ householdId }: { householdId: string }) {
      return householdId === "household-a" ? { householdId, role: "read-only" } : null;
    },
    getSetupDraft() {
      return null;
    },
    saveSetupDraft() {
      throw new Error("unused");
    },
    getHouseholdPlan() {
      return null;
    },
    getCurrentPaycheckAllocation() {
      return null;
    },
    completeSetup() {
      throw new Error("unused");
    },
  };
  const unavailableService = createSetupService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: store as never,
  });
  const unavailable = await unavailableService.getPlan({
    accessToken: "owner-token",
    householdId: "household-a",
  });
  assert.equal(unavailable.providerDataHealth, null);

  const service = createSetupService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: {
      ...store,
      getProviderDataHealth() {
        healthReads++;
        return null;
      },
    } as never,
  });

  const result = await service.getPlan({
    accessToken: "owner-token",
    householdId: "household-a",
  });
  assert.equal(result.providerDataHealth, null);
  assert.equal(healthReads, 1);
  await assert.rejects(
    service.getPlan({ accessToken: "owner-token", householdId: "household-b" }),
    SetupAuthorizationError,
  );
  assert.equal(healthReads, 1, "cross-household authorization fails before the health read");
});

test("observed balance adoption is scoped, explicit, dated locally, and request-idempotent", async () => {
  const now = new Date("2028-03-01T01:00:00.000Z");
  let current: { householdId: string; revision: number; draft: SetupDraftDto } = {
    householdId: "household-a",
    revision: 1,
    draft: {
      ...draft(),
      householdTimeZone: { status: "known" as const, value: "America/Detroit" },
    },
  };
  const accounts: Account[] = [
    {
      id: "cash-a",
      householdId: "household-a",
      name: "Checking",
      kind: "checking",
      currency: "USD",
      createdAt: now.toISOString(),
    },
    {
      id: "cash-b",
      householdId: "household-b",
      name: "Other",
      kind: "checking",
      currency: "USD",
      createdAt: now.toISOString(),
    },
  ];
  let projection: ProviderAccountBalancesProjection = {
    evaluatedAt: now.toISOString(),
    accounts: [
      {
        accountId: "cash-a",
        currency: "USD",
        balance: { currency: "USD", minor: "41200" },
        availableBalance: { currency: "USD", minor: "39000" },
        balanceObservedAt: "2028-03-01T00:30:00.000Z",
        receivedAt: "2028-03-01T00:40:00.000Z",
        provenance: [
          {
            localConnectionId: "secret-local-connection",
            providerConnectionId: "secret-provider-connection",
            providerAccountId: "secret-provider-account",
            snapshotId: "snapshot-1",
          },
        ],
        connectionState: "connected",
        mappingStatus: "mapped",
        syncState: "complete",
        freshness: "fresh",
        reasons: [],
      },
      {
        accountId: "cash-a",
        currency: "USD",
        balance: { currency: "USD", minor: "999999" },
        availableBalance: { currency: "USD", minor: "999999" },
        balanceObservedAt: "2028-03-01T00:30:00.000Z",
        receivedAt: "2028-03-01T00:40:00.000Z",
        provenance: [
          {
            localConnectionId: "ambiguous-local",
            providerConnectionId: "ambiguous-provider",
            providerAccountId: "ambiguous-account",
            snapshotId: "snapshot-ambiguous",
          },
        ],
        connectionState: "connected",
        mappingStatus: "ambiguous",
        syncState: "complete",
        freshness: "fresh",
        reasons: ["ambiguous-mapping"],
      },
    ],
  };
  const receipts = new Map<string, SetupSaveReceipt>();
  let membershipReads = 0;
  let revokeOnSecondMembershipRead = false;
  const store: SetupDraftStore = {
    getPreparedBudgetReview() {
      return null;
    },
    getPreparedBudgetReviewById() {
      return null;
    },
    discardPreparedBudgetReview() {
      return false;
    },
    getMembership({ householdId, subject }) {
      membershipReads++;
      if (revokeOnSecondMembershipRead && membershipReads > 1) return null;
      if (subject === "reader-a") return { householdId, role: "read-only" };
      return householdId === "household-a" && subject === "owner-a"
        ? { householdId, role: "owner" }
        : null;
    },
    getSetupDraft() {
      return current;
    },
    getSetupSaveReceipt(_householdId: string, requestId: string) {
      return receipts.get(requestId) ?? null;
    },
    saveSetupDraft(input) {
      current = {
        householdId: input.householdId,
        revision: current.revision + 1,
        draft: input.draft,
      };
      if (input.requestId) {
        receipts.set(input.requestId, {
          ...current,
          expectedRevision: input.expectedRevision,
          preparedBudgetUpdateJson: JSON.stringify(
            input.preparedBudgetUpdate ?? { action: "preserve" },
          ),
          preparedBudgetStageId: null,
          updatedAt: now.toISOString(),
          updatedBy: input.actor,
        });
      }
      return { ...current, replayed: false, preparedBudgetReview: null };
    },
    getHouseholdPlan() {
      return null;
    },
    getCurrentPaycheckAllocation() {
      return null;
    },
    completeSetup() {
      throw new Error("unused");
    },
    listAccounts(householdId: string) {
      return accounts.filter((account) => account.householdId === householdId);
    },
    getProviderAccountBalances() {
      return projection;
    },
    transaction<T>(work: () => T) {
      return work();
    },
  };
  const service = createSetupService({
    verifier: {
      async authenticate(token) {
        const identity = identities.get(token);
        if (!identity) throw new Error("unverified");
        return identity;
      },
    },
    store,
    clock: () => now,
  });

  const candidates = await service.getSetup({
    accessToken: "owner-token",
    householdId: "household-a",
  });
  assert.deepEqual(
    candidates.observedBalanceCandidates?.map(({ accountId, balanceKind, amountMinor }) => [
      accountId,
      balanceKind,
      amountMinor,
    ]),
    [
      ["cash-a", "available-balance", "39000"],
      ["cash-a", "balance", "41200"],
    ],
  );
  assert.equal(JSON.stringify(candidates).includes("secret-provider"), false);

  await assert.rejects(
    service.adoptObservedBalance({
      accessToken: "reader-token",
      householdId: "household-a",
      expectedRevision: 1,
      requestId: "reader-adoption",
      accountId: "cash-a",
      balanceKind: "balance",
      expectedSnapshotId: "snapshot-1",
    }),
    SetupAuthorizationError,
  );
  await assert.rejects(
    service.adoptObservedBalance({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 1,
      requestId: "foreign-adoption",
      accountId: "cash-b",
      balanceKind: "balance",
      expectedSnapshotId: "snapshot-1",
    }),
    SetupObservedBalanceUnavailableError,
  );
  projection = {
    ...projection,
    accounts: projection.accounts.map((entry) => ({
      ...entry,
      provenance: entry.provenance.map((source) => ({ ...source, snapshotId: "snapshot-new" })),
    })),
  };
  await assert.rejects(
    service.adoptObservedBalance({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 1,
      requestId: "stale-adoption",
      accountId: "cash-a",
      balanceKind: "balance",
      expectedSnapshotId: "snapshot-1",
    }),
    SetupObservedBalanceConflictError,
  );
  projection = {
    ...projection,
    accounts: projection.accounts.map((entry) => ({
      ...entry,
      provenance: entry.provenance.map((source) => ({ ...source, snapshotId: "snapshot-1" })),
    })),
  };
  membershipReads = 0;
  revokeOnSecondMembershipRead = true;
  await assert.rejects(
    service.adoptObservedBalance({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 1,
      requestId: "revoked-adoption",
      accountId: "cash-a",
      balanceKind: "balance",
      expectedSnapshotId: "snapshot-1",
    }),
    SetupAuthorizationError,
  );
  revokeOnSecondMembershipRead = false;
  current = {
    ...current,
    draft: { ...current.draft, baseCurrency: { status: "known", value: "EUR" } },
  };
  await assert.rejects(
    service.adoptObservedBalance({
      accessToken: "owner-token",
      householdId: "household-a",
      expectedRevision: 1,
      requestId: "currency-adoption",
      accountId: "cash-a",
      balanceKind: "balance",
      expectedSnapshotId: "snapshot-1",
    }),
    SetupObservedBalanceUnavailableError,
  );
  current = {
    ...current,
    draft: { ...current.draft, baseCurrency: { status: "known", value: "USD" } },
  };

  const adoption = {
    accessToken: "owner-token",
    householdId: "household-a",
    expectedRevision: 1,
    requestId: "adopt-1",
    accountId: "cash-a",
    balanceKind: "available-balance" as const,
    expectedSnapshotId: "snapshot-1",
  };
  const saved = await service.adoptObservedBalance(adoption);
  assert.equal(saved.draft?.availableFunds.status, "known");
  assert.equal(
    saved.draft?.availableFunds.status === "known" && saved.draft.availableFunds.value.minor,
    "39000",
  );
  assert.equal(saved.draft?.asOfOn.status === "known" && saved.draft.asOfOn.value, "2028-02-29");
  assert.equal(saved.draft?.availableFundsEvidence?.snapshotId, "snapshot-1");

  const laterDraft: SetupDraftDto = {
    ...draft(),
    householdTimeZone: { status: "known", value: "America/Detroit" },
    asOfOn: { status: "known", value: "2028-03-01" },
    availableFunds: { status: "known", value: { currency: "USD", minor: "50000" } },
    availableFundsEvidence: saved.draft?.availableFundsEvidence,
  };
  const laterSave = await service.saveSetup({
    accessToken: "owner-token",
    householdId: "household-a",
    expectedRevision: 2,
    requestId: "later-save",
    draft: laterDraft,
  });
  assert.equal(laterSave.draft?.availableFundsEvidence, undefined);
  current = { ...current, revision: 4, draft: draft() };
  const laterReplay = await service.saveSetup({
    accessToken: "owner-token",
    householdId: "household-a",
    expectedRevision: 2,
    requestId: "later-save",
    draft: laterDraft,
  });
  assert.equal(laterReplay.replayed, true);
  assert.equal(laterReplay.revision, 3);

  const replay = await service.adoptObservedBalance(adoption);
  assert.equal(replay.replayed, true);
  assert.equal(replay.revision, 2, "replay returns the original adoption revision");
  assert.equal(replay.draft?.availableFundsEvidence?.balanceKind, "available-balance");
  await assert.rejects(
    service.adoptObservedBalance({ ...adoption, accountId: "cash-b" }),
    SetupObservedBalanceConflictError,
  );
  await assert.rejects(
    service.adoptObservedBalance({ ...adoption, balanceKind: "balance" }),
    SetupObservedBalanceConflictError,
  );
  await assert.rejects(
    service.adoptObservedBalance({ ...adoption, expectedSnapshotId: "snapshot-2" }),
    SetupObservedBalanceConflictError,
  );
  await assert.rejects(
    service.adoptObservedBalance({ ...adoption, expectedRevision: 2 }),
    SetupObservedBalanceConflictError,
  );
});
