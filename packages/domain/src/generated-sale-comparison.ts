import type { GoalCoverageResult, GoalPolicySnapshotDto } from "./goal-policy.ts";
import type { InvestmentLotDto, InvestmentQuoteDto, SellRuleDto } from "./investment-rules.ts";
import type { FixedQuantityDto } from "./investment-rules.ts";
import type { MoneyDto } from "./money.ts";
import { moneyFromDto } from "./money.ts";
import type { InvestmentCoveragePolicy } from "./investment-coverage-policy.ts";
import type { SaleGoalCoverageDto } from "./sale-goal-coverage.ts";
import type { SaleTaxEstimateResult } from "./sale-tax-estimate.ts";
import type { LotSaleEconomicsDto } from "./lot-sale-economics.ts";
import type { TaxLotMetadataDto } from "./tax-lot-metadata.ts";
import type { TaxAssumptionSetDto } from "./tax-assumptions.ts";
import { isCalendarDate } from "./schedules.ts";

export type GeneratedSaleComparisonActor = Readonly<{ issuer: string; subject: string }>;
type GeneratedSaleComparisonCommon = Readonly<{
  householdId: string;
  requestId: string;
  quoteId: string;
  lotId: string;
  saleOn: string;
  fees: MoneyDto;
}>;
export type GeneratedSaleComparisonInput = GeneratedSaleComparisonCommon &
  (
    | Readonly<{ ruleId: string; expectedRuleRevision: number }>
    | Readonly<{ ruleId: null; expectedRuleRevision: null; saleQuantity: FixedQuantityDto }>
  );
export type GeneratedSaleComparisonEvidence = Readonly<{
  rule: SellRuleDto | null;
  quote: InvestmentQuoteDto;
  lot: InvestmentLotDto;
  tax: TaxAssumptionSetDto;
  taxLotMetadata: TaxLotMetadataDto;
  metadataRevision: number;
  assumptionsRevision: number;
  evaluatedAt: string;
  goal: GoalPolicySnapshotDto | null;
  /** New comparisons capture the explicit Plan coverage policy; older rows omit this field. */
  savedMortgageCoverage?: GeneratedSavedMortgageCoverageEvidence;
}>;
export type GeneratedSavedMortgageCoverageEvidence = Readonly<{
  strategyRevision: number | null;
  policy: InvestmentCoveragePolicy | null;
  mortgage: Readonly<{
    id: string;
    revision: number | null;
    asOfOn: string;
    principal: MoneyDto;
  }> | null;
  goalRevision: number | null;
  evaluatedAt: string | null;
  saleOn: string | null;
  /** Each selected-lot input and its source versions are retained separately. */
  entries: readonly Readonly<{
    lotId: string;
    status: "excluded" | "unavailable" | "estimated";
    reason?: string;
    quantity: import("./investment-rules.ts").FixedQuantityDto | null;
    economics: LotSaleEconomicsDto | null;
    tax: SaleTaxEstimateResult | null;
    provenance: Readonly<{
      quoteId: string;
      quoteObservedAt: string;
      metadataRevision: number;
      taxAssumptionsId: string;
      taxAssumptionsRevision: number;
      ruleId: string | null;
      ruleRevision: number | null;
    }> | null;
  }>[];
}>;
export type GeneratedSavedMortgageCoverageResult = Readonly<{
  status: "unconfigured" | "unavailable" | "estimated";
  reason: string | null;
  grossProceeds: MoneyDto | null;
  fees: MoneyDto | null;
  totalTax: MoneyDto | null;
  netProceeds: MoneyDto | null;
  coverage: SaleGoalCoverageDto | null;
}>;
export type GeneratedSalePolicyParticipation = Readonly<{
  status: "unconfigured" | "policy-unavailable" | "not-selected" | "selected-lot";
  quantity: InvestmentCoveragePolicy["selections"][number]["quantity"] | null;
  ruleMatches: boolean | null;
}>;
export type GeneratedGoalComparison = Readonly<{
  revision: number;
  asOfOn: string;
  alternatives: readonly Readonly<{
    id: string;
    label: string;
    priority: number;
    result:
      | GoalCoverageResult
      | {
          status: "unavailable";
          reason: "currency-mismatch" | "negative-proceeds" | "mortgage-statement-unavailable";
        };
  }>[];
}>;
export type GeneratedSaleComparisonResult = Readonly<{
  estimate: SaleTaxEstimateResult;
  economics: LotSaleEconomicsDto;
  goalComparison: GeneratedGoalComparison | null;
  /** Aggregate Plan coverage is independent of this comparison's one selected lot. */
  savedMortgageCoverage?: GeneratedSavedMortgageCoverageResult;
  /** States whether this comparison's lot is one of the household's configured coverage lots. */
  savedPolicyParticipation?: GeneratedSalePolicyParticipation;
}>;
export type GeneratedSaleComparisonDto = Readonly<{
  id: string;
  householdId: string;
  requestId: string;
  calculationVersion: string;
  recordedAt: string;
  input: GeneratedSaleComparisonInput;
  evidence: GeneratedSaleComparisonEvidence;
  result: GeneratedSaleComparisonResult;
}>;

export function canonicalGeneratedComparisonInput(input: GeneratedSaleComparisonInput): string {
  const legacy = {
    fees: { currency: input.fees.currency, minor: input.fees.minor },
    householdId: input.householdId,
    lotId: input.lotId,
    quoteId: input.quoteId,
    requestId: input.requestId,
    ruleId: input.ruleId,
    expectedRuleRevision: input.expectedRuleRevision,
    saleOn: input.saleOn,
  };
  return JSON.stringify(
    "saleQuantity" in input ? { ...legacy, saleQuantity: input.saleQuantity } : legacy,
  );
}
export function validateGeneratedSaleComparisonInput(
  input: unknown,
): asserts input is GeneratedSaleComparisonInput {
  if (!isRecord(input)) throw new TypeError("Invalid comparison.");
  const explicit = input.ruleId === null && input.expectedRuleRevision === null;
  exactKeys(
    input,
    explicit
      ? [
          "householdId",
          "requestId",
          "ruleId",
          "expectedRuleRevision",
          "saleQuantity",
          "quoteId",
          "lotId",
          "saleOn",
          "fees",
        ]
      : [
          "householdId",
          "requestId",
          "ruleId",
          "expectedRuleRevision",
          "quoteId",
          "lotId",
          "saleOn",
          "fees",
        ],
    "comparison",
  );
  for (const label of ["householdId", "requestId", "quoteId", "lotId"] as const)
    identifier(input[label], label);
  if (explicit) {
    if (!isRecord(input.saleQuantity)) throw new TypeError("Sale quantity is invalid.");
    exactKeys(input.saleQuantity, ["atoms", "scale"], "sale quantity");
    if (
      typeof input.saleQuantity.atoms !== "string" ||
      !/^[1-9]\d{0,35}$/.test(input.saleQuantity.atoms) ||
      typeof input.saleQuantity.scale !== "number" ||
      !Number.isSafeInteger(input.saleQuantity.scale) ||
      input.saleQuantity.scale < 0 ||
      input.saleQuantity.scale > 18
    )
      throw new TypeError("Sale quantity is invalid.");
  } else {
    identifier(input.ruleId, "ruleId");
    if (
      typeof input.expectedRuleRevision !== "number" ||
      !Number.isSafeInteger(input.expectedRuleRevision) ||
      input.expectedRuleRevision < 1
    )
      throw new TypeError("Expected rule revision is invalid.");
  }
  if (typeof input.saleOn !== "string" || !isCalendarDate(input.saleOn))
    throw new TypeError("Sale date is invalid.");
  if (!isRecord(input.fees)) throw new TypeError("Fees are invalid.");
  exactKeys(input.fees, ["currency", "minor"], "fees");
  if (typeof input.fees.currency !== "string" || typeof input.fees.minor !== "string")
    throw new TypeError("Fees are invalid.");
  if (!/^[A-Z]{3}$/.test(input.fees.currency) || !/^(?:0|[1-9]\d*)$/.test(input.fees.minor))
    throw new TypeError("Fees are invalid.");
  moneyFromDto({ currency: input.fees.currency, minor: input.fees.minor });
}
function identifier(value: unknown, label: string): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
}
function exactKeys(value: object, keys: readonly string[], label: string): void {
  const actual = Object.keys(value);
  if (actual.some((key) => !keys.includes(key)) || keys.some((key) => !actual.includes(key)))
    throw new TypeError(`${label} fields are invalid.`);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
