import {
  evaluateSellRule,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
  type InvestmentRuleEvaluationDto,
  type SellRuleDto,
} from "./investment-rules.ts";

export type InvestmentDecisionChoice = "keep" | "revisit" | "consider-sale";

/** Immutable, server-derived evidence of a household decision. It is never an order. */
export interface InvestmentDecisionDto {
  readonly id: string;
  readonly ruleId: string;
  readonly ruleRevision: number;
  readonly quoteId: string | null;
  readonly choice: InvestmentDecisionChoice;
  readonly note: string;
  /** Trusted server recording time, used as the evaluation as-of instant. */
  readonly recordedAt: string;
  /** Server freshness policy used to derive this immutable evaluation. */
  readonly maxQuoteAgeSeconds: number;
  readonly lot: InvestmentLotDto;
  readonly rule: SellRuleDto;
  readonly evaluation: InvestmentRuleEvaluationDto;
}

export interface CreateInvestmentDecisionInput {
  readonly id: string;
  readonly ruleRevision: number;
  readonly quoteId: string | null;
  readonly choice: InvestmentDecisionChoice;
  readonly note: string;
  readonly recordedAt: string;
  readonly lot: InvestmentLotDto;
  readonly rule: SellRuleDto;
  readonly quote?: InvestmentQuoteDto;
  readonly maxQuoteAgeSeconds: number;
}

export class InvalidInvestmentDecisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvestmentDecisionError";
  }
}

/**
 * Records an immutable decision snapshot from already-authorized facts. It
 * evaluates but never executes an order, changes a lot, or decrements holdings.
 */
export function createInvestmentDecision(input: CreateInvestmentDecisionInput): InvestmentDecisionDto {
  assertIdentifier(input.id, "Decision");
  if (!Number.isSafeInteger(input.ruleRevision) || input.ruleRevision < 1) {
    throw new InvalidInvestmentDecisionError("Decision rule revision must be a positive safe integer.");
  }
  assertChoice(input.choice);
  assertNote(input.note);
  assertQuoteReference(input.quoteId, input.quote);
  assertMaxQuoteAge(input.maxQuoteAgeSeconds);

  let evaluation: InvestmentRuleEvaluationDto;
  try {
    evaluation = evaluateSellRule({
      rule: input.rule,
      lot: input.lot,
      quote: input.quote,
      evaluatedAt: input.recordedAt,
      maxAgeSeconds: input.maxQuoteAgeSeconds,
    });
  } catch (error) {
    throw new InvalidInvestmentDecisionError(error instanceof Error ? error.message : "Decision evidence is invalid.");
  }
  if (input.choice === "consider-sale" && (evaluation.status !== "met" || evaluation.proposal === null)) {
    throw new InvalidInvestmentDecisionError("Consider-sale requires a fresh met rule evaluation with a sale proposal.");
  }

  return immutable({
    id: input.id,
    ruleId: input.rule.id,
    ruleRevision: input.ruleRevision,
    quoteId: input.quoteId,
    choice: input.choice,
    note: input.note,
    recordedAt: input.recordedAt,
    maxQuoteAgeSeconds: input.maxQuoteAgeSeconds,
    lot: clone(input.lot),
    rule: clone(input.rule),
    evaluation: clone(evaluation),
  });
}

function assertMaxQuoteAge(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new InvalidInvestmentDecisionError("Decision quote age policy must be a non-negative safe number of seconds.");
  }
}

function assertQuoteReference(quoteId: string | null, quote: InvestmentQuoteDto | undefined): void {
  if (quoteId === null) {
    if (quote !== undefined) throw new InvalidInvestmentDecisionError("A quote fact requires a quote id.");
    return;
  }
  assertIdentifier(quoteId, "Quote");
  if (quote === undefined) throw new InvalidInvestmentDecisionError("A quote id requires its immutable quote fact.");
}

function assertIdentifier(value: string, label: string): void {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) || value.length > 128) {
    throw new InvalidInvestmentDecisionError(`${label} id must be a stable identifier of at most 128 characters.`);
  }
}

function assertChoice(value: string): asserts value is InvestmentDecisionChoice {
  if (value !== "keep" && value !== "revisit" && value !== "consider-sale") {
    throw new InvalidInvestmentDecisionError("Decision choice must be keep, revisit, or consider-sale.");
  }
}

function assertNote(value: string): void {
  if (typeof value !== "string" || value.length > 1_000) {
    throw new InvalidInvestmentDecisionError("Decision note must be a string of at most 1000 characters.");
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function immutable<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
