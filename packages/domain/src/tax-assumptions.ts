import { isCalendarDate } from "./schedules.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_TITLE_LENGTH = 256;
const MAX_JURISDICTION_LENGTH = 128;
const MAX_URL_LENGTH = 2048;
const MAX_ITEMS = 100;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/;

export type TaxAssumptionStatus = "draft" | "approved";
export type AssetTaxProfile =
  "taxable-security" | "digital-asset" | "precious-metal" | "other";
export type TaxComponentTreatment = "supported" | "unknown" | "not-applicable";

export interface TaxRuleEvidenceDto {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly retrievedOn: string;
  readonly effectiveFrom: string;
  readonly effectiveThrough: string | null;
}

export interface TaxComponentAssumptionDto {
  readonly id: string;
  readonly jurisdiction: string;
  readonly treatment: TaxComponentTreatment;
  readonly sourceEvidenceId: string | null;
  readonly shortTermRateBps: number | null;
  readonly longTermRateBps: number | null;
}

export interface TaxAssumptionSetDto {
  readonly id: string;
  readonly effectiveFrom: string;
  readonly effectiveThrough: string | null;
  readonly status: TaxAssumptionStatus;
  readonly assetTaxProfile: AssetTaxProfile;
  readonly accountIds: readonly string[];
  readonly sourceEvidence: readonly TaxRuleEvidenceDto[];
  readonly components: readonly TaxComponentAssumptionDto[];
}

export interface SaveTaxAssumptionsRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly expectedRevision: number;
  readonly assumptions: TaxAssumptionSetDto;
}

export class InvalidTaxAssumptionsRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTaxAssumptionsRequestError";
  }
}

/** Parses a bounded, user-declared assumption set. It performs no tax calculation or I/O. */
export function parseSaveTaxAssumptionsRequest(
  value: unknown,
): SaveTaxAssumptionsRequest {
  const request = record(value, "tax assumptions request");
  exactKeys(
    request,
    ["householdId", "requestId", "expectedRevision", "assumptions"],
    "tax assumptions request",
  );
  return {
    householdId: identifier(request.householdId, "householdId"),
    requestId: identifier(request.requestId, "requestId"),
    expectedRevision: revision(request.expectedRevision, "expectedRevision"),
    assumptions: assumptions(request.assumptions),
  };
}

export const saveTaxAssumptionsRequestSchema = Object.freeze({
  parse: parseSaveTaxAssumptionsRequest,
});

function assumptions(value: unknown): TaxAssumptionSetDto {
  const object = record(value, "assumptions");
  exactKeys(
    object,
    [
      "id",
      "effectiveFrom",
      "effectiveThrough",
      "status",
      "assetTaxProfile",
      "accountIds",
      "sourceEvidence",
      "components",
    ],
    "assumptions",
  );
  const effectiveFrom = calendarDate(
    object.effectiveFrom,
    "assumptions.effectiveFrom",
  );
  const effectiveThrough = optionalCalendarDate(
    object.effectiveThrough,
    "assumptions.effectiveThrough",
  );
  ensureOrdered(
    effectiveFrom,
    effectiveThrough,
    "assumptions effective interval",
  );
  const accountIds = uniqueIdentifiers(
    object.accountIds,
    "assumptions.accountIds",
    true,
  );
  const sourceEvidence = evidenceList(object.sourceEvidence);
  const components = componentList(object.components, sourceEvidence);
  if (object.status !== "draft" && object.status !== "approved")
    fail("assumptions.status must be draft or approved.");
  if (
    object.assetTaxProfile !== "taxable-security" &&
    object.assetTaxProfile !== "digital-asset" &&
    object.assetTaxProfile !== "precious-metal" &&
    object.assetTaxProfile !== "other"
  ) {
    fail("assumptions.assetTaxProfile is unsupported.");
  }
  if (object.status === "approved") {
    for (const component of components) {
      if (component.treatment === "unknown") continue;
      const evidence = sourceEvidence.find(
        (entry) => entry.id === component.sourceEvidenceId,
      );
      if (
        evidence === undefined ||
        !covers(evidence, effectiveFrom, effectiveThrough)
      ) {
        fail(
          `assumptions.components.${component.id} source evidence does not cover the approved policy interval.`,
        );
      }
    }
  }
  return {
    id: identifier(object.id, "assumptions.id"),
    effectiveFrom,
    effectiveThrough,
    status: object.status,
    assetTaxProfile: object.assetTaxProfile,
    accountIds,
    sourceEvidence,
    components,
  };
}

function evidenceList(value: unknown): readonly TaxRuleEvidenceDto[] {
  const values = boundedArray(value, "assumptions.sourceEvidence", MAX_ITEMS);
  const seen = new Set<string>();
  return values.map((value, index) => {
    const path = `assumptions.sourceEvidence[${index}]`;
    const object = record(value, path);
    exactKeys(
      object,
      [
        "id",
        "title",
        "url",
        "retrievedOn",
        "effectiveFrom",
        "effectiveThrough",
      ],
      path,
    );
    const id = identifier(object.id, `${path}.id`);
    if (seen.has(id)) fail(`${path}.id must be unique.`);
    seen.add(id);
    const effectiveFrom = calendarDate(
      object.effectiveFrom,
      `${path}.effectiveFrom`,
    );
    const effectiveThrough = optionalCalendarDate(
      object.effectiveThrough,
      `${path}.effectiveThrough`,
    );
    ensureOrdered(
      effectiveFrom,
      effectiveThrough,
      `${path} effective interval`,
    );
    return {
      id,
      title: boundedText(object.title, `${path}.title`, MAX_TITLE_LENGTH),
      url: httpsUrl(object.url, `${path}.url`),
      retrievedOn: calendarDate(object.retrievedOn, `${path}.retrievedOn`),
      effectiveFrom,
      effectiveThrough,
    };
  });
}

function componentList(
  value: unknown,
  evidence: readonly TaxRuleEvidenceDto[],
): readonly TaxComponentAssumptionDto[] {
  const values = boundedArray(value, "assumptions.components", MAX_ITEMS);
  const evidenceIds = new Set(evidence.map((entry) => entry.id));
  const seen = new Set<string>();
  let sourced = false;
  const result = values.map((value, index) => {
    const path = `assumptions.components[${index}]`;
    const object = record(value, path);
    exactKeys(
      object,
      [
        "id",
        "jurisdiction",
        "treatment",
        "sourceEvidenceId",
        "shortTermRateBps",
        "longTermRateBps",
      ],
      path,
    );
    const id = identifier(object.id, `${path}.id`);
    if (seen.has(id)) fail(`${path}.id must be unique.`);
    seen.add(id);
    const jurisdiction = boundedText(
      object.jurisdiction,
      `${path}.jurisdiction`,
      MAX_JURISDICTION_LENGTH,
    );
    const treatment = object.treatment;
    if (
      treatment !== "supported" &&
      treatment !== "unknown" &&
      treatment !== "not-applicable"
    )
      fail(`${path}.treatment is invalid.`);
    const sourceEvidenceId =
      object.sourceEvidenceId === null
        ? null
        : identifier(object.sourceEvidenceId, `${path}.sourceEvidenceId`);
    if (sourceEvidenceId !== null && !evidenceIds.has(sourceEvidenceId))
      fail(`${path}.sourceEvidenceId must reference source evidence.`);
    const shortTermRateBps = rate(
      object.shortTermRateBps,
      `${path}.shortTermRateBps`,
    );
    const longTermRateBps = rate(
      object.longTermRateBps,
      `${path}.longTermRateBps`,
    );
    if (treatment === "supported") {
      if (
        sourceEvidenceId === null ||
        shortTermRateBps === null ||
        longTermRateBps === null
      )
        fail(
          `${path} supported components require source evidence and both rates.`,
        );
      sourced = true;
    } else if (treatment === "not-applicable") {
      if (
        sourceEvidenceId === null ||
        shortTermRateBps !== null ||
        longTermRateBps !== null
      )
        fail(
          `${path} not-applicable components require source evidence and null rates.`,
        );
      sourced = true;
    } else if (shortTermRateBps !== null || longTermRateBps !== null) {
      fail(`${path} unknown components require null rates.`);
    }
    return {
      id,
      jurisdiction,
      treatment: treatment as TaxComponentTreatment,
      sourceEvidenceId,
      shortTermRateBps,
      longTermRateBps,
    };
  });
  if (result.length === 0) fail("assumptions.components must be non-empty.");
  if (sourced && evidence.length === 0)
    fail("sourced components require source evidence.");
  return result;
}

function uniqueIdentifiers(
  value: unknown,
  path: string,
  nonempty: boolean,
): readonly string[] {
  const values = boundedArray(value, path, MAX_ITEMS);
  if (nonempty && values.length === 0) fail(`${path} must be non-empty.`);
  const seen = new Set<string>();
  return values.map((value, index) => {
    const parsed = identifier(value, `${path}[${index}]`);
    if (seen.has(parsed)) fail(`${path} must contain unique identifiers.`);
    seen.add(parsed);
    return parsed;
  });
}

function covers(
  evidence: TaxRuleEvidenceDto,
  from: string,
  through: string | null,
): boolean {
  return (
    evidence.effectiveFrom <= from &&
    (evidence.effectiveThrough === null ||
      (through !== null && evidence.effectiveThrough >= through))
  );
}

function rate(value: unknown, path: string): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 10000
  )
    fail(`${path} must be null or an integer from 0 through 10000.`);
  return value;
}

function boundedArray(
  value: unknown,
  path: string,
  max: number,
): readonly unknown[] {
  if (!Array.isArray(value) || value.length > max)
    fail(`${path} must be an array of at most ${max} items.`);
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index))
      fail(`${path} must not contain sparse entries.`);
  }
  return value;
}

function boundedText(value: unknown, path: string, max: number): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > max ||
    CONTROL_CHARACTERS.test(value)
  )
    fail(`${path} must be non-empty text of at most ${max} characters.`);
  return value;
}

function httpsUrl(value: unknown, path: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_URL_LENGTH ||
    CONTROL_CHARACTERS.test(value)
  )
    fail(`${path} must be a bounded HTTPS URL.`);
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "")
      fail(`${path} must be an HTTPS URL without credentials.`);
  } catch {
    fail(`${path} must be a valid HTTPS URL.`);
  }
  return value;
}

function identifier(value: unknown, path: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH ||
    !IDENTIFIER.test(value)
  )
    fail(
      `${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    );
  return value;
}

function calendarDate(value: unknown, path: string): string {
  if (typeof value !== "string" || !isCalendarDate(value))
    fail(`${path} must be a real YYYY-MM-DD date.`);
  return value;
}

function optionalCalendarDate(value: unknown, path: string): string | null {
  return value === null ? null : calendarDate(value, path);
}

function ensureOrdered(
  from: string,
  through: string | null,
  path: string,
): void {
  if (through !== null && through < from) fail(`${path} is reversed.`);
}

function revision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    fail(`${path} must be a non-negative safe integer.`);
  return value;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(value))
    if (!required.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required)
    if (!Object.hasOwn(value, key)) fail(`${path}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidTaxAssumptionsRequestError(message);
}
