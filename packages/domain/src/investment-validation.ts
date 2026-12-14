import {
  assertInvestmentLot,
  assertInvestmentQuote,
  assertSellRule,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
  type SellRuleDto,
} from "./investment-rules.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_LENGTH = 256;
const MAX_TIMESTAMP_LENGTH = 64;
const MAX_INTEGER_DIGITS = 30;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const INTEGER = /^(?:0|[1-9]\d*)$/;
const CURRENCY = /^[A-Z]{3}$/;

/** Public immutable-lot write request. Authority is always derived by the service boundary. */
export interface SaveInvestmentLotRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly lot: InvestmentLotDto;
}

/** Public quote-observation append request. Quote identity is independent of its source payload. */
export interface AppendInvestmentQuoteRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly id: string;
  readonly quote: InvestmentQuoteDto;
}

/**
 * Public versioned rule write request. Revision zero creates a rule; a later
 * save must name the persisted positive revision it replaces.
 */
export interface SaveSellRuleRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly rule: SellRuleDto;
  readonly expectedRevision: number;
}

export class InvalidInvestmentRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvestmentRequestError";
  }
}

/** Strict parser for untrusted immutable investment-lot write requests. */
export function parseSaveInvestmentLotRequest(value: unknown): SaveInvestmentLotRequest {
  const object = record(value, "investment lot request");
  exactKeys(object, ["householdId", "requestId", "lot"], "investment lot request");
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    lot: lot(object.lot, "lot"),
  };
}

/** Strict parser for untrusted quote-observation append requests. */
export function parseAppendInvestmentQuoteRequest(value: unknown): AppendInvestmentQuoteRequest {
  const object = record(value, "investment quote request");
  exactKeys(object, ["householdId", "requestId", "id", "quote"], "investment quote request");
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    id: identifier(object.id, "id"),
    quote: quote(object.quote, "quote"),
  };
}

/** Strict parser for a declarative, versioned sell-rule write request. */
export function parseSaveSellRuleRequest(value: unknown): SaveSellRuleRequest {
  const object = record(value, "sell rule request");
  exactKeys(object, ["householdId", "requestId", "rule", "expectedRevision"], "sell rule request");
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    rule: sellRule(object.rule, "rule"),
    expectedRevision: revision(object.expectedRevision, "expectedRevision"),
  };
}

export const saveInvestmentLotRequestSchema = Object.freeze({ parse: parseSaveInvestmentLotRequest });
export const appendInvestmentQuoteRequestSchema = Object.freeze({ parse: parseAppendInvestmentQuoteRequest });
export const saveSellRuleRequestSchema = Object.freeze({ parse: parseSaveSellRuleRequest });

function lot(value: unknown, path: string): InvestmentLotDto {
  const object = record(value, path);
  exactKeys(object, ["id", "assetId", "acquiredOn", "quantity", "costBasis"], path);
  const parsed = {
    id: identifier(object.id, `${path}.id`),
    assetId: identifier(object.assetId, `${path}.assetId`),
    acquiredOn: date(object.acquiredOn, `${path}.acquiredOn`),
    quantity: quantity(object.quantity, `${path}.quantity`),
    costBasis: money(object.costBasis, `${path}.costBasis`),
  } satisfies InvestmentLotDto;
  validate(() => assertInvestmentLot(parsed));
  return parsed;
}

function quote(value: unknown, path: string): InvestmentQuoteDto {
  const object = record(value, path);
  exactKeys(object, ["assetId", "unitPrice", "observedAt", "source", "delayed"], path);
  const parsed = {
    assetId: identifier(object.assetId, `${path}.assetId`),
    unitPrice: unitPrice(object.unitPrice, `${path}.unitPrice`),
    observedAt: timestamp(object.observedAt, `${path}.observedAt`),
    source: source(object.source, `${path}.source`),
    delayed: boolean(object.delayed, `${path}.delayed`),
  } satisfies InvestmentQuoteDto;
  validate(() => assertInvestmentQuote(parsed));
  return parsed;
}

function sellRule(value: unknown, path: string): SellRuleDto {
  const object = record(value, path);
  const kind = string(object.kind, `${path}.kind`);
  if (kind === "price-above" || kind === "price-below") {
    exactKeys(object, ["id", "lotId", "kind", "threshold", "sellFractionBps"], path);
    const parsed = {
      id: identifier(object.id, `${path}.id`),
      lotId: identifier(object.lotId, `${path}.lotId`),
      kind,
      threshold: unitPrice(object.threshold, `${path}.threshold`),
      sellFractionBps: bps(object.sellFractionBps, `${path}.sellFractionBps`),
    } satisfies SellRuleDto;
    validate(() => assertSellRule(parsed));
    return parsed;
  }
  if (kind === "cost-basis-multiple") {
    exactKeys(object, ["id", "lotId", "kind", "multipleBps", "sellFractionBps"], path);
    const parsed = {
      id: identifier(object.id, `${path}.id`),
      lotId: identifier(object.lotId, `${path}.lotId`),
      kind,
      multipleBps: bps(object.multipleBps, `${path}.multipleBps`),
      sellFractionBps: bps(object.sellFractionBps, `${path}.sellFractionBps`),
    } satisfies SellRuleDto;
    validate(() => assertSellRule(parsed));
    return parsed;
  }
  fail(`${path}.kind must be price-above, price-below, or cost-basis-multiple.`);
}

function quantity(value: unknown, path: string): InvestmentLotDto["quantity"] {
  const object = record(value, path);
  exactKeys(object, ["atoms", "scale"], path);
  return { atoms: nonnegativeInteger(object.atoms, `${path}.atoms`), scale: scale(object.scale, `${path}.scale`) };
}

function unitPrice(value: unknown, path: string): InvestmentQuoteDto["unitPrice"] {
  const object = record(value, path);
  exactKeys(object, ["currency", "minorAtoms", "scale"], path);
  return {
    currency: currency(object.currency, `${path}.currency`),
    minorAtoms: nonnegativeInteger(object.minorAtoms, `${path}.minorAtoms`),
    scale: scale(object.scale, `${path}.scale`),
  };
}

function money(value: unknown, path: string): InvestmentLotDto["costBasis"] {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  return { currency: currency(object.currency, `${path}.currency`), minor: nonnegativeInteger(object.minor, `${path}.minor`) };
}

function date(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)) fail(`${path} must be a YYYY-MM-DD date.`);
  return parsed;
}

function timestamp(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (parsed.length > MAX_TIMESTAMP_LENGTH || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(parsed)) {
    fail(`${path} must be a bounded RFC 3339 instant with an explicit timezone.`);
  }
  return parsed;
}

function currency(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (!CURRENCY.test(parsed)) fail(`${path} must be an uppercase three-letter currency code.`);
  return parsed;
}

function nonnegativeInteger(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (!INTEGER.test(parsed) || parsed.length > MAX_INTEGER_DIGITS) {
    fail(`${path} must be a bounded canonical non-negative integer string.`);
  }
  return parsed;
}

function scale(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 18) {
    fail(`${path} must be an integer from 0 through 18.`);
  }
  return value;
}

function bps(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 1_000_000) {
    fail(`${path} must be a positive bounded basis-point integer.`);
  }
  return value;
}

function revision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    fail(`${path} must be a non-negative safe integer; use 0 to create a new rule.`);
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

function source(value: unknown, path: string): string {
  const parsed = string(value, path);
  if (parsed.trim().length === 0 || parsed.length > MAX_SOURCE_LENGTH || /[\u0000-\u001F\u007F]/.test(parsed)) {
    fail(`${path} must be a non-empty bounded source string.`);
  }
  return parsed;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, required: readonly string[], path: string): void {
  for (const key of Object.keys(value)) if (!required.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required) if (!(key in value)) fail(`${path}.${key} is required.`);
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") fail(`${path} must be a string.`);
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(`${path} must be a boolean.`);
  return value;
}

function validate(check: () => void): void {
  try {
    check();
  } catch (error) {
    fail(error instanceof Error ? error.message : "Investment value is invalid.");
  }
}

function fail(message: string): never {
  throw new InvalidInvestmentRequestError(message);
}
