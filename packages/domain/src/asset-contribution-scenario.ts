import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_SAMPLES = 1_200;
const MAX_EVENTS = 5_000;
const MAX_IDENTIFIER_LENGTH = 128;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export interface AssetContributionEvent {
  readonly id: string;
  readonly date: string;
  /** Positive deposits and negative withdrawals, in exact minor units. */
  readonly amount: MoneyDto;
}

export interface AssetContributionScenarioInput {
  /** Explicit scenario identity; this helper supplies no default assumptions. */
  readonly scenarioId: string;
  readonly startsOn: string;
  readonly openingAfterTaxAssets: MoneyDto;
  readonly events: readonly AssetContributionEvent[];
  /** Strictly ascending dates requested for the output samples. */
  readonly sampleDates: readonly string[];
}

export interface AssetContributionScenarioSample {
  readonly date: string;
  readonly afterTaxAssets: MoneyDto;
  /** Cumulative contribution events applied on or before this sample date. */
  readonly appliedEventIds: readonly string[];
}

export interface AssetContributionScenarioSnapshot {
  readonly scenarioId: string;
  readonly startsOn: string;
  readonly currency: string;
  readonly samples: readonly AssetContributionScenarioSample[];
}

export class InvalidAssetContributionScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAssetContributionScenarioError";
  }
}

/**
 * Projects only explicitly supplied contributions and withdrawals. It does
 * not generate returns, recalculate taxes, or infer actual contribution data.
 */
export function calculateAssetContributionScenario(
  input: AssetContributionScenarioInput,
): AssetContributionScenarioSnapshot {
  identifier(input.scenarioId, "scenarioId");
  calendar(input.startsOn, "startsOn");
  const opening = money(input.openingAfterTaxAssets, "openingAfterTaxAssets");
  if (opening.minor < 0n)
    throw new InvalidAssetContributionScenarioError("Opening assets cannot be negative.");
  if (!Array.isArray(input.events) || input.events.length > MAX_EVENTS) {
    throw new InvalidAssetContributionScenarioError(`events cannot exceed ${MAX_EVENTS} entries.`);
  }
  if (
    !Array.isArray(input.sampleDates) ||
    input.sampleDates.length === 0 ||
    input.sampleDates.length > MAX_SAMPLES
  ) {
    throw new InvalidAssetContributionScenarioError(
      `sampleDates must contain 1 through ${MAX_SAMPLES} entries.`,
    );
  }

  const seen = new Set<string>();
  const events = input.events
    .map((event) => {
      identifier(event.id, "event id");
      if (seen.has(event.id))
        throw new InvalidAssetContributionScenarioError(`Duplicate event id ${event.id}.`);
      seen.add(event.id);
      const date = calendar(event.date, "event date");
      if (date < input.startsOn)
        throw new InvalidAssetContributionScenarioError("Events cannot precede startsOn.");
      const amount = money(event.amount, "event amount");
      if (amount.currency !== opening.currency)
        throw new InvalidAssetContributionScenarioError("All amounts must use one currency.");
      if (amount.minor === 0n)
        throw new InvalidAssetContributionScenarioError("Contribution events cannot be zero.");
      return { id: event.id, date, amount: amount.minor };
    })
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));

  let previousSample: string | null = null;
  for (const date of input.sampleDates) {
    calendar(date, "sample date");
    if (date < input.startsOn)
      throw new InvalidAssetContributionScenarioError("Sample dates cannot precede startsOn.");
    if (previousSample !== null && date <= previousSample) {
      throw new InvalidAssetContributionScenarioError("sampleDates must be strictly ascending.");
    }
    previousSample = date;
  }

  const finalSampleDate = previousSample!;
  if (events.some((event) => event.date > finalSampleDate)) {
    throw new InvalidAssetContributionScenarioError(
      "Events cannot be after the final sample date.",
    );
  }

  let balance = opening.minor;
  for (let index = 0; index < events.length;) {
    const date = events[index]!.date;
    let dayTotal = 0n;
    while (index < events.length && events[index]!.date === date) {
      dayTotal += events[index]!.amount;
      index += 1;
    }
    balance += dayTotal;
    if (balance < 0n)
      throw new InvalidAssetContributionScenarioError(
        "Contributions cannot produce negative assets.",
      );
  }

  const samples: AssetContributionScenarioSample[] = [];
  let eventIndex = 0;
  let sampleBalance = opening.minor;
  const appliedEventIds: string[] = [];
  for (const date of input.sampleDates) {
    while (eventIndex < events.length && events[eventIndex]!.date <= date) {
      const eventDate = events[eventIndex]!.date;
      let dayTotal = 0n;
      while (eventIndex < events.length && events[eventIndex]!.date === eventDate) {
        const event = events[eventIndex]!;
        dayTotal += event.amount;
        appliedEventIds.push(event.id);
        eventIndex += 1;
      }
      sampleBalance += dayTotal;
    }
    samples.push({
      date,
      afterTaxAssets: moneyToDto({ currency: opening.currency, minor: sampleBalance }),
      appliedEventIds: Object.freeze([...appliedEventIds]),
    });
  }
  return Object.freeze({
    scenarioId: input.scenarioId,
    startsOn: input.startsOn,
    currency: opening.currency,
    samples: Object.freeze(samples.map((sample) => Object.freeze(sample))),
  });
}

function identifier(value: string, label: string): void {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH ||
    !IDENTIFIER.test(value)
  ) {
    throw new InvalidAssetContributionScenarioError(
      `${label} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    );
  }
}

function calendar(value: string, label: string): string {
  if (!isCalendarDate(value))
    throw new InvalidAssetContributionScenarioError(`${label} must be a real YYYY-MM-DD date.`);
  return value;
}

function money(value: MoneyDto, label: string) {
  try {
    return moneyFromDto(value);
  } catch {
    throw new InvalidAssetContributionScenarioError(`${label} is invalid.`);
  }
}
