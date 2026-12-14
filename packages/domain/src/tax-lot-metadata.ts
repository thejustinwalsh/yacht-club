import type { HoldingPeriodEvidence } from "./holding-period.ts";
import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_LENGTH = 256;
const MAX_MINOR_DIGITS = 30;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const CANONICAL_NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;

export type AssetTaxProfile = "taxable-security" | "digital-asset" | "precious-metal" | "other" | "unknown";

/**
 * Account-linked, immutable tax evidence overlay for an existing investment
 * lot. It does not alter the lot's acquisition or cost-basis fact.
 */
export interface TaxLotMetadataDto {
  readonly lotId: string;
  readonly accountId: string;
  readonly assetTaxProfile: AssetTaxProfile;
  readonly adjustedCostBasis: MoneyDto;
  readonly source: string;
  /** Null is explicit unknown, never inferred from the acquisition date. */
  readonly holdingPeriodEvidence: HoldingPeriodEvidence | null;
}

/** Public write contract; identity, audit, and assumption/rate selection stay server-side. */
export interface SaveTaxLotMetadataRequest {
  readonly householdId: string;
  readonly requestId: string;
  /** Zero creates metadata; later writes name the persisted revision. */
  readonly expectedRevision: number;
  readonly metadata: TaxLotMetadataDto;
}

export class InvalidTaxLotMetadataRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTaxLotMetadataRequestError";
  }
}

/** Strict parser for untrusted tax-lot metadata. It accepts no tax rates or inferred policy. */
export function parseSaveTaxLotMetadataRequest(value: unknown): SaveTaxLotMetadataRequest {
  const request = record(value, "tax-lot metadata request");
  exactKeys(request, ["householdId", "requestId", "expectedRevision", "metadata"], "tax-lot metadata request");
  return {
    householdId: identifier(request.householdId, "householdId"),
    requestId: identifier(request.requestId, "requestId"),
    expectedRevision: revision(request.expectedRevision, "expectedRevision"),
    metadata: metadata(request.metadata),
  };
}

export const saveTaxLotMetadataRequestSchema = Object.freeze({ parse: parseSaveTaxLotMetadataRequest });

function metadata(value: unknown): TaxLotMetadataDto {
  const object = record(value, "metadata");
  exactKeys(
    object,
    ["lotId", "accountId", "assetTaxProfile", "adjustedCostBasis", "source", "holdingPeriodEvidence"],
    "metadata",
  );
  return {
    lotId: identifier(object.lotId, "metadata.lotId"),
    accountId: identifier(object.accountId, "metadata.accountId"),
    assetTaxProfile: assetTaxProfile(object.assetTaxProfile, "metadata.assetTaxProfile"),
    adjustedCostBasis: money(object.adjustedCostBasis, "metadata.adjustedCostBasis"),
    source: source(object.source, "metadata.source"),
    holdingPeriodEvidence: object.holdingPeriodEvidence === null
      ? null
      : holdingPeriodEvidence(object.holdingPeriodEvidence, "metadata.holdingPeriodEvidence"),
  };
}

function holdingPeriodEvidence(value: unknown, path: string): HoldingPeriodEvidence {
  const object = record(value, path);
  exactKeys(object, ["eligibleLongTermOn", "policyId", "policyRevision", "sourceEvidenceId"], path);
  const eligibleLongTermOn = calendarDate(object.eligibleLongTermOn, `${path}.eligibleLongTermOn`);
  return {
    eligibleLongTermOn,
    policyId: identifier(object.policyId, `${path}.policyId`),
    policyRevision: positiveRevision(object.policyRevision, `${path}.policyRevision`),
    sourceEvidenceId: identifier(object.sourceEvidenceId, `${path}.sourceEvidenceId`),
  };
}

function money(value: unknown, path: string): MoneyDto {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  if (typeof object.currency !== "string" || !CURRENCY.test(object.currency)) {
    fail(`${path}.currency must be an uppercase ISO currency code.`);
  }
  if (
    typeof object.minor !== "string" ||
    !CANONICAL_NONNEGATIVE_INTEGER.test(object.minor) ||
    object.minor.length > MAX_MINOR_DIGITS
  ) {
    fail(`${path}.minor must be a canonical nonnegative integer of at most ${MAX_MINOR_DIGITS} digits.`);
  }
  return { currency: object.currency, minor: object.minor };
}

function assetTaxProfile(value: unknown, path: string): AssetTaxProfile {
  if (value === "taxable-security" || value === "digital-asset" || value === "precious-metal" || value === "other" || value === "unknown") {
    return value;
  }
  fail(`${path} must be a supported asset tax profile.`);
}

function source(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_SOURCE_LENGTH || /[\u0000-\u001F\u007F]/.test(value)) {
    fail(`${path} must be a non-empty source string of at most ${MAX_SOURCE_LENGTH} characters.`);
  }
  return value;
}

function identifier(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER.test(value)) {
    fail(`${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`);
  }
  return value;
}

function calendarDate(value: unknown, path: string): string {
  if (typeof value !== "string" || !isCalendarDate(value)) fail(`${path} must be a real YYYY-MM-DD date.`);
  return value;
}

function revision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    fail(`${path} must be a non-negative safe integer.`);
  }
  return value;
}

function positiveRevision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail(`${path} must be a positive safe integer.`);
  }
  return value;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, required: readonly string[], path: string): void {
  for (const key of Object.keys(value)) if (!required.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required) if (!Object.hasOwn(value, key)) fail(`${path}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidTaxLotMetadataRequestError(message);
}
