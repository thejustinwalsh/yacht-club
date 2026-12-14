import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";
import type { SetupValue } from "./setup.ts";
import type { PaycheckSavingsTreatmentChoice } from "./paycheck-review.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_ID_LENGTH = 256;
const MAX_MINOR_DIGITS = 30;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const MINOR = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;

/** Public configuration request. Actor identity is derived at the service boundary. */
export interface ConfigurePaycheckReviewRequestInput {
  readonly householdId: string;
  readonly sourceId: string;
  readonly sourceIncomeId: string;
  readonly savingsAllocation: SetupValue<MoneyDto>;
  readonly confirmedGrossPay?: MoneyDto;
  readonly expectedPlanRevision: number;
  readonly expectedInboxRevision: number;
  readonly expectedReviewRevision: number | null;
  readonly requestId: string;
}

/** Public completion request. It creates a proposal only; it cannot move money. */
export interface CompletePaycheckReviewRequestInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly expectedPlanRevision: number;
  readonly expectedReviewRevision: number;
  readonly proposalId: string;
  readonly proposalVersion: number;
  readonly requestId: string;
}

export interface RebasePaycheckReviewStrategyRequestInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly expectedPlanRevision: number;
  readonly expectedReviewRevision: number;
  readonly expectedStrategyRevision: number;
  readonly proposalId: string;
  readonly proposalVersion: number;
  readonly requestId: string;
  readonly savingsTreatment?: PaycheckSavingsTreatmentChoice;
}

export interface SavePaycheckAttributionRequestInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly sourceId: string;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly splits: readonly Readonly<{
    obligationId: string;
    dueOn: string;
    amount: MoneyDto;
  }>[];
}

/** Replaces one source's assignment; an empty split list clears it. */
export function parseSavePaycheckAttributionRequestInput(
  value: unknown,
): SavePaycheckAttributionRequestInput {
  const object = record(value, "payment assignment");
  exactKeys(
    object,
    ["householdId", "reviewId", "sourceId", "expectedRevision", "requestId", "splits"],
    "payment assignment",
  );
  if (!Array.isArray(object.splits) || object.splits.length > 100)
    fail("splits must contain at most 100 assignments.");
  const seen = new Set<string>();
  const splits = object.splits.map((value: unknown) => {
    const split = record(value, "split");
    exactKeys(split, ["obligationId", "dueOn", "amount"], "split");
    const obligationId = identifier(split.obligationId, "obligationId");
    const dueOn = string(split.dueOn, "dueOn");
    if (!isCalendarDate(dueOn)) fail("dueOn must be a calendar date.");
    const key = `${obligationId}:${dueOn}`;
    if (seen.has(key)) fail("Each commitment occurrence may appear only once.");
    seen.add(key);
    const amount = money(split.amount, "amount");
    if (amount.minor === "0") fail("Assignment amounts must be nonzero.");
    return { obligationId, dueOn, amount };
  });
  return {
    householdId: identifier(object.householdId, "householdId"),
    reviewId: identifier(object.reviewId, "reviewId"),
    sourceId: sourceIdentifier(object.sourceId, "sourceId"),
    expectedRevision: reviewRevision(object.expectedRevision, "expectedRevision"),
    requestId: identifier(object.requestId, "requestId"),
    splits,
  };
}

export class InvalidPaycheckReviewRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPaycheckReviewRequestError";
  }
}

/** Strictly parses the untrusted public configure-review request. */
export function parseConfigurePaycheckReviewRequestInput(
  value: unknown,
): ConfigurePaycheckReviewRequestInput {
  const object = record(value, "paycheck review configure request");
  exactKeysOptional(
    object,
    [
      "householdId",
      "sourceId",
      "sourceIncomeId",
      "savingsAllocation",
      "expectedPlanRevision",
      "expectedInboxRevision",
      "expectedReviewRevision",
      "requestId",
    ],
    ["confirmedGrossPay"],
    "paycheck review configure request",
  );
  const savings = savingsAllocation(object.savingsAllocation);
  const confirmedGrossPay =
    object.confirmedGrossPay === undefined
      ? undefined
      : nonnegativeMoney(object.confirmedGrossPay, "confirmedGrossPay");
  if (
    confirmedGrossPay &&
    savings.status !== "not-entered" &&
    confirmedGrossPay.currency !== savings.value.currency
  ) {
    fail("confirmedGrossPay must use the savings allocation currency.");
  }
  return {
    householdId: identifier(object.householdId, "householdId"),
    sourceId: sourceIdentifier(object.sourceId, "sourceId"),
    sourceIncomeId: identifier(object.sourceIncomeId, "sourceIncomeId"),
    savingsAllocation: savings,
    ...(confirmedGrossPay === undefined ? {} : { confirmedGrossPay }),
    expectedPlanRevision: revision(object.expectedPlanRevision, "expectedPlanRevision"),
    expectedInboxRevision: revision(object.expectedInboxRevision, "expectedInboxRevision"),
    expectedReviewRevision: nullableReviewRevision(
      object.expectedReviewRevision,
      "expectedReviewRevision",
    ),
    requestId: identifier(object.requestId, "requestId"),
  };
}

function savingsTreatmentChoice(value: unknown): PaycheckSavingsTreatmentChoice {
  const object = record(value, "savingsTreatment");
  const kind = string(object.kind, "savingsTreatment.kind");
  if (kind === "separate") {
    exactKeys(object, ["kind"], "savingsTreatment");
    return { kind };
  }
  if (kind === "included-in-reserve") {
    exactKeys(object, ["kind", "targetId"], "savingsTreatment");
    return { kind, targetId: identifier(object.targetId, "savingsTreatment.targetId") };
  }
  fail("savingsTreatment.kind must be separate or included-in-reserve.");
}

/** Strictly parses the untrusted public complete-review request. */
export function parseCompletePaycheckReviewRequestInput(
  value: unknown,
): CompletePaycheckReviewRequestInput {
  const object = record(value, "paycheck review complete request");
  exactKeys(
    object,
    [
      "householdId",
      "reviewId",
      "expectedPlanRevision",
      "expectedReviewRevision",
      "proposalId",
      "proposalVersion",
      "requestId",
    ],
    "paycheck review complete request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    reviewId: identifier(object.reviewId, "reviewId"),
    expectedPlanRevision: revision(object.expectedPlanRevision, "expectedPlanRevision"),
    expectedReviewRevision: reviewRevision(object.expectedReviewRevision, "expectedReviewRevision"),
    proposalId: identifier(object.proposalId, "proposalId"),
    proposalVersion: revision(object.proposalVersion, "proposalVersion"),
    requestId: identifier(object.requestId, "requestId"),
  };
}

export function parseRebasePaycheckReviewStrategyRequestInput(
  value: unknown,
): RebasePaycheckReviewStrategyRequestInput {
  const object = record(value, "paycheck strategy proposal request");
  exactKeys(
    object,
    [
      "householdId",
      "reviewId",
      "expectedPlanRevision",
      "expectedReviewRevision",
      "expectedStrategyRevision",
      "proposalId",
      "proposalVersion",
      "requestId",
      "savingsTreatment",
    ],
    "paycheck strategy proposal request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    reviewId: identifier(object.reviewId, "reviewId"),
    expectedPlanRevision: revision(object.expectedPlanRevision, "expectedPlanRevision"),
    expectedReviewRevision: reviewRevision(object.expectedReviewRevision, "expectedReviewRevision"),
    expectedStrategyRevision: reviewRevision(
      object.expectedStrategyRevision,
      "expectedStrategyRevision",
    ),
    proposalId: identifier(object.proposalId, "proposalId"),
    proposalVersion: revision(object.proposalVersion, "proposalVersion"),
    requestId: identifier(object.requestId, "requestId"),
    ...(object.savingsTreatment === undefined
      ? {}
      : { savingsTreatment: savingsTreatmentChoice(object.savingsTreatment) }),
  };
}

export const configurePaycheckReviewRequestInputSchema = Object.freeze({
  parse: parseConfigurePaycheckReviewRequestInput,
});
export const completePaycheckReviewRequestInputSchema = Object.freeze({
  parse: parseCompletePaycheckReviewRequestInput,
});

function savingsAllocation(value: unknown): SetupValue<MoneyDto> {
  const object = record(value, "savingsAllocation");
  const status = string(object.status, "savingsAllocation.status");
  if (status === "not-entered") {
    exactKeys(object, ["status"], "savingsAllocation");
    return { status };
  }
  if (status === "known" || status === "estimated") {
    exactKeys(object, ["status", "value"], "savingsAllocation");
    const amount = money(object.value, "savingsAllocation.value");
    if (BigInt(amount.minor) < 0n) fail("savingsAllocation cannot be negative.");
    return { status, value: amount };
  }
  fail("savingsAllocation.status must be known, estimated, or not-entered.");
}

function money(value: unknown, path: string): MoneyDto {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  const minor = string(object.minor, `${path}.minor`);
  if (!MINOR.test(minor) || minor.replace("-", "").length > MAX_MINOR_DIGITS) {
    fail(`${path}.minor must be a bounded canonical base-10 integer string.`);
  }
  const currency = string(object.currency, `${path}.currency`);
  if (!CURRENCY.test(currency))
    fail(`${path}.currency must be a three-letter uppercase currency code.`);
  return { currency, minor };
}

function nonnegativeMoney(value: unknown, path: string): MoneyDto {
  const amount = money(value, path);
  if (BigInt(amount.minor) < 0n) fail(`${path} cannot be negative.`);
  return amount;
}

function nullableReviewRevision(value: unknown, path: string): number | null {
  return value === null ? null : reviewRevision(value, path);
}

function revision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail(`${path} must be a positive safe integer.`);
  }
  return value;
}

/** A newly configured pure review starts at revision zero. */
function reviewRevision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    fail(`${path} must be a non-negative safe integer.`);
  }
  return value;
}

function identifier(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (parsed.length === 0 || parsed.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER.test(parsed)) {
    fail(`${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`);
  }
  return parsed;
}

function sourceIdentifier(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (
    parsed.trim().length === 0 ||
    parsed.length > MAX_SOURCE_ID_LENGTH ||
    /[\u0000-\u001F\u007F]/.test(parsed)
  ) {
    fail(
      `${path} must be an opaque source identifier of at most ${MAX_SOURCE_ID_LENGTH} characters.`,
    );
  }
  return parsed;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of allowed) if (!(key in value)) fail(`${path}.${key} is required.`);
}

function exactKeysOptional(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(value))
    if (!required.includes(key) && !optional.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required) if (!(key in value)) fail(`${path}.${key} is required.`);
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") fail(`${path} must be a string.`);
  return value;
}

function fail(message: string): never {
  throw new InvalidPaycheckReviewRequestError(message);
}
