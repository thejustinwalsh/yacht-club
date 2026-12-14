import type { InvestmentDecisionChoice } from "./investment-decisions.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_NOTE_LENGTH = 1_000;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/** Public decision write input. Server identity, evidence, and recording time are not client fields. */
export interface RecordInvestmentDecisionRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly id: string;
  readonly ruleId: string;
  readonly expectedRuleRevision: number;
  readonly quoteId: string | null;
  readonly choice: InvestmentDecisionChoice;
  readonly note: string;
}

export class InvalidInvestmentDecisionRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvestmentDecisionRequestError";
  }
}

/** Strict parser for an untrusted evidence-only investment decision request. */
export function parseRecordInvestmentDecisionRequest(value: unknown): RecordInvestmentDecisionRequest {
  const object = record(value, "investment decision request");
  exactKeys(object, ["householdId", "requestId", "id", "ruleId", "expectedRuleRevision", "quoteId", "choice", "note"], "investment decision request");
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    id: identifier(object.id, "id"),
    ruleId: identifier(object.ruleId, "ruleId"),
    expectedRuleRevision: ruleRevision(object.expectedRuleRevision, "expectedRuleRevision"),
    quoteId: object.quoteId === null ? null : identifier(object.quoteId, "quoteId"),
    choice: choice(object.choice, "choice"),
    note: note(object.note, "note"),
  };
}

export const recordInvestmentDecisionRequestSchema = Object.freeze({ parse: parseRecordInvestmentDecisionRequest });

function identifier(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER.test(value)) {
    fail(`${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`);
  }
  return value;
}

function ruleRevision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail(`${path} must be a positive safe integer.`);
  }
  return value;
}

function choice(value: unknown, path: string): InvestmentDecisionChoice {
  if (value !== "keep" && value !== "revisit" && value !== "consider-sale") {
    fail(`${path} must be keep, revisit, or consider-sale.`);
  }
  return value;
}

function note(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length > MAX_NOTE_LENGTH) {
    fail(`${path} must be a string of at most ${MAX_NOTE_LENGTH} characters.`);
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
  for (const key of required) if (!(key in value)) fail(`${path}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidInvestmentDecisionRequestError(message);
}
