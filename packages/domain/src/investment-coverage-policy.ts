import type { MoneyDto } from "./money.ts";

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;
const MAX_IDENTIFIER_LENGTH = 128;
const MAX_MINOR_DIGITS = 30;
const MAX_SELECTIONS = 128;

export type InvestmentCoveragePolicy = Readonly<{
  mortgageId: string;
  goalId: string;
  selections: readonly Readonly<{
    lotId: string;
    quantity: Readonly<{ kind: "full-lot" } | { kind: "sell-rule"; ruleId: string }>;
    taxAssumptionsId: string;
    fees: MoneyDto | null;
  }>[];
}>;

export class InvalidInvestmentCoveragePolicyError extends TypeError {
  override name = "InvalidInvestmentCoveragePolicyError";
}

/** Parses an explicit coverage policy without filling in omitted assumptions. */
export function parseInvestmentCoveragePolicy(value: unknown): InvestmentCoveragePolicy {
  const object = record(value, "investment coverage policy");
  exactKeys(object, ["mortgageId", "goalId", "selections"], "investment coverage policy");
  if (!Array.isArray(object.selections) || object.selections.length === 0 || object.selections.length > MAX_SELECTIONS)
    fail(`selections must contain between 1 and ${MAX_SELECTIONS} entries.`);

  const lotIds = new Set<string>();
  const selections = object.selections.map((value, index) => {
    const label = `selections[${index}]`;
    const selection = record(value, label);
    exactKeys(selection, ["lotId", "quantity", "taxAssumptionsId", "fees"], label);
    const lotId = identifier(selection.lotId, `${label}.lotId`);
    if (lotIds.has(lotId)) fail("Each lot may appear only once in a coverage policy.");
    lotIds.add(lotId);
    const quantityObject = record(selection.quantity, `${label}.quantity`);
    if (quantityObject.kind === "full-lot") {
      exactKeys(quantityObject, ["kind"], `${label}.quantity`);
      return {
        lotId,
        quantity: { kind: "full-lot" as const },
        taxAssumptionsId: identifier(selection.taxAssumptionsId, `${label}.taxAssumptionsId`),
        fees: selection.fees === null ? null : money(selection.fees, `${label}.fees`),
      };
    }
    if (quantityObject.kind === "sell-rule") {
      exactKeys(quantityObject, ["kind", "ruleId"], `${label}.quantity`);
      return {
        lotId,
        quantity: {
          kind: "sell-rule" as const,
          ruleId: identifier(quantityObject.ruleId, `${label}.quantity.ruleId`),
        },
        taxAssumptionsId: identifier(selection.taxAssumptionsId, `${label}.taxAssumptionsId`),
        fees: selection.fees === null ? null : money(selection.fees, `${label}.fees`),
      };
    }
    return fail(`${label}.quantity.kind must be full-lot or sell-rule.`);
  });

  return {
    mortgageId: identifier(object.mortgageId, "mortgageId"),
    goalId: identifier(object.goalId, "goalId"),
    selections,
  };
}

/** Checks the policy's amounts against the household currency. */
export function validateInvestmentCoveragePolicy(
  value: InvestmentCoveragePolicy,
  currency: string,
): void {
  if (typeof currency !== "string" || !CURRENCY.test(currency))
    fail("currency must be an uppercase ISO currency code.");
  const policy = parseInvestmentCoveragePolicy(value);
  for (const [index, selection] of policy.selections.entries()) {
    if (selection.fees !== null && selection.fees.currency !== currency)
      fail(`selections[${index}].fees must use household currency ${currency}.`);
  }
}

function money(value: unknown, label: string): MoneyDto {
  const object = record(value, label);
  exactKeys(object, ["currency", "minor"], label);
  if (typeof object.currency !== "string" || !CURRENCY.test(object.currency))
    fail(`${label}.currency must be an uppercase ISO currency code.`);
  if (
    typeof object.minor !== "string" ||
    object.minor.length > MAX_MINOR_DIGITS ||
    !NONNEGATIVE_INTEGER.test(object.minor)
  ) fail(`${label}.minor must be a canonical nonnegative integer.`);
  return { currency: object.currency, minor: object.minor };
}

function identifier(value: unknown, label: string): string {
  if (
    typeof value !== "string" || value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER.test(value)
  ) fail(`${label} must be a bounded identifier.`);
  return value;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return fail(`${label} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    return fail(`${label} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${label}.${key} is not allowed.`);
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(`${label}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidInvestmentCoveragePolicyError(message);
}
