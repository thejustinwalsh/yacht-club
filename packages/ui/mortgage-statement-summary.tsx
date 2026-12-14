import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import type { MortgageStatementDto } from "../domain/src/mortgage-statement";
import { HeroMoney } from "./hero-money";
import { formatMoneyValue } from "./money-input";
import { SourceStamp } from "./setup";
import { styles } from "./mortgage-statement-summary.stylex";
import { formatPlanCalendarDate } from "./plan-period-header";

export type MortgageStatementSummaryProps = Readonly<{
  statement: MortgageStatementDto;
  revision: number;
  status?: ReactNode;
  compact?: boolean;
  /** Keep the saved evidence visible when a compact summary is used as a reference. */
  showDetails?: boolean;
}>;

/** A compact, evidence-led statement summary for use inside an existing Surface. */
export function MortgageStatementSummary({
  revision,
  statement,
  status,
  compact = false,
  showDetails = !compact,
}: MortgageStatementSummaryProps) {
  const formattedPrincipal = formatMoneyValue(statement.principal);
  const [currency, numericPrincipal] = splitCurrency(formattedPrincipal);
  const totalPayment = statement.totalMonthlyPayment
    ? formatMoneyValue(statement.totalMonthlyPayment)
    : "Unknown";

  return (
    <div {...stylex.props(styles.root)} aria-label="Mortgage statement summary" role="group">
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.identity)}>
          <header {...stylex.props(styles.header)}>
            <div {...stylex.props(styles.hero)}>
              <span {...stylex.props(styles.heroLabel)}>Principal</span>
              <HeroMoney currency={currency} value={numericPrincipal} compact={compact} />
            </div>
            {status ? <div {...stylex.props(styles.status)}>{status}</div> : null}
          </header>

          {!compact ? (
            <SourceStamp
              source={statement.source}
              asOf={statement.asOfOn}
              detail={`Revision ${revision}`}
            />
          ) : null}
        </div>

        <dl {...stylex.props(styles.metrics, !showDetails && styles.compactMetrics)}>
          <div {...stylex.props(styles.metric)}>
            <dt {...stylex.props(styles.metricLabel)}>Total payment</dt>
            <dd {...stylex.props(styles.metricValue)}>{totalPayment}</dd>
          </div>
          <div {...stylex.props(styles.metric)}>
            <dt {...stylex.props(styles.metricLabel)}>Note rate</dt>
            <dd {...stylex.props(styles.metricValue)}>{statement.annualInterestRatePercent}%</dd>
          </div>
          <div {...stylex.props(styles.metric)}>
            <dt {...stylex.props(styles.metricLabel)}>Next payment</dt>
            <dd {...stylex.props(styles.metricValue)}>
              <time dateTime={statement.nextPaymentOn}>
                {formatPlanCalendarDate(statement.nextPaymentOn)}
              </time>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function splitCurrency(value: string): readonly [string, string] {
  const separator = value.indexOf(" ");
  return separator > 0 ? [value.slice(0, separator), value.slice(separator + 1)] : ["", value];
}
