import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CURRENCY = /^[A-Z]{3}$/;
const INTEGER = /^(?:0|[1-9]\d*)$/;
const PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

export interface CreditCardStatement {
  readonly accountId: string;
  readonly asOfOn: string;
  readonly balance: MoneyDto;
  readonly annualAprPercent: string;
  readonly minimumPayment: MoneyDto;
  readonly nextPaymentOn: string;
  readonly source: string;
}

export interface SaveCreditCardStatementRequest {
  readonly householdId: string;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly statement: CreditCardStatement;
}

export class InvalidCreditCardStatementRequestError extends TypeError {}

export function parseSaveCreditCardStatementRequest(
  value: unknown,
): SaveCreditCardStatementRequest {
  const root = record(value, "request");
  keys(root, ["householdId", "expectedRevision", "requestId", "statement"], "request");
  const statement = record(root.statement, "statement");
  keys(
    statement,
    [
      "accountId",
      "asOfOn",
      "balance",
      "annualAprPercent",
      "minimumPayment",
      "nextPaymentOn",
      "source",
    ],
    "statement",
  );
  const balance = money(statement.balance, "statement.balance");
  const minimumPayment = money(statement.minimumPayment, "statement.minimumPayment");
  if (balance.currency !== minimumPayment.currency)
    fail("Statement amounts must use the same currency.");
  const asOfOn = date(statement.asOfOn, "statement.asOfOn");
  const nextPaymentOn = date(statement.nextPaymentOn, "statement.nextPaymentOn");
  if (nextPaymentOn <= asOfOn || dayDistance(asOfOn, nextPaymentOn) > 62)
    fail("nextPaymentOn must be after asOfOn and no more than 62 days later.");
  const apr = statement.annualAprPercent;
  if (typeof apr !== "string")
    fail("statement.annualAprPercent must be a canonical decimal percent.");
  const match = PERCENT.exec(apr);
  if (!match || apr.length > 10 || (match[1] !== undefined && match[1].endsWith("0")))
    fail("statement.annualAprPercent must be canonical with at most six fractional digits.");
  const [whole, fraction = ""] = apr.split(".");
  if (Number(whole) > 100 || (whole === "100" && fraction.length))
    fail("statement.annualAprPercent must be from 0 through 100.");
  return Object.freeze({
    householdId: identifier(root.householdId, "householdId"),
    expectedRevision: revision(root.expectedRevision),
    requestId: identifier(root.requestId, "requestId"),
    statement: Object.freeze({
      accountId: identifier(statement.accountId, "statement.accountId"),
      asOfOn,
      balance,
      annualAprPercent: apr,
      minimumPayment,
      nextPaymentOn,
      source: source(statement.source),
    }),
  });
}

function money(value: unknown, path: string): MoneyDto {
  const dto = record(value, path);
  keys(dto, ["currency", "minor"], path);
  if (typeof dto.currency !== "string" || !CURRENCY.test(dto.currency))
    fail(`${path}.currency must be an uppercase three-letter currency.`);
  if (typeof dto.minor !== "string" || dto.minor.length > 30 || !INTEGER.test(dto.minor))
    fail(`${path}.minor must be a canonical nonnegative integer.`);
  return Object.freeze({ currency: dto.currency, minor: dto.minor });
}
function source(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 256 ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    fail("statement.source must be non-empty text of at most 256 characters.");
  return value;
}
function date(value: unknown, path: string): string {
  if (typeof value !== "string" || !isCalendarDate(value))
    fail(`${path} must be a real YYYY-MM-DD date.`);
  return value;
}
function identifier(value: unknown, path: string): string {
  if (typeof value !== "string" || !IDENTIFIER.test(value))
    fail(`${path} must be a stable identifier.`);
  return value;
}
function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    fail("expectedRevision must be a nonnegative safe integer.");
  return value;
}
function record(value: unknown, path: string): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, expected: readonly string[], path: string): void {
  for (const key of Object.keys(value))
    if (!expected.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of expected) if (!Object.hasOwn(value, key)) fail(`${path}.${key} is required.`);
}
function dayDistance(a: string, b: string): number {
  return (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
}
function fail(message: string): never {
  throw new InvalidCreditCardStatementRequestError(message);
}
