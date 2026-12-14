import type { MoneyDto } from "./money.ts";
import type { SetupPayPeriodPreviewDto } from "./setup.ts";
import { isMillisecondInstant } from "./instant.ts";
import { isCalendarDate } from "./schedules.ts";

export const OFFLINE_PLAN_MAX_BYTES = 256 * 1024;

export type OfflinePlanProjection = Readonly<{
  setupRevision: number;
  completedAt: string;
  source: Readonly<{ asOf: string }>;
  preview: Readonly<{
    status: SetupPayPeriodPreviewDto["status"];
    period: SetupPayPeriodPreviewDto["period"];
    nextExpectedPaydayOn: string | null;
    reserved: MoneyDto | null;
    safeToSpend: MoneyDto | null;
  }>;
}>;

export function projectOfflinePlan(
  input: Readonly<{
    setupRevision: number;
    completedAt: string;
    source: Readonly<{ asOf: string }>;
    preview: Pick<
      SetupPayPeriodPreviewDto,
      "status" | "period" | "nextExpectedPaydayOn" | "reserved" | "safeToSpend"
    >;
  }>,
): OfflinePlanProjection {
  const projection: OfflinePlanProjection = {
    setupRevision: input.setupRevision,
    completedAt: input.completedAt,
    source: { asOf: input.source.asOf },
    preview: {
      status: input.preview.status,
      period: input.preview.period
        ? { startsOn: input.preview.period.startsOn, endsOn: input.preview.period.endsOn }
        : null,
      nextExpectedPaydayOn: input.preview.nextExpectedPaydayOn,
      reserved: input.preview.reserved
        ? { currency: input.preview.reserved.currency, minor: input.preview.reserved.minor }
        : null,
      safeToSpend: input.preview.safeToSpend
        ? { currency: input.preview.safeToSpend.currency, minor: input.preview.safeToSpend.minor }
        : null,
    },
  };
  validateOfflinePlan(projection);
  return projection;
}

export function encodeOfflinePlan(value: OfflinePlanProjection): Uint8Array {
  validateOfflinePlan(value);
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  if (encoded.byteLength > OFFLINE_PLAN_MAX_BYTES)
    throw new RangeError("Offline plan is too large.");
  return encoded;
}

export function decodeOfflinePlan(bytes: Uint8Array): OfflinePlanProjection {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Offline plan bytes are invalid.");
  if (bytes.byteLength > OFFLINE_PLAN_MAX_BYTES) throw new RangeError("Offline plan is too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new TypeError("Offline plan is not valid JSON.");
  }
  validateOfflinePlan(parsed);
  return parsed;
}

export function validateOfflinePlan(value: unknown): asserts value is OfflinePlanProjection {
  objectKeys(value, ["setupRevision", "completedAt", "source", "preview"]);
  const plan = value as Record<string, unknown>;
  if (!Number.isSafeInteger(plan.setupRevision) || (plan.setupRevision as number) < 0)
    throw new TypeError("Setup revision is invalid.");
  instant(plan.completedAt, "completedAt");
  objectKeys(plan.source, ["asOf"]);
  date((plan.source as Record<string, unknown>).asOf, "source.asOf");
  objectKeys(plan.preview, ["status", "period", "nextExpectedPaydayOn", "reserved", "safeToSpend"]);
  const preview = plan.preview as Record<string, unknown>;
  if (
    preview.status !== "incomplete" &&
    preview.status !== "estimated" &&
    preview.status !== "ready"
  )
    throw new TypeError("Preview status is invalid.");
  if (preview.period !== null) {
    objectKeys(preview.period, ["startsOn", "endsOn"]);
    date((preview.period as Record<string, unknown>).startsOn, "period.startsOn");
    date((preview.period as Record<string, unknown>).endsOn, "period.endsOn");
    if (
      (preview.period as Record<string, string>).startsOn >
      (preview.period as Record<string, string>).endsOn
    )
      throw new TypeError("period is reversed.");
  }
  if (preview.nextExpectedPaydayOn !== null)
    date(preview.nextExpectedPaydayOn, "nextExpectedPaydayOn");
  moneyOrNull(preview.reserved, "reserved", false);
  moneyOrNull(preview.safeToSpend, "safeToSpend", true);
  if (preview.reserved !== null && preview.safeToSpend !== null) {
    const reservedCurrency = (preview.reserved as Record<string, string>).currency;
    if (reservedCurrency !== (preview.safeToSpend as Record<string, string>).currency)
      throw new TypeError("Known money currencies must match.");
  }
}

function objectKeys(
  value: unknown,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Offline plan object is invalid.");
  const actual = Object.keys(value);
  if (actual.length !== keys.length || actual.some((key) => !keys.includes(key)))
    throw new TypeError("Offline plan contains unexpected fields.");
}
function date(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !isCalendarDate(value))
    throw new TypeError(`${label} is invalid.`);
}
function instant(value: unknown, label: string): asserts value is string {
  if (!isMillisecondInstant(value)) throw new TypeError(`${label} is invalid.`);
}
function moneyOrNull(value: unknown, label: string, signed: boolean): void {
  if (value === null) return;
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} is invalid.`);
  objectKeys(value, ["currency", "minor"]);
  const money = value as Record<string, unknown>;
  if (typeof money.currency !== "string" || !/^[A-Z]{3}$/.test(money.currency))
    throw new TypeError(`${label} currency is invalid.`);
  const pattern = signed ? /^(?:0|-[1-9]\d*|[1-9]\d*)$/ : /^(?:0|[1-9]\d*)$/;
  if (typeof money.minor !== "string" || money.minor.length > 60 || !pattern.test(money.minor))
    throw new TypeError(`${label} amount is invalid.`);
}
