import type {
  LedgerClassification,
  LedgerPairDto,
  LedgerPostingStatus,
  LedgerSourceTransactionDto,
  ReconcileLedgerImportInput,
} from "./ledger-reconciliation.ts";
import type { MoneyDto } from "./money.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_ID_LENGTH = 256;
const MAX_NAME_LENGTH = 256;
const MAX_TIMESTAMP_LENGTH = 64;
const MAX_TRANSACTIONS = 1_000;
const MAX_PAIRS = 500;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const MINOR = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;

export type LedgerAccountKind = "checking" | "savings" | "credit" | "investment" | "cash";

/** Trusted household scope is still derived from the session by the service boundary. */
export interface ImportLedgerRequestInput extends ReconcileLedgerImportInput {
  readonly householdId: string;
  /** Stable caller-supplied idempotency key; the service persists its outcome. */
  readonly requestId: string;
}

/** Account creation has no credential, provider-token, or actor fields. */
export interface CreateLedgerAccountInput {
  readonly householdId: string;
  readonly requestId: string;
  readonly name: string;
  readonly kind: LedgerAccountKind;
  readonly currency: string;
}

export class InvalidLedgerRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLedgerRequestError";
  }
}

/** Strict parser for untrusted manual/import ledger requests. */
export function parseImportLedgerRequestInput(value: unknown): ImportLedgerRequestInput {
  const object = record(value, "ledger import request");
  exactKeys(object, ["householdId", "requestId", "transactions", "pairs"], "ledger import request");
  const transactions = arrayOf(object.transactions, "transactions", MAX_TRANSACTIONS, transaction);
  const pairs = arrayOf(object.pairs, "pairs", MAX_PAIRS, pair);
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    transactions,
    pairs,
  };
}

/** Strict parser for account creation requests. */
export function parseCreateLedgerAccountInput(value: unknown): CreateLedgerAccountInput {
  const object = record(value, "ledger account create request");
  exactKeys(
    object,
    ["householdId", "requestId", "name", "kind", "currency"],
    "ledger account create request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    name: name(object.name, "name"),
    kind: accountKind(object.kind, "kind"),
    currency: currency(object.currency, "currency"),
  };
}

export const importLedgerRequestInputSchema = Object.freeze({
  parse: parseImportLedgerRequestInput,
});
export const createLedgerAccountInputSchema = Object.freeze({
  parse: parseCreateLedgerAccountInput,
});

function transaction(value: unknown, path: string): LedgerSourceTransactionDto {
  const object = record(value, path);
  exactKeys(
    object,
    ["sourceId", "accountId", "postedAt", "amount", "status", "classification"],
    path,
    ["supersedesSourceId"],
  );
  const supersedesSourceId =
    "supersedesSourceId" in object
      ? sourceIdentifier(object.supersedesSourceId, `${path}.supersedesSourceId`)
      : undefined;
  return {
    sourceId: sourceIdentifier(object.sourceId, `${path}.sourceId`),
    accountId: identifier(object.accountId, `${path}.accountId`),
    postedAt: isoTimestamp(object.postedAt, `${path}.postedAt`),
    amount: money(object.amount, `${path}.amount`),
    status: postingStatus(object.status, `${path}.status`),
    classification: classification(object.classification, `${path}.classification`),
    ...(supersedesSourceId === undefined ? {} : { supersedesSourceId }),
  };
}

function pair(value: unknown, path: string): LedgerPairDto {
  const object = record(value, path);
  exactKeys(object, ["id", "kind", "debitSourceId", "creditSourceId"], path);
  const kind = string(object.kind, `${path}.kind`);
  if (kind !== "transfer" && kind !== "card-repayment") {
    fail(`${path}.kind must be transfer or card-repayment.`);
  }
  return {
    id: identifier(object.id, `${path}.id`),
    kind,
    debitSourceId: sourceIdentifier(object.debitSourceId, `${path}.debitSourceId`),
    creditSourceId: sourceIdentifier(object.creditSourceId, `${path}.creditSourceId`),
  };
}

function money(value: unknown, path: string): MoneyDto {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  const minor = string(object.minor, `${path}.minor`);
  if (!MINOR.test(minor)) fail(`${path}.minor must be a canonical base-10 integer string.`);
  return { currency: currency(object.currency, `${path}.currency`), minor };
}

function postingStatus(value: unknown, path: string): LedgerPostingStatus {
  const status = string(value, path);
  if (status !== "pending" && status !== "posted") fail(`${path} must be pending or posted.`);
  return status;
}

function classification(value: unknown, path: string): LedgerClassification {
  const parsed = string(value, path);
  if (
    parsed !== "purchase" &&
    parsed !== "refund" &&
    parsed !== "income" &&
    parsed !== "paycheck" &&
    parsed !== "opening-balance" &&
    parsed !== "transfer" &&
    parsed !== "card-repayment"
  ) {
    fail(`${path} is not a supported ledger classification.`);
  }
  return parsed;
}

function accountKind(value: unknown, path: string): LedgerAccountKind {
  const kind = string(value, path);
  if (
    kind !== "checking" &&
    kind !== "savings" &&
    kind !== "credit" &&
    kind !== "investment" &&
    kind !== "cash"
  ) {
    fail(`${path} must be checking, savings, credit, investment, or cash.`);
  }
  return kind;
}

function isoTimestamp(value: unknown, path: string): string {
  const timestamp = string(value, path);
  if (timestamp.length > MAX_TIMESTAMP_LENGTH)
    fail(`${path} must be at most ${MAX_TIMESTAMP_LENGTH} characters.`);
  const parts =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(
      timestamp,
    );
  if (parts === null || !isCalendarDate(parts[1]!))
    fail(`${path} must be an ISO timestamp with an explicit timezone.`);
  const hour = Number(parts[2]);
  const minute = Number(parts[3]);
  const second = Number(parts[4]);
  if (hour > 23 || minute > 59 || second > 59) fail(`${path} must contain a real clock time.`);
  if (parts[5] !== "Z") {
    const offsetHour = Number(parts[5]!.slice(1, 3));
    const offsetMinute = Number(parts[5]!.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) fail(`${path} must contain a valid timezone offset.`);
  }
  return timestamp;
}

function currency(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (!CURRENCY.test(parsed)) fail(`${path} must be a three-letter uppercase currency code.`);
  return parsed;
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
    fail(`${path} must be a source identifier of at most ${MAX_SOURCE_ID_LENGTH} characters.`);
  }
  return parsed;
}

function name(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (parsed.trim().length === 0 || parsed.length > MAX_NAME_LENGTH) {
    fail(`${path} must be non-empty and at most ${MAX_NAME_LENGTH} characters.`);
  }
  return parsed;
}

function arrayOf<T>(
  value: unknown,
  path: string,
  maximum: number,
  parse: (value: unknown, path: string) => T,
): readonly T[] {
  if (!Array.isArray(value)) fail(`${path} must be an array.`);
  if (value.length > maximum) fail(`${path} must contain at most ${maximum} items.`);
  return value.map((item, index) => parse(item, `${path}[${index}]`));
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  path: string,
  optional: readonly string[] = [],
): void {
  const allowed = [...required, ...optional];
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required) if (!(key in value)) fail(`${path}.${key} is required.`);
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") fail(`${path} must be a string.`);
  return value;
}

function fail(message: string): never {
  throw new InvalidLedgerRequestError(message);
}
