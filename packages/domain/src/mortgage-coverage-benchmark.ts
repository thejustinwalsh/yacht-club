import {
  calculateMortgageAssetConvergence,
  type MortgageAssetConvergenceSnapshot,
  type MortgageAssetConvergenceSampleInput,
} from "./mortgage-asset-convergence.ts";
import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import type { FixedRateMortgageProjection } from "./mortgage-projection.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_SAMPLES = 1_200;

export type MortgageCoverageBenchmarkInput = Readonly<{
  mortgageId: string;
  strategyRevision: number;
  statementRevision: number;
  statementOn: string;
  openingPrincipal: MoneyDto;
  projection: FixedRateMortgageProjection;
  coverage: Readonly<{
    strategyRevision: number | null;
    statementRevision: number | null;
    evaluatedAt: string | null;
    expiresAt: string | null;
    alreadyAllocatedToGoal: MoneyDto;
    allocatedToGoal: MoneyDto;
  }> | null;
  now: string;
}>;

/**
 * Compares the current eligible, after-tax goal funds with a mortgage schedule.
 * The same observed funds amount is held at each sample; no returns, deposits,
 * tax changes, or future asset values are inferred.
 */
export function createMortgageCoverageBenchmark(
  input: MortgageCoverageBenchmarkInput,
): MortgageAssetConvergenceSnapshot | null {
  try {
    const coverage = input.coverage;
    if (
      coverage === null ||
      !validRevision(input.strategyRevision) ||
      !validRevision(input.statementRevision) ||
      coverage.strategyRevision !== input.strategyRevision ||
      coverage.statementRevision !== input.statementRevision ||
      coverage.evaluatedAt === null ||
      coverage.expiresAt === null ||
      !validTimestamp(input.now) ||
      !validTimestamp(coverage.evaluatedAt) ||
      !validTimestamp(coverage.expiresAt) ||
      Date.parse(coverage.evaluatedAt) > Date.parse(input.now) ||
      Date.parse(coverage.expiresAt) <= Date.parse(input.now) ||
      !isCalendarDate(input.statementOn)
    )
      return null;

    const opening = moneyFromDto(input.openingPrincipal);
    const alreadyAllocated = moneyFromDto(coverage.alreadyAllocatedToGoal);
    const allocated = moneyFromDto(coverage.allocatedToGoal);
    if (
      opening.minor < 0n ||
      alreadyAllocated.minor < 0n ||
      allocated.minor < 0n ||
      opening.currency !== alreadyAllocated.currency ||
      opening.currency !== allocated.currency ||
      !Array.isArray(input.projection.rows) ||
      input.projection.rows.length + 1 > MAX_SAMPLES
    )
      return null;

    let expectedOpening = opening.minor;
    let previousDate = input.statementOn;
    const samples: MortgageAssetConvergenceSampleInput[] = [
      {
        date: input.statementOn,
        mortgagePrincipal: moneyToDto(opening),
        afterTaxAssets: moneyToDto({
          currency: opening.currency,
          minor: alreadyAllocated.minor + allocated.minor,
        }),
      },
    ];
    for (const row of input.projection.rows) {
      if (!isCalendarDate(row.paymentOn) || row.paymentOn <= previousDate) return null;
      const rowOpening = moneyFromDto(row.openingPrincipal);
      const closing = moneyFromDto(row.closingPrincipal);
      const paid = moneyFromDto(row.principalPaid);
      if (
        rowOpening.currency !== opening.currency ||
        closing.currency !== opening.currency ||
        paid.currency !== opening.currency ||
        rowOpening.minor !== expectedOpening ||
        closing.minor < 0n ||
        paid.minor < 0n ||
        rowOpening.minor - closing.minor !== paid.minor
      )
        return null;
      samples.push({
        date: row.paymentOn,
        mortgagePrincipal: moneyToDto(closing),
        afterTaxAssets: moneyToDto({
          currency: opening.currency,
          minor: alreadyAllocated.minor + allocated.minor,
        }),
      });
      expectedOpening = closing.minor;
      previousDate = row.paymentOn;
    }

    return calculateMortgageAssetConvergence({
      scenarioId: input.mortgageId,
      assumptionRevision: input.strategyRevision,
      evidenceIds: [
        `mortgage:${input.mortgageId}:statement:${input.statementRevision}`,
        `coverage:${input.strategyRevision}:${coverage.evaluatedAt}`,
      ],
      samples,
    });
  } catch {
    // Missing or malformed source evidence stays unknown at the product edge.
    return null;
  }
}

function validRevision(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function validTimestamp(value: string): boolean {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
