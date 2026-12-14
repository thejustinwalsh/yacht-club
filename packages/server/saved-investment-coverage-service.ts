import type { InvestmentCoveragePolicy } from "../domain/src/investment-coverage-policy.ts";
import type { HouseholdRole } from "../security/access.ts";
import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { createInvestmentService } from "./investment-service.ts";
import type { createMortgageService } from "./mortgage-service.ts";
import { evaluateSavedInvestmentCoverage } from "./saved-investment-coverage.ts";

export class InvestmentCoverageAuthorizationError extends Error {}

type CoverageStorage = Pick<
  StorageDatabase,
  | "getMembership"
  | "transaction"
  | "listMortgageStatements"
  | "getInvestmentBook"
  | "listTaxLotMetadata"
  | "listTaxAssumptions"
  | "listAccounts"
> & {
  householdStrategy(): Pick<ReturnType<StorageDatabase["householdStrategy"]>, "latestSnapshot">;
  goalPolicies(): Pick<ReturnType<StorageDatabase["goalPolicies"]>, "latestSnapshot">;
};
type CoverageReferenceStorage = Readonly<{
  listMortgageStatements(householdId: string): readonly Readonly<{
    statement: Readonly<{ id: string; principal: Readonly<{ currency: string }> }>;
  }>[];
  goalPolicies(): Readonly<{
    latestSnapshot(householdId: string): Readonly<{
      goals: readonly Readonly<{ id: string; target: Readonly<{ currency: string }> }>[];
    }> | null;
  }>;
  getInvestmentBook(householdId: string): Readonly<{
    lots: readonly Readonly<{
      lot: Readonly<{ id: string; costBasis: Readonly<{ currency: string }> }>;
    }>[];
    rules: readonly Readonly<{ rule: Readonly<{ id: string; lotId: string }> }>[];
  }>;
  listTaxAssumptions(
    householdId: string,
  ): readonly Readonly<{ assumptions: Readonly<{ id: string }> }>[];
}>;

/** Validate references at the same transaction boundary as the strategy write. */
export function validateInvestmentCoverageReferences(
  storage: CoverageReferenceStorage,
  householdId: string,
  policy: InvestmentCoveragePolicy,
  currency: string,
): void {
  const mortgage = storage
    .listMortgageStatements(householdId)
    .find((s) => s.statement.id === policy.mortgageId);
  const goals = storage.goalPolicies().latestSnapshot(householdId);
  const goal = goals?.goals.find((g) => g.id === policy.goalId);
  if (
    !mortgage ||
    mortgage.statement.principal.currency !== currency ||
    !goal ||
    goal.target.currency !== currency
  )
    throw new TypeError("Choose a household mortgage and goal in the strategy currency.");
  const investments = storage.getInvestmentBook(householdId);
  const taxes = storage.listTaxAssumptions(householdId);
  for (const selection of policy.selections) {
    const lot = investments.lots.find((s) => s.lot.id === selection.lotId);
    if (!lot || lot.lot.costBasis.currency !== currency)
      throw new TypeError("Choose an eligible household lot.");
    if (!taxes.some((s) => s.assumptions.id === selection.taxAssumptionsId))
      throw new TypeError("Choose a household tax assumption set.");
    if (selection.quantity.kind === "sell-rule") {
      const ruleId = selection.quantity.ruleId;
      if (!investments.rules.some((s) => s.rule.id === ruleId && s.rule.lotId === selection.lotId))
        throw new TypeError("Choose a rule belonging to this lot.");
    }
  }
}

export function createSavedInvestmentCoverageService(options: {
  verifier: AccessIdentityVerifier;
  storage: CoverageStorage;
  investments: Pick<ReturnType<typeof createInvestmentService>, "getBookForAuthorizedHousehold">;
  mortgages: Pick<ReturnType<typeof createMortgageService>, "getBookForAuthorizedHousehold">;
}) {
  const membershipFor = (identity: { issuer: string; subject: string }, householdId: string) => {
    const membership = options.storage.getMembership({
      ...identity,
      householdId,
    });
    if (!membership || membership.householdId !== householdId)
      throw new InvestmentCoverageAuthorizationError("Household access is required.");
    return membership;
  };
  const loadBook = async (
    householdId: string,
    role: HouseholdRole,
    recheckAuthorization?: () => void,
  ) => {
    const strategySnapshot = options.storage.householdStrategy().latestSnapshot(householdId);
    const goalsSnapshot = options.storage.goalPolicies().latestSnapshot(householdId);
    const assumptions = options.storage.listTaxAssumptions(householdId);
    const [mortgages, investments] = await Promise.all([
      options.mortgages.getBookForAuthorizedHousehold(householdId, role),
      options.investments.getBookForAuthorizedHousehold(householdId, role),
    ]);
    const strategy = { householdId, role, snapshot: strategySnapshot, catalog: null };
    const goals = { householdId, role, snapshot: goalsSnapshot };
    const taxes = { householdId, role, assumptions };
    return options.storage.transaction(() => {
      recheckAuthorization?.();
      if (
        options.storage.householdStrategy().latestSnapshot(householdId)?.revision !==
        strategySnapshot?.revision
      )
        throw new Error(
          "The strategy changed while coverage was loading. Refresh to use the saved revision.",
        );
      // Recheck all source records in one SQLite snapshot so a concurrent update
      // cannot yield mixed saved-plan evidence.
      const currentSources = {
        statements: options.storage.listMortgageStatements(householdId),
        investments: {
          ...options.storage.getInvestmentBook(householdId),
          taxLotMetadata: options.storage.listTaxLotMetadata(householdId),
        },
        taxes: options.storage.listTaxAssumptions(householdId),
        goalRevision: options.storage.goalPolicies().latestSnapshot(householdId)?.revision ?? null,
      };
      const loadedSources = {
        statements: mortgages.statements,
        investments: investments.book,
        taxes: taxes.assumptions,
        goalRevision: goals.snapshot?.revision ?? null,
      };
      if (JSON.stringify(currentSources) !== JSON.stringify(loadedSources))
        throw new Error("Coverage evidence changed while loading. Refresh to use current records.");
      const result = evaluateSavedInvestmentCoverage({
        strategy: strategy.snapshot,
        mortgages,
        investments,
        assumptions: taxes.assumptions,
        goals: goals.snapshot,
      });
      const accounts = options.storage.listAccounts(householdId);
      const expiryTimes = result.entries.flatMap((entry) =>
        entry.provenance
          ? [Date.parse(entry.provenance.quoteObservedAt) + investments.maxQuoteAgeSeconds * 1000]
          : [],
      );
      return {
        expiresAt: expiryTimes.length ? new Date(Math.min(...expiryTimes)).toISOString() : null,
        householdId,
        role,
        snapshot: strategy.snapshot,
        result,
        choices: {
          mortgages: mortgages.statements.map((s) => ({
            id: s.statement.id,
            label: s.statement.source,
            principal: s.statement.principal,
            asOfOn: s.statement.asOfOn,
          })),
          goals:
            goals.snapshot?.goals.map((g) => ({
              id: g.id,
              label: g.label,
              currency: g.target.currency,
              targetOn: g.targetOn,
            })) ?? [],
          lots: investments.book.lots.map((s) => ({
            id: s.lot.id,
            label: s.lot.assetId,
            quantity: s.lot.quantity,
            currency: s.lot.costBasis.currency,
          })),
          rules: investments.book.rules.map((s) => ({
            id: s.rule.id,
            lotId: s.rule.lotId,
            kind: s.rule.kind,
            sellFractionBps: s.rule.sellFractionBps,
          })),
          taxes: taxes.assumptions.map((s) => ({
            id: s.assumptions.id,
            label: s.assumptions.accountIds
              .map((id) => accounts.find((a) => a.id === id)?.name ?? "Unmapped account")
              .join(", "),
            status: s.assumptions.status,
            profile: s.assumptions.assetTaxProfile,
            revision: s.revision,
          })),
        },
      };
    });
  };
  return {
    /** Trusted in-process path. The caller must authorize household access first. */
    getBookForAuthorizedHousehold(householdId: string, role: HouseholdRole) {
      return loadBook(householdId, role);
    },
    async getBook(input: { householdId: string; accessToken: string }) {
      const householdId = input.householdId;
      const accessToken = input.accessToken;
      const identity = await options.verifier.authenticate(accessToken);
      const authorized = () => membershipFor(identity, householdId);
      const membership = authorized();
      return loadBook(householdId, membership.role, () => {
        if (authorized().role !== membership.role)
          throw new InvestmentCoverageAuthorizationError(
            "Household access changed while coverage was loading. Refresh to continue.",
          );
      });
    },
  };
}
export type SavedInvestmentCoverageBook = Awaited<
  ReturnType<ReturnType<typeof createSavedInvestmentCoverageService>["getBook"]>
>;
