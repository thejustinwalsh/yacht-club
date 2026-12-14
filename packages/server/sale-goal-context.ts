import {
  calculateGoalCoverage,
  type GoalCoverageResult,
  type GoalPolicySnapshotDto,
} from "../domain/src/goal-policy.ts";
import type { SaleTaxEstimateResult } from "../domain/src/sale-tax-estimate.ts";
import type { MoneyDto } from "../domain/src/money.ts";

export type SavedMortgageGoalTarget = Readonly<{
  goalId: string;
  mortgagePrincipal: MoneyDto | null;
}>;

export type SaleGoalComparison = Readonly<{
  revision: number;
  asOfOn: string;
  alternatives: readonly Readonly<{
    id: string;
    label: string;
    priority: number;
    result:
      | GoalCoverageResult
      | {
          status: "unavailable";
          reason: "currency-mismatch" | "negative-proceeds" | "mortgage-statement-unavailable";
        };
  }>[];
}>;

/** Each goal is an alternative use of the same hypothetical proceeds, never a combined allocation. */
export function prepareSaleGoalComparison(
  snapshot: GoalPolicySnapshotDto | null,
  estimate: SaleTaxEstimateResult,
  savedMortgageGoal?: SavedMortgageGoalTarget | null,
): SaleGoalComparison | null {
  if (!snapshot) return null;
  const net = estimate.kind === "estimated" ? estimate.afterTaxProceeds : null;
  return {
    revision: snapshot.revision,
    asOfOn: snapshot.asOfOn,
    alternatives: [...snapshot.goals]
      .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
      .map((goal) => ({
        id: goal.id,
        label: goal.label,
        priority: goal.priority,
        result:
          savedMortgageGoal?.goalId === goal.id && savedMortgageGoal.mortgagePrincipal === null
            ? { status: "unavailable" as const, reason: "mortgage-statement-unavailable" as const }
            : net &&
                net.currency !==
                  (savedMortgageGoal?.goalId === goal.id
                    ? savedMortgageGoal.mortgagePrincipal!.currency
                    : goal.target.currency)
              ? { status: "unavailable" as const, reason: "currency-mismatch" as const }
              : net && BigInt(net.minor) < 0n
                ? { status: "unavailable" as const, reason: "negative-proceeds" as const }
                : calculateGoalCoverage(
                    savedMortgageGoal?.goalId === goal.id
                      ? {
                          ...snapshot,
                          goals: snapshot.goals.map((entry) =>
                            entry.id === goal.id
                              ? { ...entry, target: savedMortgageGoal.mortgagePrincipal! }
                              : entry,
                          ),
                        }
                      : snapshot,
                    goal.id,
                    net,
                  ),
      })),
  };
}
