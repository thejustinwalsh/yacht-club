import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_SAMPLES = 1_200;

export interface MortgageAssetConvergenceSampleInput {
  readonly date: string;
  readonly mortgagePrincipal: MoneyDto;
  readonly afterTaxAssets: MoneyDto | null;
}

export interface MortgageAssetConvergenceInput {
  readonly scenarioId: string;
  readonly assumptionRevision: number;
  readonly evidenceIds: readonly string[];
  readonly samples: readonly MortgageAssetConvergenceSampleInput[];
}

export interface MortgageAssetConvergenceSample {
  readonly date: string;
  readonly mortgagePrincipal: MoneyDto;
  readonly afterTaxAssets: MoneyDto | null;
  /** Signed mortgage minus after-tax assets; null when assets are unknown. */
  readonly gap: MoneyDto | null;
}

export type MortgageAssetConvergenceHorizonStatus =
  | "unavailable"
  | "incomplete-evidence"
  | "covered-within-horizon"
  | "not-covered-within-horizon";

export interface MortgageAssetConvergenceSnapshot {
  readonly scenarioId: string;
  readonly assumptionRevision: number;
  readonly evidenceIds: readonly string[];
  readonly currency: string | null;
  readonly samples: readonly MortgageAssetConvergenceSample[];
  readonly unknownDates: readonly string[];
  readonly firstObservedCoverageOn: string | null;
  readonly horizonStatus: MortgageAssetConvergenceHorizonStatus;
}

export class InvalidMortgageAssetConvergenceInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageAssetConvergenceInputError";
  }
}

/**
 * Compares explicitly supplied mortgage and after-tax asset samples. It does
 * not interpolate gaps, generate returns, or claim that a later crossing lasts.
 */
export function calculateMortgageAssetConvergence(
  input: MortgageAssetConvergenceInput,
): MortgageAssetConvergenceSnapshot {
  identifier(input.scenarioId, "scenarioId");
  if (!Number.isSafeInteger(input.assumptionRevision) || input.assumptionRevision < 0) {
    throw new InvalidMortgageAssetConvergenceInputError(
      "assumptionRevision must be a non-negative safe integer.",
    );
  }
  if (
    !Array.isArray(input.evidenceIds) ||
    input.evidenceIds.length === 0 ||
    input.evidenceIds.length > 512 ||
    new Set(input.evidenceIds).size !== input.evidenceIds.length
  ) {
    throw new InvalidMortgageAssetConvergenceInputError(
      "evidenceIds must contain 1 through 512 unique identifiers.",
    );
  }
  for (const id of input.evidenceIds) identifier(id, "Evidence identifier");
  if (
    !Array.isArray(input.samples) ||
    input.samples.length === 0 ||
    input.samples.length > MAX_SAMPLES
  ) {
    throw new InvalidMortgageAssetConvergenceInputError(
      `samples must contain 1 through ${MAX_SAMPLES} entries.`,
    );
  }

  let currency: string | null = null;
  let previousDate: string | null = null;
  let firstObservedCoverageOn: string | null = null;
  let knownCount = 0;
  let hasUnknown = false;
  const samples: MortgageAssetConvergenceSample[] = [];
  const unknownDates: string[] = [];
  for (const sample of input.samples) {
    if (!isCalendarDate(sample.date)) {
      throw new InvalidMortgageAssetConvergenceInputError(
        "Sample dates must be real calendar dates.",
      );
    }
    if (previousDate !== null && sample.date <= previousDate) {
      throw new InvalidMortgageAssetConvergenceInputError(
        "Sample dates must be strictly ascending.",
      );
    }
    previousDate = sample.date;
    const mortgage = moneyFromDto(sample.mortgagePrincipal);
    if (mortgage.minor < 0n)
      throw new InvalidMortgageAssetConvergenceInputError("Mortgage principal cannot be negative.");
    currency ??= mortgage.currency;
    if (mortgage.currency !== currency) {
      throw new InvalidMortgageAssetConvergenceInputError("All samples must use one currency.");
    }
    const assets = sample.afterTaxAssets === null ? null : moneyFromDto(sample.afterTaxAssets);
    if (assets !== null) {
      if (assets.minor < 0n)
        throw new InvalidMortgageAssetConvergenceInputError("After-tax assets cannot be negative.");
      if (assets.currency !== mortgage.currency) {
        throw new InvalidMortgageAssetConvergenceInputError(
          "Mortgage and asset samples must use one currency.",
        );
      }
      knownCount += 1;
      if (assets.minor >= mortgage.minor && firstObservedCoverageOn === null) {
        firstObservedCoverageOn = sample.date;
      }
    } else {
      hasUnknown = true;
      unknownDates.push(sample.date);
    }
    samples.push({
      date: sample.date,
      mortgagePrincipal: moneyToDto(mortgage),
      afterTaxAssets: assets === null ? null : moneyToDto(assets),
      gap:
        assets === null
          ? null
          : moneyToDto({ currency: mortgage.currency, minor: mortgage.minor - assets.minor }),
    });
  }
  const horizonStatus: MortgageAssetConvergenceHorizonStatus =
    knownCount === 0
      ? "unavailable"
      : hasUnknown
        ? "incomplete-evidence"
        : firstObservedCoverageOn === null
          ? "not-covered-within-horizon"
          : "covered-within-horizon";
  return Object.freeze({
    scenarioId: input.scenarioId,
    assumptionRevision: input.assumptionRevision,
    evidenceIds: Object.freeze([...input.evidenceIds]),
    currency,
    samples: Object.freeze(samples.map((sample) => Object.freeze(sample))),
    unknownDates: Object.freeze(unknownDates),
    firstObservedCoverageOn,
    horizonStatus,
  });
}

function identifier(value: string, label: string): void {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new InvalidMortgageAssetConvergenceInputError(`${label} is required.`);
  }
}
