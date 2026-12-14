import {
  InvalidHouseholdStrategyError,
  type HouseholdStrategyCatalog,
  type AllocationTarget,
} from "../domain/src/household-strategy.ts";
import type { StorageDatabase } from "../storage/index.ts";

type ReferenceStore = Pick<
  StorageDatabase,
  "getHouseholdPlan" | "getSetupDraft" | "listAccounts" | "listMortgageStatements" | "goalPolicies"
>;

function configuredDraft(store: ReferenceStore, householdId: string) {
  const plan = store.getHouseholdPlan(householdId);
  if (plan) return plan.sourceDraft;
  const saved = store.getSetupDraft(householdId);
  return saved?.householdId === householdId ? saved.draft : null;
}

/** Resolve stable destination IDs from committed, household-scoped records. */
export function householdStrategyReferences(
  store: ReferenceStore,
  householdId: string,
  currency: string,
) {
  const draft = configuredDraft(store, householdId);
  const baseCurrency = draft?.baseCurrency;
  const compatible =
    baseCurrency && baseCurrency.status !== "not-entered" && baseCurrency.value === currency;
  if (!compatible)
    throw new InvalidHouseholdStrategyError(
      "Save your household currency in setup before adding its allocations.",
    );
  const accounts = new Map(
    store
      .listAccounts(householdId)
      .filter((account) => account.householdId === householdId && account.currency === currency)
      .map((account) => [account.id, account]),
  );
  const obligations = draft?.obligations;
  const incomes = draft?.incomeSources;
  const policies = store.goalPolicies().latestSnapshot(householdId);
  const statements = store.listMortgageStatements(householdId);
  const mortgageIdentities = new Set(
    statements
      .filter(({ statement }) => {
        const account = accounts.get(statement.accountId);
        return account !== undefined && account.currency === statement.principal.currency;
      })
      .map(({ statement }) => statement.accountId),
  );
  const mortgageAccounts = new Set(
    statements
      .filter(({ statement }) => {
        const account = accounts.get(statement.accountId);
        const obligation =
          obligations?.status === "not-entered"
            ? undefined
            : obligations?.value.find((item) => item.id === statement.obligationId);
        // A setup revision can change for unrelated reasons. Keep the stable
        // allocation target valid while its household account and linked bill
        // still exist in the same currency. Mortgage budgetLinks separately
        // report stale statement evidence until it is reviewed and refreshed.
        return (
          statement.principal.currency === currency &&
          account !== undefined &&
          (account.kind === "credit" || account.kind === "liability") &&
          account.currency === currency &&
          obligation !== undefined &&
          obligation.amount.status !== "not-entered" &&
          obligation.amount.value.currency === currency
        );
      })
      .map(({ statement }) => statement.accountId),
  );
  return {
    incomeSourceExists(id: string): boolean {
      return Boolean(
        compatible &&
        incomes &&
        incomes.status !== "not-entered" &&
        incomes.value.some((income) => income.id === id),
      );
    },
    targetExists(target: AllocationTarget): boolean {
      if (!compatible) return false;
      switch (target.kind) {
        case "obligation":
          return Boolean(
            obligations &&
            obligations.status !== "not-entered" &&
            obligations.value.some(
              (item) =>
                item.id === target.id &&
                item.amount.status !== "not-entered" &&
                item.amount.value.currency === currency,
            ),
          );
        case "mortgage-principal":
          return mortgageAccounts.has(target.id);
        case "debt":
          return accounts.get(target.id)?.kind === "credit" && !mortgageIdentities.has(target.id);
        case "investment":
          return accounts.get(target.id)?.kind === "investment";
        case "reserve":
          return Boolean(
            policies?.reserves.some(
              (reserve) => reserve.id === target.id && reserve.minimum.currency === currency,
            ),
          );
        // Category records must be persisted before they can be referenced. Never
        // turn an arbitrary client-provided ID into an implicitly valid category.
        case "budget-category":
          return false;
      }
    },
  };
}

/** The same scoped sources populate choices; no free-text financial record IDs. */
export function householdStrategyCatalog(
  store: ReferenceStore,
  householdId: string,
): HouseholdStrategyCatalog | null {
  const draft = configuredDraft(store, householdId);
  if (!draft || draft.baseCurrency.status === "not-entered") return null;
  const currency = draft.baseCurrency.value;
  const references = householdStrategyReferences(store, householdId, currency);
  const targets: Array<AllocationTarget & { label: string; currency: string }> = [];
  if (draft.obligations.status !== "not-entered")
    for (const item of draft.obligations.value) {
      const target = { kind: "obligation" as const, id: item.id };
      if (references.targetExists(target)) targets.push({ ...target, label: item.label, currency });
    }
  for (const account of store.listAccounts(householdId)) {
    for (const kind of ["debt", "mortgage-principal", "investment"] as const) {
      const target = { kind, id: account.id };
      if (references.targetExists(target))
        targets.push({ ...target, label: account.name, currency });
    }
  }
  for (const reserve of store.goalPolicies().latestSnapshot(householdId)?.reserves ?? []) {
    const target = { kind: "reserve" as const, id: reserve.id };
    if (references.targetExists(target))
      targets.push({ ...target, label: reserve.label, currency });
  }
  return {
    currency,
    targets,
    incomeSources:
      draft.incomeSources.status === "not-entered"
        ? []
        : draft.incomeSources.value.map(({ id, label }) => ({ id, label })),
  };
}
