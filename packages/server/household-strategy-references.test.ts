import assert from "node:assert/strict";
import test from "node:test";
import type { StorageDatabase } from "../storage/index.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import { createHouseholdStrategyService } from "./household-strategy-service.ts";
import { householdStrategyReferences } from "./household-strategy-references.ts";

const actor = { issuer: "https://synthetic.invalid", subject: "owner" };
const amount = { status: "known" as const, value: { currency: "USD", minor: "150000" } };

test("mortgage strategy references survive unrelated plan revisions and remain mortgage-only", async () => {
  let setupRevision = 1;
  let obligationPresent = true;
  const plan = () => ({
    setupRevision,
    sourceDraft: {
      baseCurrency: { status: "known" as const, value: "USD" },
      incomeSources: { status: "known" as const, value: [] },
      obligations: {
        status: "known" as const,
        value: obligationPresent
          ? [
              {
                id: "mortgage-bill",
                label: "Mortgage",
                amount,
                schedule: {
                  kind: "monthly" as const,
                  day: { policy: "exact-day" as const, day: 1 },
                },
                nextDueOn: "2026-10-01",
                essential: true,
              },
            ]
          : [],
      },
    },
  });
  const referenceStore = {
    getHouseholdPlan: () => plan(),
    getSetupDraft: () => null,
    listAccounts: () => [
      {
        id: "mortgage-account",
        householdId: "home",
        name: "Home loan",
        kind: "liability",
        currency: "USD",
      },
      {
        id: "mortgage-credit",
        householdId: "home",
        name: "Home loan credit record",
        kind: "credit",
        currency: "USD",
      },
      {
        id: "other-account",
        householdId: "other",
        name: "Other loan",
        kind: "liability",
        currency: "USD",
      },
    ],
    listMortgageStatements: () => [
      {
        statement: {
          id: "mortgage-record",
          accountId: "mortgage-account",
          obligationId: "mortgage-bill",
          planSetupRevision: 1,
          principal: { currency: "USD", minor: "25000000" },
        },
        revision: 1,
      },
      {
        statement: {
          id: "foreign-record",
          accountId: "other-account",
          obligationId: "mortgage-bill",
          planSetupRevision: 1,
          principal: { currency: "USD", minor: "25000000" },
        },
        revision: 1,
      },
      {
        statement: {
          id: "credit-mortgage-record",
          accountId: "mortgage-credit",
          obligationId: "mortgage-bill",
          planSetupRevision: 1,
          principal: { currency: "USD", minor: "25000000" },
        },
        revision: 1,
      },
    ],
    goalPolicies: () => ({ latestSnapshot: () => null }),
  } as unknown as Pick<
    StorageDatabase,
    | "getHouseholdPlan"
    | "getSetupDraft"
    | "listAccounts"
    | "listMortgageStatements"
    | "goalPolicies"
  >;

  const reference = () => householdStrategyReferences(referenceStore, "home", "USD");
  const allocations = [
    {
      id: "extra-principal",
      label: "Extra principal",
      target: { kind: "mortgage-principal" as const, id: "mortgage-account" },
      funding: "available-cash" as const,
      amount: { kind: "fixed" as const, amount: { currency: "USD", minor: "10000" } },
      schedule: { kind: "monthly" as const, day: { policy: "exact-day" as const, day: 1 } },
      startsOn: "2026-10-01",
      endsOn: null,
    },
  ];
  let saved: HouseholdStrategy | null = null;
  const service = createHouseholdStrategyService({
    verifier: { authenticate: async () => actor },
    store: {
      latestSnapshot: () => saved,
      saveSnapshot(input) {
        const snapshot: HouseholdStrategy = {
          householdId: input.householdId,
          revision: (saved?.revision ?? 0) + 1,
          currency: input.currency,
          allocations: input.allocations,
          categories: input.categories ?? [],
          investmentCoverage: input.investmentCoverage ?? null,
        };
        saved = snapshot;
        return { snapshot, replayed: false };
      },
      getMembership: () => ({ householdId: "home", role: "owner" }),
      transaction: (work) => work(),
      insertAudit() {},
    },
    references: () => reference(),
  });

  const first = await service.save({
    accessToken: "token",
    householdId: "home",
    input: { currency: "USD", allocations, expectedRevision: 0, requestId: "save-1" },
  });
  assert.equal(first.snapshot.revision, 1);

  setupRevision = 2; // e.g. income or available-cash inputs changed; mortgage evidence is unchanged.
  const refsAfterSetupEdit = reference();
  assert.equal(
    refsAfterSetupEdit.targetExists({ kind: "mortgage-principal", id: "mortgage-account" }),
    true,
  );
  assert.equal(
    refsAfterSetupEdit.targetExists({ kind: "mortgage-principal", id: "mortgage-credit" }),
    true,
  );
  assert.equal(refsAfterSetupEdit.targetExists({ kind: "debt", id: "mortgage-account" }), false);
  assert.equal(refsAfterSetupEdit.targetExists({ kind: "debt", id: "mortgage-credit" }), false);
  assert.equal(
    refsAfterSetupEdit.targetExists({ kind: "mortgage-principal", id: "other-account" }),
    false,
  );

  const second = await service.save({
    accessToken: "token",
    householdId: "home",
    input: { currency: "USD", allocations, expectedRevision: 1, requestId: "save-2" },
  });
  assert.equal(second.snapshot.revision, 2);
  assert.deepEqual(second.snapshot.allocations, allocations);

  obligationPresent = false;
  assert.equal(
    reference().targetExists({ kind: "mortgage-principal", id: "mortgage-account" }),
    false,
  );
  assert.equal(reference().targetExists({ kind: "debt", id: "mortgage-credit" }), false);
  await assert.rejects(
    () =>
      service.save({
        accessToken: "token",
        householdId: "home",
        input: { currency: "USD", allocations, expectedRevision: 2, requestId: "save-3" },
      }),
    /destination is not in this household/i,
  );
});
