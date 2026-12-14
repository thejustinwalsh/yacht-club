import { calculateAssetContributionScenario } from "./asset-contribution-scenario.ts";
import {
  calculateMortgageAssetConvergence,
  type MortgageAssetConvergenceSnapshot,
} from "./mortgage-asset-convergence.ts";
import {
  assertSameCurrency,
  moneyFromDto,
  moneyToDto,
  type MoneyDto,
} from "./money.ts";
import type { MortgageProjectionRowDto } from "./mortgage-projection.ts";
import {
  parseSaveMortgageAssetScenarioRequest,
  type MortgageAssetScenarioInput,
} from "./mortgage-asset-scenario-input.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_SAMPLES = 1_200;

export type MortgageAssetScenarioProjectionInput = Readonly<{
  scenario: MortgageAssetScenarioInput;
  revision: number;
  evidenceIds: readonly string[];
  mortgage: Readonly<{
    openingPrincipal: MoneyDto;
    asOfOn: string;
    rows: readonly MortgageProjectionRowDto[];
  }>;
  openingAfterTaxAssets: MoneyDto | null;
}>;

export class InvalidMortgageAssetScenarioProjectionError extends Error {
  override name = "InvalidMortgageAssetScenarioProjectionError";
}

/**
 * Joins a saved scenario's explicit mortgage schedule and contribution events.
 * Mortgage balances are carried stepwise from payment dates; asset returns and
 * tax outcomes are never inferred.
 */
export function projectMortgageAssetScenario(
  input: MortgageAssetScenarioProjectionInput,
): MortgageAssetConvergenceSnapshot {
  if (!Number.isSafeInteger(input.revision) || input.revision < 1)
    fail("revision must be a positive safe integer.");
  const scenario = parseSaveMortgageAssetScenarioRequest({
    householdId: "projection",
    requestId: "projection",
    expectedRevision: input.revision - 1,
    scenario: input.scenario,
  }).scenario;
  if (!isCalendarDate(input.mortgage.asOfOn))
    fail("Mortgage asOfOn must be a real date.");
  if (scenario.startsOn < input.mortgage.asOfOn)
    fail("Scenario cannot start before mortgage evidence asOfOn.");

  const opening = moneyFromDto(input.mortgage.openingPrincipal);
  if (opening.minor < 0n)
    fail("Mortgage opening principal cannot be negative.");
  const scenarioCurrency = moneyFromDto(scenario.extraMonthlyPrincipal);
  assertSameCurrency(opening, scenarioCurrency);
  if (input.openingAfterTaxAssets !== null)
    assertSameCurrency(opening, moneyFromDto(input.openingAfterTaxAssets));

  validateRows(
    input.mortgage.rows,
    input.mortgage.asOfOn,
    opening.currency,
    opening.minor,
  );
  const rows = input.mortgage.rows;
  const finalRow = rows.at(-1);
  if (opening.minor > 0n && finalRow === undefined)
    fail("Mortgage schedule is incomplete for a nonzero opening principal.");
  if (
    finalRow !== undefined &&
    BigInt(finalRow.closingPrincipal.minor) !== 0n &&
    scenario.endsOn > finalRow.paymentOn
  )
    fail("Mortgage schedule does not cover the scenario horizon.");

  const dates = new Set<string>([scenario.startsOn, scenario.endsOn]);
  for (const row of rows) {
    if (row.paymentOn >= scenario.startsOn && row.paymentOn <= scenario.endsOn)
      dates.add(row.paymentOn);
  }
  for (const event of scenario.contributions) dates.add(event.date);
  const sampleDates = [...dates].sort();
  if (sampleDates.length > MAX_SAMPLES)
    fail(`Scenario projection cannot exceed ${MAX_SAMPLES} samples.`);

  const mortgageSamples = sampleDates.map((date) => ({
    date,
    mortgagePrincipal: stepPrincipal(
      opening.minor,
      rows,
      date,
      opening.currency,
    ),
  }));
  const assetSamples =
    input.openingAfterTaxAssets === null
      ? null
      : calculateAssetContributionScenario({
          scenarioId: scenario.id,
          startsOn: scenario.startsOn,
          openingAfterTaxAssets: input.openingAfterTaxAssets,
          events: scenario.contributions,
          sampleDates,
        });

  return calculateMortgageAssetConvergence({
    scenarioId: scenario.id,
    assumptionRevision: input.revision,
    evidenceIds: input.evidenceIds,
    samples: mortgageSamples.map((sample, index) => ({
      date: sample.date,
      mortgagePrincipal: sample.mortgagePrincipal,
      afterTaxAssets: assetSamples?.samples[index]?.afterTaxAssets ?? null,
    })),
  });
}

function validateRows(
  rows: readonly MortgageProjectionRowDto[],
  asOfOn: string,
  currency: string,
  openingPrincipal: bigint,
): void {
  let priorDate: string | null = null;
  let expectedOpening = openingPrincipal;
  for (const row of rows) {
    if (!isCalendarDate(row.paymentOn) || row.paymentOn <= asOfOn)
      fail("Mortgage payment dates must follow asOfOn and be real dates.");
    if (priorDate !== null && row.paymentOn <= priorDate)
      fail("Mortgage payment dates must be strictly ascending.");
    priorDate = row.paymentOn;
    const rowOpening = moneyFromDto(row.openingPrincipal);
    const closing = moneyFromDto(row.closingPrincipal);
    const paid = moneyFromDto(row.principalPaid);
    assertSameCurrency(rowOpening, closing);
    assertSameCurrency(rowOpening, paid);
    if (rowOpening.currency !== currency)
      fail("Mortgage schedule currency must match the scenario.");
    if (rowOpening.minor !== expectedOpening)
      fail("Mortgage schedule rows are not contiguous.");
    if (closing.minor < 0n || paid.minor < 0n)
      fail("Mortgage schedule principal cannot be negative.");
    if (paid.minor !== rowOpening.minor - closing.minor)
      fail(
        "Mortgage schedule principalPaid must equal opening minus closing principal.",
      );
    expectedOpening = closing.minor;
  }
}

function stepPrincipal(
  opening: bigint,
  rows: readonly MortgageProjectionRowDto[],
  date: string,
  currency: string,
): MoneyDto {
  let principal = opening;
  for (const row of rows) {
    if (row.paymentOn > date) break;
    principal = BigInt(row.closingPrincipal.minor);
  }
  return moneyToDto({ currency, minor: principal });
}

function fail(message: string): never {
  throw new InvalidMortgageAssetScenarioProjectionError(message);
}
