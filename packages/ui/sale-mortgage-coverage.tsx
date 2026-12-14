"use client";

import * as stylex from "@stylexjs/stylex";
import type { GeneratedSaleComparisonDto } from "../domain/src/generated-sale-comparison";
import { Surface } from "./surface";
import { Status } from "./status";
import { GoalFunding } from "./goal-funding";
import { styles } from "./sale-goal-comparison.stylex";

/** Retained household context, kept separate from the proceeds of this one sale. */
export function SaleMortgageCoverage({
  evidence,
  result,
}: Pick<GeneratedSaleComparisonDto, "evidence" | "result">) {
  const saved = evidence.savedMortgageCoverage;
  const aggregate = result.savedMortgageCoverage;
  const participation = result.savedPolicyParticipation;
  // Older immutable comparisons did not capture coverage; don't substitute today's policy.
  if (!saved || !aggregate || !participation) return null;
  const goal = evidence.goal?.goals.find((item) => item.id === saved.policy?.goalId);
  const estimated = aggregate.status === "estimated" && aggregate.coverage;
  return (
    <Surface tone="subtle" padding="sm" aria-label="Saved mortgage coverage">
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.resultHeading)}>
          <h3 {...stylex.props(styles.resultTitle)}>Saved mortgage coverage</h3>
          <Status tone={estimated ? "info" : "warning"}>
            {estimated
              ? "Estimated"
              : aggregate.status === "unconfigured"
                ? "Not configured"
                : "Needs evidence"}
          </Status>
        </div>
        <p {...stylex.props(styles.description)}>
          {participation.status === "selected-lot"
            ? participation.quantity?.kind === "full-lot"
              ? "Your coverage plan includes this entire lot. This sale may use a different quantity."
              : participation.ruleMatches
                ? "Your coverage plan includes this lot using this sell rule."
                : "Your coverage plan includes this lot using a different sell rule."
            : participation.status === "not-selected"
              ? "This lot is not included in your saved mortgage coverage."
              : participation.status === "policy-unavailable"
                ? "The saved coverage policy needs review before this lot’s role can be confirmed."
                : "Choose eligible holdings on Plan to connect sales to your mortgage goal."}
        </p>
        {estimated ? (
          <>
            <GoalFunding
              coverage={estimated}
              goalLabel={goal?.label ?? "Mortgage freedom"}
              targetOn={goal?.targetOn}
            />
            <p {...stylex.props(styles.note)}>
              Saved coverage across all selected holdings, after tax and fees. Separate from this
              sale estimate.
            </p>
          </>
        ) : aggregate.status === "unavailable" ? (
          <p {...stylex.props(styles.note)}>{unavailableReason(aggregate.reason)}</p>
        ) : null}
        <details {...stylex.props(styles.evidence)}>
          <summary {...stylex.props(styles.evidenceSummary)}>Coverage evidence</summary>
          <p {...stylex.props(styles.note)}>
            {saved.strategyRevision !== null
              ? `Saved budget revision ${saved.strategyRevision}. `
              : ""}
            {saved.saleOn ? `Coverage sale date ${saved.saleOn}. ` : ""}
            This snapshot stays with the comparison. <a href="/plan">Review coverage on Plan</a>
          </p>
        </details>
      </div>
    </Surface>
  );
}

function unavailableReason(reason: string | null): string {
  switch (reason) {
    case "mortgage-statement-unavailable":
      return "Add a statement for the selected mortgage before estimating coverage.";
    case "mortgage-statement-in-future":
      return "The mortgage statement is dated after this coverage estimate.";
    case "goal-unavailable":
    case "goal-evidence-unavailable":
      return "Review the selected goal, its protected reserve and money already allocated to it.";
    case "quote-stale":
    case "quote-unavailable":
      return "Refresh the selected holdings’ price observations before estimating coverage.";
    case "tax-estimate-unavailable":
    case "tax-assumptions-unavailable":
    case "metadata-missing":
      return "Review the selected holdings’ tax assumptions and cost basis before estimating coverage.";
    default:
      return "Review the selected holdings and their supporting evidence on Plan to calculate coverage.";
  }
}
