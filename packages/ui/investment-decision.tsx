import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import type {
  FixedQuantityDto,
  InvestmentLotDto,
  InvestmentLotSummaryDto,
  InvestmentRuleEvaluationDto,
  SellRuleDto,
  UnitPriceDto,
} from "../domain/src/investment-rules";
import type { MoneyDto } from "../domain/src/money";
import { Amount } from "./amount";
import { HeroMoney } from "./hero-money";
import { Button } from "./button";
import { Metric } from "./financial";
import { formatMoneyValue, currencyDigits } from "./money-input";
import { ReviewRow, SourceStamp } from "./setup";
import { Status } from "./status";
import { Surface } from "./surface";
import { Timestamp } from "./timestamp";
import { styles } from "./investment-decision.stylex";

type InvestmentDecisionBaseProps = Readonly<{
  lot: InvestmentLotDto;
  summary: InvestmentLotSummaryDto;
  instrumentLabel: string;
  chart?: ReactNode;
  onEditRule?: () => void;
  onReviewLots?: () => void;
  onAddQuote?: () => void;
  onAddReviewCondition?: () => void;
  onManageMarketSource?: () => void;
  hasReviewCondition?: boolean;
  /** Trusted declared-basis snapshot for this lot, when available. */
  saleBasis?: SaleBasis;
}>;

export type SaleBasis = Readonly<{
  lotId: string;
  allocatedBasis: MoneyDto | null;
  remainingBasis: MoneyDto | null;
  revision: number | null;
  source: string | null;
}>;

/** A rule is required whenever its evaluation is displayed. */
export type InvestmentDecisionProps =
  | (InvestmentDecisionBaseProps & Readonly<{ evaluation?: undefined; rule?: SellRuleDto }>)
  | (InvestmentDecisionBaseProps &
      Readonly<{ evaluation: InvestmentRuleEvaluationDto; rule: SellRuleDto }>);

/**
 * Formats a unit price from exact minor atoms. No binary-number conversion or
 * rounding occurs in presentation.
 */
export function formatUnitPrice(price: UnitPriceDto): string {
  return `${price.currency} ${formatScaledInteger(
    price.minorAtoms,
    price.scale + currencyDigits(price.currency),
    currencyDigits(price.currency),
  )}`;
}

/** Formats an exact asset quantity, preserving fractional atoms without floats. */
export function formatQuantity(quantity: FixedQuantityDto): string {
  return formatScaledInteger(quantity.atoms, quantity.scale);
}

/**
 * A read-only holding decision surface. Its parent supplies all observed,
 * summarized, and evaluated facts; this component neither evaluates rules nor
 * creates a proposal.
 */
export function InvestmentDecision({
  chart,
  evaluation,
  instrumentLabel,
  lot,
  onEditRule,
  onReviewLots,
  onAddQuote,
  onAddReviewCondition,
  onManageMarketSource,
  hasReviewCondition = false,
  rule,
  saleBasis,
  summary,
}: InvestmentDecisionProps) {
  const quote = summary.quote;
  const freshness = summary.freshness;
  const current = freshness === "fresh";
  const quoteLabel = current ? "Current price" : "Observed price";
  const value = current ? summary.currentMarketValue : summary.observedMarketValue;
  const gain = current ? summary.currentUnrealizedGain : summary.observedUnrealizedGain;
  const evaluatedRule =
    evaluation && rule && ruleMatchesEvaluation(rule, lot, evaluation) ? rule : null;
  const ruleLabel = evaluatedRule ? describeRule(evaluatedRule) : null;
  const ruleStatus = evaluatedRule && evaluation ? statusForEvaluation(evaluation) : null;

  return (
    <Surface
      as="article"
      padding="lg"
      tone="raised"
      aria-label={`${instrumentLabel} holding decision`}
    >
      <div {...stylex.props(styles.root)}>
        <header {...stylex.props(styles.heading)}>
          <div {...stylex.props(styles.headingCopy)}>
            <h2 {...stylex.props(styles.instrument)}>{instrumentLabel}</h2>
            <div {...stylex.props(styles.observed)}>
              {quote ? (
                <SourceStamp
                  asOf={<Timestamp value={quote.observedAt} />}
                  detail={quote.delayed ? "Delayed observation" : undefined}
                  kind={quote.delayed ? "pending" : "actual"}
                  source={quote.source}
                />
              ) : (
                <Status tone="warning">Quote unavailable</Status>
              )}
            </div>
          </div>
          <div {...stylex.props(styles.contextActions)}>
            <Status tone={freshnessTone(freshness)}>{freshnessLabel(freshness)}</Status>
            {onAddQuote ? (
              <Button onClick={onAddQuote} variant="secondary">
                Add observed price
              </Button>
            ) : null}
            {onManageMarketSource ? (
              <Button onClick={onManageMarketSource} variant="quiet">
                Market source
              </Button>
            ) : null}
          </div>
        </header>

        <div {...stylex.props(styles.valuation)}>
          <section {...stylex.props(styles.price)} aria-label="Observed holding price">
            <span {...stylex.props(styles.priceLabel)}>{quote ? quoteLabel : "Price"}</span>
            <div {...stylex.props(styles.priceValue)}>
              {quote ? (
                <HeroMoney
                  currency={quote.unitPrice.currency}
                  value={formatUnitPrice(quote.unitPrice).slice(
                    quote.unitPrice.currency.length + 1,
                  )}
                />
              ) : (
                <Amount size="display" tone="muted">
                  Unknown
                </Amount>
              )}
            </div>
            <p {...stylex.props(styles.quantity)}>{formatQuantity(lot.quantity)} units</p>
          </section>

          <div {...stylex.props(styles.metrics)} aria-label="Lot valuation">
            <Metric
              label={current ? "Current value" : "Observed value"}
              value={moneyOrUnknown(value)}
            />
            <Metric label="Recorded cost" value={moneyOrUnknown(lot.costBasis)} />
            <Metric
              label={current ? "Gain vs recorded cost" : "Observed gain vs recorded cost"}
              value={moneyOrUnknown(gain, true)}
            />
          </div>
        </div>

        <div
          {...stylex.props(
            styles.decisionGrid,
            (evaluation && evaluatedRule) || (!rule && !hasReviewCondition)
              ? styles.withDecisionPeer
              : null,
          )}
        >
          {chart ? (
            <section {...stylex.props(styles.chart)} aria-label="Price ladder">
              {chart}
            </section>
          ) : null}

          {evaluation && evaluatedRule && ruleLabel && ruleStatus ? (
            <Surface as="section" padding="md" tone="subtle" aria-label="Your rule">
              <div {...stylex.props(styles.rule)}>
                <div {...stylex.props(styles.proposalHeader)}>
                  <div {...stylex.props(styles.ruleHeading)}>
                    <h3 {...stylex.props(styles.sectionHeading)}>Your rule</h3>
                    <div {...stylex.props(styles.ruleConditions)}>
                      <span {...stylex.props(styles.ruleCondition)}>{ruleLabel}</span>
                      <span {...stylex.props(styles.ruleCondition)}>
                        Review selling{" "}
                        {formatScaledInteger(String(evaluatedRule.sellFractionBps), 2)}%
                      </span>
                    </div>
                  </div>
                  <Status tone={ruleStatus.tone}>{ruleStatus.label}</Status>
                </div>
                <p {...stylex.props(styles.evidence)}>{evidenceCopy(evaluation)}</p>
                <p {...stylex.props(styles.ruleMeta)}>
                  Evaluated <Timestamp value={evaluation.evaluatedAt} />
                </p>
                {onEditRule || onReviewLots ? (
                  <div {...stylex.props(styles.actions)}>
                    {onEditRule ? (
                      <Button onClick={onEditRule} variant="secondary">
                        Edit rule
                      </Button>
                    ) : null}
                    {onReviewLots ? (
                      <Button onClick={onReviewLots} variant="quiet">
                        Review lots
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Surface>
          ) : !rule && !hasReviewCondition ? (
            <Surface as="section" padding="md" tone="subtle" aria-label="Review condition">
              <div {...stylex.props(styles.rule)}>
                <h3 {...stylex.props(styles.sectionHeading)}>No review condition saved</h3>
                <p {...stylex.props(styles.evidence)}>
                  Choose the price or gain that should prompt a review.
                </p>
                {onAddReviewCondition ? (
                  <div {...stylex.props(styles.actions)}>
                    <Button onClick={onAddReviewCondition} variant="secondary">
                      Add review condition
                    </Button>
                  </div>
                ) : null}
              </div>
            </Surface>
          ) : null}
        </div>

        {evaluation?.proposal && evaluatedRule ? (
          <Proposal
            evaluation={evaluation}
            saleBasis={saleBasis?.lotId === lot.id ? saleBasis : undefined}
          />
        ) : null}
      </div>
    </Surface>
  );
}

function Proposal({
  evaluation,
  saleBasis,
}: Readonly<{
  evaluation: InvestmentRuleEvaluationDto;
  saleBasis?: SaleBasis;
}>) {
  const proposal = evaluation.proposal!;
  return (
    <Surface as="section" padding="md" tone="subtle" aria-label="Review proposal">
      <div {...stylex.props(styles.proposal)}>
        <h3 {...stylex.props(styles.sectionHeading)}>Sale scenario</h3>
        <div {...stylex.props(styles.metrics)}>
          <Metric label="Quantity" value={formatQuantity(proposal.quantity)} />
          <Metric label="Gross proceeds" value={formatMoneyValue(proposal.grossProceeds)} />
          <Metric label="Net proceeds" value="Unknown" />
        </div>
        <p {...stylex.props(styles.proposalNote)}>Net proceeds need fees and a tax estimate.</p>
        <details>
          <summary {...stylex.props(styles.disclosure)}>Calculation details</summary>
          <ul {...stylex.props(styles.rows)}>
            <ReviewRow
              title="Quantity rounding"
              amount={
                proposal.quantityRounding === "down"
                  ? `Down to ${proposal.quantityScaleLimit} decimal places`
                  : "Exact"
              }
            />
            <ReviewRow title="Gross rounding" amount={proposal.grossRounding} />
            {saleBasis?.allocatedBasis ? (
              <ReviewRow
                title="Basis of proposed shares"
                amount={<Amount size="body">{formatMoneyValue(saleBasis.allocatedBasis)}</Amount>}
                source={declaredBasisSource(saleBasis)}
              />
            ) : null}
            {saleBasis?.remainingBasis ? (
              <ReviewRow
                title="Basis remaining"
                amount={<Amount size="body">{formatMoneyValue(saleBasis.remainingBasis)}</Amount>}
                source={declaredBasisSource(saleBasis)}
              />
            ) : null}
            <ReviewRow
              title="Fees"
              amount={<span {...stylex.props(styles.unknown)}>Unknown</span>}
              description="Fees are unavailable."
            />
            <ReviewRow
              title="Tax estimate"
              amount={<span {...stylex.props(styles.unknown)}>Unknown</span>}
              description="Not calculated for this proposal."
            />
          </ul>
        </details>
      </div>
    </Surface>
  );
}

function declaredBasisSource(saleBasis: SaleBasis): string {
  const details = [
    saleBasis.revision === null ? null : `revision ${saleBasis.revision}`,
    saleBasis.source,
  ].filter((detail): detail is string => detail !== null);
  return details.length > 0
    ? `Declared adjusted basis · ${details.join(" · ")}`
    : "Declared adjusted basis";
}

function moneyOrUnknown(value: { currency: string; minor: string } | null, gain = false) {
  if (value === null) {
    return (
      <Amount size="body" tone="muted">
        Unknown
      </Amount>
    );
  }
  return (
    <Amount size="body" tone={gainTone(value.minor, gain)}>
      {formatMoneyValue(value)}
    </Amount>
  );
}

function gainTone(minor: string, gain: boolean): "default" | "positive" | "negative" {
  if (!gain) return "default";
  const amount = BigInt(minor);
  return amount < 0n ? "negative" : amount > 0n ? "positive" : "default";
}

function describeRule(rule: SellRuleDto): string {
  if (rule.kind === "price-above") {
    return `Price at or above ${formatUnitPrice(rule.threshold)}`;
  }
  if (rule.kind === "price-below") {
    return `Price at or below ${formatUnitPrice(rule.threshold)}`;
  }
  if (rule.kind === "cost-basis-multiple") {
    return `${formatScaledInteger(String(rule.multipleBps), 4)}× cost basis`;
  }
  return "Rule condition unavailable";
}

/** Guards UI composition when independently fetched facts do not describe one rule. */
function ruleMatchesEvaluation(
  rule: SellRuleDto,
  lot: InvestmentLotDto,
  evaluation: InvestmentRuleEvaluationDto,
): boolean {
  return (
    rule.id === evaluation.ruleId &&
    rule.lotId === lot.id &&
    evaluation.lotId === lot.id &&
    evaluation.assetId === lot.assetId &&
    evaluation.operands.lotId === lot.id &&
    evaluation.operands.assetId === lot.assetId
  );
}

function evidenceCopy(evaluation: InvestmentRuleEvaluationDto): string {
  switch (evaluation.status) {
    case "met":
      return "This fresh observed quote met the saved review condition.";
    case "not-met":
      return "This fresh observed quote did not meet the saved review condition.";
    case "stale":
      return "The last observed quote is stale, so the rule was not evaluated again.";
    case "unavailable":
      return unavailableReason(evaluation.reason);
  }
}

function unavailableReason(reason: InvestmentRuleEvaluationDto["reason"]): string {
  switch (reason) {
    case "quote-unavailable":
      return "A quote is needed before this rule can be evaluated.";
    case "zero-quantity":
      return "This lot has no quantity available for a review.";
    case "non-positive-cost-basis":
      return "A positive cost basis is needed for this rule.";
    case "quantity-rounds-to-zero":
      return "The proposed quantity rounds to zero, so no review proposal was created.";
    default:
      return "This rule cannot be evaluated from the available evidence.";
  }
}

function statusForEvaluation(
  evaluation: InvestmentRuleEvaluationDto,
): Readonly<{ label: string; tone: "neutral" | "success" | "warning" }> {
  switch (evaluation.status) {
    case "met":
      return { label: "Review condition met", tone: "success" };
    case "not-met":
      return { label: "Condition not met", tone: "neutral" };
    case "stale":
      return { label: "Quote needs refresh", tone: "warning" };
    case "unavailable":
      return { label: "Condition unavailable", tone: "warning" };
  }
}

function freshnessLabel(freshness: InvestmentLotSummaryDto["freshness"]): string {
  switch (freshness) {
    case "fresh":
      return "Observed quote";
    case "stale":
      return "Stale quote";
    case "unavailable":
      return "Quote unavailable";
  }
}

function freshnessTone(
  freshness: InvestmentLotSummaryDto["freshness"],
): "success" | "warning" | "neutral" {
  return freshness === "fresh" ? "success" : freshness === "stale" ? "warning" : "neutral";
}

function formatScaledInteger(atoms: string, scale: number, minimumFractionDigits = 0): string {
  const value = BigInt(atoms);
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  if (scale === 0) return `${negative ? "−" : ""}${absolute.toLocaleString("en-US")}`;

  const divisor = 10n ** BigInt(scale);
  const whole = (absolute / divisor).toLocaleString("en-US");
  const fractional = String(absolute % divisor)
    .padStart(scale, "0")
    .replace(/0+$/, "")
    .padEnd(minimumFractionDigits, "0");
  return `${negative ? "−" : ""}${whole}${fractional ? `.${fractional}` : ""}`;
}
