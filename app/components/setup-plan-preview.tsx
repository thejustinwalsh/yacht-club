"use client";

import * as stylex from "@stylexjs/stylex";

import type { SetupPayPeriodPreviewDto } from "../../packages/domain/src/setup";
import { SavedPlanSummary } from "../../packages/ui/saved-plan-summary";
import { Status } from "../../packages/ui/status";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";
import { PlanAllocation } from "./plan-allocation";

const styles = stylex.create({
  root: {
    containerName: "setup-final-preview",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
  },
  composition: {
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  pairedComposition: {
    "@container setup-final-preview (min-width: 50rem)": {
      alignItems: "stretch",
      gridTemplateColumns: "minmax(0, 1.1fr) minmax(0, 1fr)",
    },
  },
  allocation: { display: "grid", minWidth: 0 },
  editNote: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
  note: {
    borderInlineStartColor: tokens.colorAccent,
    borderInlineStartStyle: "solid",
    borderInlineStartWidth: 3,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.45,
    margin: 0,
    paddingInlineStart: tokens.space3,
  },
  negative: { borderInlineStartColor: tokens.colorWarning },
});

export function SetupPlanPreview({
  preview,
  context = "setup",
}: {
  preview: SetupPayPeriodPreviewDto;
  context?: "setup" | "edit";
}) {
  const safeToSpend = preview.safeToSpend;
  const reserved = preview.reserved;
  const allocationCanRender =
    reserved !== null &&
    safeToSpend !== null &&
    BigInt(reserved.minor) >= 0n &&
    BigInt(safeToSpend.minor) >= 0n &&
    BigInt(reserved.minor) + BigInt(safeToSpend.minor) > 0n;
  const shortfall = safeToSpend !== null && BigInt(safeToSpend.minor) < 0n;
  return (
    <div {...stylex.props(styles.root)}>
      {context === "edit" ? (
        <p {...stylex.props(styles.editNote)}>
          Preview from these plan basics; it does not show the current household balance or full
          strategy.
        </p>
      ) : null}
      <div {...stylex.props(styles.composition, allocationCanRender && styles.pairedComposition)}>
        <SavedPlanSummary
          label="Safe to spend"
          amount={safeToSpend ? formatMoneyValue(safeToSpend) : "Not yet known"}
          reserved={reserved ? formatMoneyValue(reserved) : "Not yet known"}
          nextPayday={preview.nextExpectedPaydayOn ?? "Not yet set"}
          status={
            <Status tone={!shortfall && preview.status === "ready" ? "success" : "warning"}>
              {shortfall
                ? "Shortfall"
                : preview.status === "ready"
                  ? "Ready to review"
                  : preview.status === "estimated"
                    ? "Estimated"
                    : "Incomplete"}
            </Status>
          }
          footer={
            shortfall ? (
              <p {...stylex.props(styles.note, styles.negative)}>
                Commitments exceed available funds. Adjust the amounts before relying on this plan.
              </p>
            ) : undefined
          }
        />
        {allocationCanRender ? (
          <div {...stylex.props(styles.allocation)}>
            <PlanAllocation preview={preview} title="Plan allocation" density="compact" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
