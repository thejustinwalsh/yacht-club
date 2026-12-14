"use client";

import { useState } from "react";
import type { SaleGoalComparison } from "../server/sale-goal-context";
import { Button } from "./button";
import { Status } from "./status";
import { Surface } from "./surface";
import { styles } from "./sale-goal-comparison.stylex";
import { GoalFunding } from "./goal-funding";
import * as stylex from "@stylexjs/stylex";

export type SaleGoalComparisonProps = Readonly<{
  comparison: SaleGoalComparison | null;
  preferredGoalId?: string;
  onConfigure(): void;
}>;

export function SaleGoalComparison({
  comparison,
  preferredGoalId,
  onConfigure,
}: SaleGoalComparisonProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (comparison === null) {
    return (
      <Surface tone="subtle" padding="md" aria-label="Compare toward">
        <div {...stylex.props(styles.root)}>
          <div {...stylex.props(styles.heading)}>
            <h2 {...stylex.props(styles.title)}>Compare toward</h2>
            <Button variant="secondary" onClick={onConfigure}>
              Configure goals
            </Button>
          </div>
          <p {...stylex.props(styles.note)}>
            Configure a dated household goal policy to compare this proposed outcome.
          </p>
        </div>
      </Surface>
    );
  }

  const selected =
    comparison.alternatives.find((alternative) => alternative.id === selectedId) ??
    comparison.alternatives.find((alternative) => alternative.id === preferredGoalId) ??
    comparison.alternatives.find(
      (alternative) =>
        alternative.result.status !== "unavailable" && alternative.result.status !== "unknown",
    ) ??
    comparison.alternatives[0] ??
    null;
  return (
    <Surface tone="subtle" padding="md" aria-label="Compare toward">
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.heading)}>
          <h2 {...stylex.props(styles.title)}>Compare toward</h2>
          <Button variant="quiet" onClick={onConfigure}>
            Review goals and evidence
          </Button>
        </div>
        {comparison.alternatives.length === 0 ? (
          <p {...stylex.props(styles.note)}>No goals are configured in this policy revision.</p>
        ) : (
          <div role="group" aria-label="Goal alternatives" {...stylex.props(styles.alternatives)}>
            {comparison.alternatives.map((alternative) => (
              <button
                aria-pressed={alternative.id === selected?.id}
                key={alternative.id}
                onClick={() => setSelectedId(alternative.id)}
                type="button"
                {...stylex.props(
                  styles.alternative,
                  alternative.id === selected?.id ? styles.selected : null,
                )}
              >
                <span {...stylex.props(styles.alternativeLabel)}>{alternative.label}</span>
                <span {...stylex.props(styles.alternativeMeta)}>
                  Priority {alternative.priority}
                </span>
              </button>
            ))}
          </div>
        )}
        {selected ? <ComparisonResult alternative={selected} /> : null}
        <details {...stylex.props(styles.evidence)}>
          <summary {...stylex.props(styles.evidenceSummary)}>Goal evidence and method</summary>
          <p {...stylex.props(styles.note)}>
            Goal evidence as of {comparison.asOfOn} · policy revision {comparison.revision}. Each
            goal is an independent use of the same proposed proceeds.
          </p>
        </details>
      </div>
    </Surface>
  );
}

function ComparisonResult({
  alternative,
}: {
  alternative: SaleGoalComparison["alternatives"][number];
}) {
  const result = alternative.result;
  if (result.status === "unavailable") {
    return (
      <div {...stylex.props(styles.result)}>
        <div {...stylex.props(styles.resultHeading)}>
          <Status tone="warning">Unavailable</Status>
        </div>
        <p {...stylex.props(styles.note)}>
          {result.reason === "currency-mismatch"
            ? "The goal and proposed proceeds use different currencies. No conversion is applied."
            : result.reason === "mortgage-statement-unavailable"
              ? "Add a statement for the mortgage selected in your coverage plan to calculate this sale’s contribution."
              : "Negative proposed proceeds cannot be allocated toward a goal."}
        </p>
      </div>
    );
  }
  if (result.status === "unknown") {
    return (
      <div {...stylex.props(styles.result)}>
        <div {...stylex.props(styles.resultHeading)}>
          <Status tone="warning">Needs evidence</Status>
        </div>
        <p {...stylex.props(styles.note)}>{unknownReason(result.missing)}</p>
      </div>
    );
  }
  const coverage = result.coverage;
  return (
    <div {...stylex.props(styles.result)}>
      <div {...stylex.props(styles.resultHeading)}>
        <Status tone={coverage.goalCovered ? "success" : "info"}>
          {coverage.goalCovered ? "Goal covered" : "Proposed comparison"}
        </Status>
      </div>
      <GoalFunding coverage={coverage} goalLabel={alternative.label} />
    </div>
  );
}

function unknownReason(missing: readonly string[]): string {
  if (missing.includes("goal-allocation") && missing.includes("reserve-shortfall")) {
    return "Add dated goal allocation and protected-reserve evidence before this comparison can be calculated.";
  }
  if (missing.includes("goal-allocation"))
    return "Add dated goal allocation evidence before this comparison can be calculated.";
  return "Add dated protected-reserve evidence before this comparison can be calculated.";
}
