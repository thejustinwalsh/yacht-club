import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CURRENCY = /^[A-Z]{3}$/;
const NONNEGATIVE = /^(?:0|[1-9]\d*)$/;
const SIGNED = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;
const MAX_MINOR_DIGITS = 30;

export type MortgageAssetScenarioLotInput = Readonly<{
  lotId: string;
  quoteId: string | null;
  fees: MoneyDto;
  taxAssumptionId: string | null;
  taxAssumptionRevision: number | null;
  /** Pinned account-linked tax-lot metadata; null means unavailable. */
  /** Optional on input for compatibility with drafts written before pinning existed. */
  metadataRevision?: number | null;
}>;

export type MortgageAssetScenarioContributionInput = Readonly<{
  id: string;
  date: string;
  amount: MoneyDto;
}>;

export type MortgageAssetScenarioInput = Readonly<{
  id: string;
  name: string;
  mortgageId: string;
  statementRevision: number;
  termsRevision: number;
  extraMonthlyPrincipal: MoneyDto;
  startsOn: string;
  endsOn: string;
  selectedLots: readonly MortgageAssetScenarioLotInput[];
  contributions: readonly MortgageAssetScenarioContributionInput[];
}>;

export type SaveMortgageAssetScenarioRequest = Readonly<{
  householdId: string;
  requestId: string;
  expectedRevision: number;
  scenario: MortgageAssetScenarioInput;
}>;

export class InvalidMortgageAssetScenarioInputError extends TypeError {
  override name = "InvalidMortgageAssetScenarioInputError";
}

export function parseSaveMortgageAssetScenarioRequest(
  value: unknown,
): SaveMortgageAssetScenarioRequest {
  const object = record(value, "mortgage asset scenario request");
  exactKeys(
    object,
    ["householdId", "requestId", "expectedRevision", "scenario"],
    "mortgage asset scenario request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    expectedRevision: revision(object.expectedRevision, "expectedRevision", false),
    scenario: scenario(object.scenario),
  };
}

export const saveMortgageAssetScenarioRequestSchema = Object.freeze({
  parse: parseSaveMortgageAssetScenarioRequest,
});

function scenario(value: unknown): MortgageAssetScenarioInput {
  const object = record(value, "scenario");
  exactKeys(
    object,
    [
      "id",
      "name",
      "mortgageId",
      "statementRevision",
      "termsRevision",
      "extraMonthlyPrincipal",
      "startsOn",
      "endsOn",
      "selectedLots",
      "contributions",
    ],
    "scenario",
  );
  const startsOn = calendar(object.startsOn, "scenario.startsOn");
  const endsOn = calendar(object.endsOn, "scenario.endsOn");
  if (endsOn < startsOn) fail("scenario.endsOn cannot precede scenario.startsOn.");
  if (yearsBetween(startsOn, endsOn) > 100) fail("scenario horizon cannot exceed 100 years.");
  const extraMonthlyPrincipal = money(
    object.extraMonthlyPrincipal,
    "scenario.extraMonthlyPrincipal",
    false,
  );
  const selectedLots = array(object.selectedLots, "scenario.selectedLots", 100).map((item, index) =>
    lot(item, index),
  );
  const lotIds = new Set<string>();
  for (const item of selectedLots) {
    if (lotIds.has(item.lotId)) fail("scenario.selectedLots lotId values must be unique.");
    lotIds.add(item.lotId);
  }
  const contributions = array(object.contributions, "scenario.contributions", 1_200).map(
    (item, index) => contribution(item, index, startsOn, endsOn),
  );
  const contributionIds = new Set<string>();
  for (const item of contributions) {
    if (contributionIds.has(item.id)) fail("scenario.contributions id values must be unique.");
    contributionIds.add(item.id);
  }
  const currency = extraMonthlyPrincipal.currency;
  for (const item of selectedLots) sameCurrency(currency, item.fees, "scenario.selectedLots fees");
  for (const item of contributions)
    sameCurrency(currency, item.amount, "scenario.contributions amount");
  return {
    id: identifier(object.id, "scenario.id"),
    name: name(object.name, "scenario.name"),
    mortgageId: identifier(object.mortgageId, "scenario.mortgageId"),
    statementRevision: revision(object.statementRevision, "scenario.statementRevision", true),
    termsRevision: revision(object.termsRevision, "scenario.termsRevision", true),
    extraMonthlyPrincipal,
    startsOn,
    endsOn,
    selectedLots: Object.freeze(selectedLots),
    contributions: Object.freeze(contributions),
  };
}

function lot(value: unknown, index: number): MortgageAssetScenarioLotInput {
  const path = `scenario.selectedLots[${index}]`;
  const object = record(value, path);
  exactKeysOptional(
    object,
    ["lotId", "quoteId", "fees", "taxAssumptionId", "taxAssumptionRevision", "metadataRevision"],
    ["metadataRevision"],
    path,
  );
  const quoteId = nullableIdentifier(object.quoteId, `${path}.quoteId`);
  const taxAssumptionId = nullableIdentifier(object.taxAssumptionId, `${path}.taxAssumptionId`);
  const taxAssumptionRevision =
    object.taxAssumptionId === null
      ? null
      : revision(object.taxAssumptionRevision, `${path}.taxAssumptionRevision`, true);
  if (taxAssumptionId === null && object.taxAssumptionRevision !== null)
    fail(`${path}.taxAssumptionRevision requires taxAssumptionId.`);
  return {
    lotId: identifier(object.lotId, `${path}.lotId`),
    quoteId,
    fees: money(object.fees, `${path}.fees`, false),
    taxAssumptionId,
    taxAssumptionRevision,
    metadataRevision:
      object.metadataRevision === undefined || object.metadataRevision === null
        ? null
        : revision(object.metadataRevision, `${path}.metadataRevision`, true),
  };
}

function contribution(
  value: unknown,
  index: number,
  startsOn: string,
  endsOn: string,
): MortgageAssetScenarioContributionInput {
  const path = `scenario.contributions[${index}]`;
  const object = record(value, path);
  exactKeys(object, ["id", "date", "amount"], path);
  const date = calendar(object.date, `${path}.date`);
  if (date < startsOn || date > endsOn) fail(`${path}.date must be inside the scenario horizon.`);
  const amount = money(object.amount, `${path}.amount`, true);
  if (amount.minor === "0") fail(`${path}.amount must be a nonzero contribution.`);
  return {
    id: identifier(object.id, `${path}.id`),
    date,
    amount,
  };
}

function money(value: unknown, label: string, signed: boolean): MoneyDto {
  const object = record(value, label);
  exactKeys(object, ["currency", "minor"], label);
  if (typeof object.currency !== "string" || !CURRENCY.test(object.currency))
    fail(`${label}.currency must be an uppercase ISO currency code.`);
  if (
    typeof object.minor !== "string" ||
    object.minor.length > MAX_MINOR_DIGITS ||
    !(signed ? SIGNED : NONNEGATIVE).test(object.minor)
  )
    fail(
      `${label}.minor must be a canonical ${signed ? "signed" : "nonnegative"} integer of at most ${MAX_MINOR_DIGITS} digits.`,
    );
  return { currency: object.currency, minor: object.minor };
}

function sameCurrency(expected: string, value: MoneyDto, label: string): void {
  if (value.currency !== expected) fail(`${label}.currency must match the scenario currency.`);
}

function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !IDENTIFIER.test(value))
    fail(`${label} must be a bounded identifier.`);
  return value;
}

function nullableIdentifier(value: unknown, label: string): string | null {
  return value === null ? null : identifier(value, label);
}

function name(value: unknown, label: string): string {
  if (typeof value !== "string") fail(`${label} must be a non-empty name.`);
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 80)
    fail(`${label} must contain 1 through 80 characters.`);
  return trimmed;
}

function calendar(value: unknown, label: string): string {
  if (typeof value !== "string" || !isCalendarDate(value))
    fail(`${label} must be a real YYYY-MM-DD date.`);
  return value;
}

function revision(value: unknown, label: string, positive: boolean): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < (positive ? 1 : 0))
    fail(`${label} must be a ${positive ? "positive" : "non-negative"} safe integer.`);
  return value;
}

function yearsBetween(startsOn: string, endsOn: string): number {
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  return (end - start) / 86_400_000 / 365.2425;
}

function array(value: unknown, label: string, max: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length > max)
    fail(`${label} must contain at most ${max} entries.`);
  return value;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${label} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    fail(`${label} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  for (const key of Object.keys(value))
    if (!keys.includes(key)) fail(`${label}.${key} is not allowed.`);
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(`${label}.${key} is required.`);
}

function exactKeysOptional(
  value: Record<string, unknown>,
  keys: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(value))
    if (!keys.includes(key)) fail(`${label}.${key} is not allowed.`);
  for (const key of keys)
    if (!optional.includes(key) && !Object.hasOwn(value, key)) fail(`${label}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidMortgageAssetScenarioInputError(message);
}
