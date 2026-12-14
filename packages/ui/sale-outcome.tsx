import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import type { LotSaleEconomicsDto } from "../domain/src/lot-sale-economics";
import type {
  SaleTaxEstimateBlockedReason,
  SaleTaxEstimateResult,
} from "../domain/src/sale-tax-estimate";
import { formatMoneyValue } from "./money-input";
import { formatQuantity } from "./investment-decision";
import { Status } from "./status";
import { Surface } from "./surface";
import { Text } from "./text";
import { styles } from "./sale-outcome.stylex";

export type SaleOutcomeProvenance = Readonly<{
  assumptionsRevision: number;
  metadataRevision: number;
  evaluatedAt: string;
  saleOn?: string;
}>;

export type SaleOutcomeProps = Readonly<{
  economics: LotSaleEconomicsDto | null;
  estimate: SaleTaxEstimateResult | null;
  provenance?: SaleOutcomeProvenance | null;
  blockedReasons?: readonly string[];
  taxSetupHref?: string;
  taxSetupAction?: ReactNode;
  title?: ReactNode;
}>;

const blockedCopy: Record<string, string> = {
  "metadata-missing": "Record this lot’s account, adjusted basis and tax details first.",
  "metadata-ambiguous": "Resolve the conflicting tax details for this lot.",
  "missing-basis": "Record adjusted cost-basis evidence for this lot.",
  "unknown-asset-tax-profile": "Choose an asset tax profile in the lot’s tax details.",
  "assumptions-ambiguous": "Resolve the overlapping reviewed assumption sets.",
  "assumptions-mismatch": "Review the assumption scope for this lot.",
  "aggregate-rate-invalid": "The combined rate exceeds 100%. Review the tax components.",
  "rule-not-found": "The saved sale rule is no longer available.",
  "rule-unusable": "Review the saved sale rule and its evidence.",
  "lot-not-found": "The referenced lot is no longer available.",
  "sale-before-acquisition": "Choose a sale date on or after this lot’s acquisition date.",
  "missing-assumptions": "Reviewed tax assumptions are required.",
  "assumptions-unavailable": "No reviewed assumptions cover this sale date and account.",
  "assumptions-not-approved": "The matching tax assumptions are not approved.",
  "assumptions-account-mismatch": "The approved assumptions do not cover this account.",
  "assumptions-profile-mismatch": "The approved assumptions do not cover this asset profile.",
  "assumptions-not-effective": "The approved assumptions do not cover the planned sale date.",
  "component-unknown": "A tax component is still unknown.",
  "holding-period-unknown": "Holding-period evidence is required.",
  "fees-unknown": "Fees are required before tax can be estimated.",
  "basis-unknown": "Adjusted basis evidence is required.",
  "gain-unknown": "Gain cannot be calculated from the available lot evidence.",
  "quote-stale": "A fresh observed price is required.",
  "quote-unavailable": "A usable observed price is required.",
  "condition-not-met": "The saved condition does not currently propose a sale.",
};

function money(value: { currency: string; minor: string } | null | undefined) {
  return value ? formatMoneyValue(value) : "Unknown";
}

function Metric({ label, value, unknown }: { label: string; value: string; unknown?: boolean }) {
  return (
    <div {...stylex.props(styles.metric)}>
      <span {...stylex.props(styles.metricLabel)}>{label}</span>
      <span {...stylex.props(styles.metricValue, unknown && styles.unknown)}>{value}</span>
    </div>
  );
}

function LeadMetric({ label, value }: { label: string; value: string }) {
  return (
    <div {...stylex.props(styles.leadMetric)}>
      <span {...stylex.props(styles.leadLabel)}>{label}</span>
      <strong {...stylex.props(styles.leadValue)}>{value}</strong>
    </div>
  );
}

function reasonText(reason: string) {
  return blockedCopy[reason] ?? "The sale estimate needs additional reviewed evidence.";
}

export function SaleOutcome({
  economics,
  estimate,
  provenance = null,
  blockedReasons = [],
  taxSetupHref = "#tax-assumptions",
  taxSetupAction,
  title = "Sale estimate",
}: SaleOutcomeProps) {
  const estimateReasons = estimate?.kind === "blocked" ? estimate.reasons : [];
  const reasons = [...new Set([...blockedReasons, ...estimateReasons])];
  const estimated = estimate?.kind === "estimated" ? estimate : null;
  const shownReasons =
    reasons.length > 0 ? reasons : !economics || !estimated ? ["missing-economics"] : [];
  return (
    <Surface tone="subtle" padding="lg" aria-label="Sale outcome">
      <div {...stylex.props(styles.root)}>
        {title ? (
          <div {...stylex.props(styles.heading)}>
            <h2 {...stylex.props(styles.title)}>{title}</h2>
            <Text tone="muted" size="sm">
              Hypothetical planning outcome
            </Text>
          </div>
        ) : null}
        {estimated ? (
          <>
            <div {...stylex.props(styles.lead)}>
              <LeadMetric
                label="After-tax proceeds"
                value={formatMoneyValue(estimated.afterTaxProceeds)}
              />
              <Status tone="success">Estimated from approved assumptions</Status>
            </div>
            <div {...stylex.props(styles.estimatedMetrics)}>
              <Metric
                label="Quantity"
                value={economics ? `${formatQuantity(economics.quantity)} units` : "Unknown"}
                unknown={!economics}
              />
              <Metric
                label="Gross proceeds"
                value={money(economics?.grossProceeds)}
                unknown={!economics}
              />
              <Metric label="Fees" value={money(economics?.fees)} unknown={!economics?.fees} />
              <Metric label="Estimated tax" value={formatMoneyValue(estimated.totalTax)} />
            </div>
          </>
        ) : (
          <div {...stylex.props(styles.metrics)}>
            <Metric
              label="Quantity"
              value={economics ? `${formatQuantity(economics.quantity)} units` : "Unknown"}
              unknown={!economics}
            />
            <Metric
              label="Gross proceeds"
              value={money(economics?.grossProceeds)}
              unknown={!economics}
            />
            <Metric label="Fees" value={money(economics?.fees)} unknown={!economics?.fees} />
            <Metric label="Estimated tax" value="Unknown" unknown />
            <Metric label="After-tax proceeds" value="Unknown" unknown />
          </div>
        )}
        {shownReasons.length > 0 ? (
          <div {...stylex.props(styles.blocked)}>
            <Status tone="warning">Estimate unavailable</Status>
            <p {...stylex.props(styles.blockedTitle)}>More reviewed evidence is needed.</p>
            <ul {...stylex.props(styles.reasons)}>
              {shownReasons.map((reason) => (
                <li key={reason}>{reasonText(reason)}</li>
              ))}
            </ul>
            {shownReasons.some((reason) => reason.includes("assumption"))
              ? (taxSetupAction ?? (
                  <a href={taxSetupHref} {...stylex.props(styles.link)}>
                    Review tax assumptions
                  </a>
                ))
              : null}
          </div>
        ) : null}
        {estimated ? (
          <Text tone="muted" size="sm">
            Tax rounds up per component to a currency minor unit.
            {estimated.lossBenefitExcluded ? " No tax benefit from losses is included." : ""}
          </Text>
        ) : null}
        {provenance ? (
          <details {...stylex.props(styles.evidence)}>
            <summary {...stylex.props(styles.evidenceSummary)}>Calculation and evidence</summary>
            <div {...stylex.props(styles.provenance)}>
              {provenance.saleOn ? <span>Planned sale {provenance.saleOn}</span> : null}
              <span>Assumptions revision {provenance.assumptionsRevision}</span>
              <span aria-hidden="true">·</span>
              <span>Basis revision {provenance.metadataRevision}</span>
              <span aria-hidden="true">·</span>
              <span>Evaluated {provenance.evaluatedAt}</span>
            </div>
          </details>
        ) : null}
      </div>
    </Surface>
  );
}

export type { SaleTaxEstimateBlockedReason };
