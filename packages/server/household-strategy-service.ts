import {
  validateHouseholdStrategy,
  type AllocationTarget,
  type HouseholdStrategy,
  type HouseholdStrategyCatalog,
} from "../domain/src/household-strategy.ts";
import type { HouseholdRole } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { InvestmentCoveragePolicy } from "../domain/src/investment-coverage-policy.ts";
import {
  parseHouseholdStrategyIdentifier,
  parseHouseholdStrategyInput,
  type HouseholdStrategyInput,
} from "../domain/src/household-strategy-validation.ts";
export {
  parseHouseholdStrategyInput,
  type HouseholdStrategyInput,
} from "../domain/src/household-strategy-validation.ts";

type RequestContext = Readonly<{ accessToken: string; householdId: string }>;

type Actor = Readonly<{ issuer: string; subject: string; role: "owner" }>;
type Store = Readonly<{
  latestSnapshot(householdId: string): HouseholdStrategy | null;
  saveSnapshot(input: HouseholdStrategyInput & { householdId: string; actor: Actor }): {
    snapshot: HouseholdStrategy;
    replayed: boolean;
  };
  consumePreparedBudgetReview?(
    input: Readonly<{
      householdId: string;
      preparedBudgetId: string;
      strategyRevision: number;
      requestId: string;
      actor: Actor;
    }>,
  ): void;
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ): Readonly<{ householdId: string; role: HouseholdRole }> | null;
  transaction<T>(work: () => T): T;
  insertAudit(
    householdId: string,
    action: string,
    entityType: string,
    entityId: string,
    createdAt?: string,
    actor?: Readonly<{ issuer: string; subject: string }>,
  ): void;
}>;

export class HouseholdStrategyAuthorizationError extends Error {
  override name = "HouseholdStrategyAuthorizationError";
}

export function createHouseholdStrategyService(options: {
  verifier: AccessIdentityVerifier;
  store: Store;
  catalog?(householdId: string): HouseholdStrategyCatalog | null;
  references(
    householdId: string,
    currency: string,
  ): Readonly<{
    targetExists(target: AllocationTarget): boolean;
    incomeSourceExists(id: string): boolean;
  }>;
  validateInvestmentCoverage?(
    householdId: string,
    policy: InvestmentCoveragePolicy,
    currency: string,
  ): void;
}) {
  async function authorize(request: RequestContext) {
    parseHouseholdStrategyIdentifier(request.householdId, "Household id");
    const identity = await options.verifier.authenticate(request.accessToken);
    const membership = await options.store.getMembership({
      ...identity,
      householdId: request.householdId,
    });
    if (
      !membership ||
      membership.householdId !== request.householdId ||
      !householdRoles.includes(membership.role)
    )
      throw new HouseholdStrategyAuthorizationError("Household access is required.");
    return { identity, role: membership.role };
  }
  return Object.freeze({
    async getSnapshot(request: RequestContext) {
      const context = { accessToken: request.accessToken, householdId: request.householdId };
      const { role } = await authorize(context);
      return {
        householdId: context.householdId,
        role,
        snapshot: options.store.latestSnapshot(context.householdId),
        catalog: options.catalog?.(context.householdId) ?? null,
      };
    },
    async save(request: RequestContext & { input: unknown; preparedBudgetId?: string }) {
      const input = parseHouseholdStrategyInput(request.input);
      if (
        request.preparedBudgetId !== undefined &&
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.preparedBudgetId)
      )
        throw new TypeError("Prepared budget review identifier is invalid.");
      const context = { accessToken: request.accessToken, householdId: request.householdId };
      const { identity, role } = await authorize(context);
      if (role !== "owner")
        throw new HouseholdStrategyAuthorizationError("An owner must save household strategies.");
      const actor: Actor = { ...identity, role: "owner" };
      return options.store.transaction(() => {
        const membership = options.store.getMembership({
          ...identity,
          householdId: context.householdId,
        });
        if (membership?.householdId !== context.householdId || membership.role !== "owner")
          throw new HouseholdStrategyAuthorizationError("An owner must save household strategies.");
        const result = options.store.saveSnapshot({
          ...input,
          householdId: context.householdId,
          actor,
          ...(request.preparedBudgetId === undefined
            ? {}
            : { preparedBudgetId: request.preparedBudgetId }),
        });
        if (!result.replayed) {
          validateHouseholdStrategy(
            result.snapshot,
            options.references(context.householdId, result.snapshot.currency),
          );
          const coverage = result.snapshot.investmentCoverage;
          if (coverage != null) {
            if (!options.validateInvestmentCoverage)
              throw new TypeError("Investment coverage references cannot be validated.");
            options.validateInvestmentCoverage(
              context.householdId,
              coverage,
              result.snapshot.currency,
            );
          }
          if (request.preparedBudgetId !== undefined) {
            if (!options.store.consumePreparedBudgetReview)
              throw new TypeError("Prepared budget review storage is unavailable.");
            options.store.consumePreparedBudgetReview({
              householdId: context.householdId,
              preparedBudgetId: request.preparedBudgetId,
              strategyRevision: result.snapshot.revision,
              requestId: input.requestId,
              actor,
            });
          }
          options.store.insertAudit(
            context.householdId,
            "household-strategy.save",
            "household-strategy-snapshot",
            `${context.householdId}:${result.snapshot.revision}`,
            undefined,
            identity,
          );
        }
        return result;
      });
    },
  });
}
