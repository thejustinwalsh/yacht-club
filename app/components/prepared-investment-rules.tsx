"use client";

import { useState } from "react";
import * as stylex from "@stylexjs/stylex";

import type { PreparedInvestmentRuleCandidate } from "../../packages/domain/src/prepared-investment-rule-candidates";
import { Button } from "../../packages/ui/button";
import { SelectField, type SelectFieldOption } from "../../packages/ui/select";
import { tokens } from "../../packages/ui/tokens.stylex";

type SupportedTrigger = Extract<
  PreparedInvestmentRuleCandidate["triggers"][number],
  { kind: "cost-basis-multiple" }
>;

type Props = Readonly<{
  candidates: readonly PreparedInvestmentRuleCandidate[];
  holdings: readonly SelectFieldOption[];
  disabled?: boolean;
  onSelectHolding(lotId: string): void;
  onUseThreshold(
    candidate: PreparedInvestmentRuleCandidate,
    trigger: SupportedTrigger,
    lotId: string,
  ): void;
  onDiscard(): void;
  discardPending?: boolean;
  error?: string | null;
}>;

/** A bounded, owner-only review of imported conditions. It never maps a source group to a holding. */
export function PreparedInvestmentRules({
  candidates,
  holdings,
  disabled = false,
  onSelectHolding,
  onUseThreshold,
  onDiscard,
  discardPending = false,
  error = null,
}: Props) {
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>({});
  if (candidates.length === 0) return null;

  return (
    <details {...stylex.props(styles.review)}>
      <summary {...stylex.props(styles.summary)}>
        <span>Imported review conditions</span>
        <span {...stylex.props(styles.count)}>{candidates.length}</span>
      </summary>
      <div {...stylex.props(styles.content)}>
        {error ? (
          <p {...stylex.props(styles.error)} role="alert">
            {error}
          </p>
        ) : null}
        <p {...stylex.props(styles.note)}>
          Choose a holding and confirm the fraction basis before using a threshold.
        </p>
        <div {...stylex.props(styles.groups)}>
          {candidates.map((candidate) => (
            <details key={candidate.sourceKey} {...stylex.props(styles.group)}>
              <summary {...stylex.props(styles.groupSummary)}>
                <span {...stylex.props(styles.sourceKey)}>{candidate.sourceKey}</span>
                <span {...stylex.props(styles.basis)}>{candidate.basis}</span>
              </summary>
              <div {...stylex.props(styles.groupBody)}>
                <p {...stylex.props(styles.source)}>{candidate.source}</p>
                <p {...stylex.props(styles.retained)}>
                  Retained intent: {formatPercent(candidate.retainedBasisPoints)}
                </p>
                {candidate.unresolved.length > 0 ? (
                  <ul {...stylex.props(styles.unresolved)} aria-label="Unresolved source details">
                    {candidate.unresolved.map((entry, index) => (
                      <li key={`${index}:${entry}`}>{entry}</li>
                    ))}
                  </ul>
                ) : null}
                {candidate.triggers.some(
                  (trigger) =>
                    trigger.kind === "cost-basis-multiple" &&
                    trigger.multipleBasisPoints > 0 &&
                    trigger.saleBasisPoints > 0,
                ) ? (
                  <SelectField
                    label="Holding for this condition"
                    value={targets[candidate.sourceKey] ?? ""}
                    options={holdings}
                    placeholder="Choose a holding"
                    disabled={disabled || holdings.length === 0}
                    hint="The source group does not identify a holding."
                    onChange={(nextLotId) => {
                      setTargets((current) => ({
                        ...current,
                        [candidate.sourceKey]: nextLotId,
                      }));
                      onSelectHolding(nextLotId);
                    }}
                  />
                ) : null}
                <ol {...stylex.props(styles.triggers)}>
                  {candidate.triggers.map((trigger, index) => {
                    const triggerKey = `${candidate.sourceKey}:${index}`;
                    if (trigger.kind === "unsupported-event") {
                      return (
                        <li key={triggerKey} {...stylex.props(styles.trigger)}>
                          <div {...stylex.props(styles.triggerCopy)}>
                            <strong>Event condition: {trigger.event}</strong>
                            <span>
                              Review {formatPercent(trigger.saleBasisPoints)} of the position
                            </span>
                            <span {...stylex.props(styles.unsupported)}>
                              Unsupported: this condition needs an event model.
                            </span>
                          </div>
                        </li>
                      );
                    }
                    const lotId = targets[candidate.sourceKey] ?? "";
                    const confirmed = acknowledged[triggerKey] ?? false;
                    const holdingAvailable = holdings.some((holding) => holding.id === lotId);
                    const inertReason =
                      trigger.saleBasisPoints === 0
                        ? "No sale proposed"
                        : trigger.multipleBasisPoints === 0
                          ? "Threshold needs review"
                          : null;
                    return (
                      <li key={triggerKey} {...stylex.props(styles.trigger)}>
                        <div {...stylex.props(styles.triggerCopy)}>
                          <strong>
                            At {formatMultiple(trigger.multipleBasisPoints)}× cost basis
                          </strong>
                          <span>
                            {trigger.saleBasisPoints === 0
                              ? "No sale proposed"
                              : `Review ${formatPercent(trigger.saleBasisPoints)} of the position`}
                          </span>
                          {trigger.multipleBasisPoints === 0 ? (
                            <span {...stylex.props(styles.unsupported)}>
                              Threshold needs review.
                            </span>
                          ) : null}
                        </div>
                        {!inertReason ? (
                          <label {...stylex.props(styles.acknowledgement)}>
                            <input
                              {...stylex.props(styles.checkbox)}
                              checked={confirmed}
                              disabled={disabled}
                              onChange={(event) =>
                                setAcknowledged((current) => ({
                                  ...current,
                                  [triggerKey]: event.target.checked,
                                }))
                              }
                              type="checkbox"
                            />
                            <span>
                              I understand the existing rule reviews this fraction of the remaining
                              position; the source scope is unknown.
                            </span>
                          </label>
                        ) : null}
                        {!inertReason ? (
                          <div {...stylex.props(styles.triggerAction)}>
                            <Button
                              disabled={disabled || !holdingAvailable || !confirmed}
                              onClick={() => onUseThreshold(candidate, trigger, lotId)}
                              variant="secondary"
                            >
                              Use threshold
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </details>
          ))}
        </div>
        <div {...stylex.props(styles.discardRow)}>
          <p {...stylex.props(styles.note)}>Discard removes this imported review.</p>
          <Button disabled={disabled || discardPending} onClick={onDiscard} variant="quiet">
            {discardPending ? "Discarding…" : "Discard imported conditions"}
          </Button>
        </div>
      </div>
    </details>
  );
}

function formatPercent(basisPoints: number): string {
  return `${formatScaledInteger(basisPoints, 2)}%`;
}

function formatMultiple(basisPoints: number): string {
  return formatScaledInteger(basisPoints, 4);
}

function formatScaledInteger(value: number, scale: number): string {
  const wholeAndFraction = String(value).padStart(scale + 1, "0");
  const whole = wholeAndFraction.slice(0, -scale) || "0";
  const fraction = wholeAndFraction.slice(-scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

const styles = stylex.create({
  review: {
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    minWidth: 0,
    paddingBlock: tokens.space3,
  },
  summary: {
    alignItems: "center",
    color: tokens.colorText,
    cursor: "pointer",
    display: "flex",
    flexWrap: "wrap",
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    gap: tokens.space2,
    justifyContent: "space-between",
    minHeight: 44,
  },
  count: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
  },
  content: { display: "grid", gap: tokens.space3, minWidth: 0, paddingBlockStart: tokens.space2 },
  note: { color: tokens.colorTextMuted, lineHeight: 1.45, margin: 0, maxWidth: "52rem" },
  groups: { display: "grid", gap: tokens.space2, minWidth: 0 },
  group: {
    backgroundColor: tokens.colorSurfaceSubtle,
    borderColor: tokens.colorBorder,
    borderStyle: "solid",
    borderWidth: 1,
    borderRadius: tokens.radiusMd,
    minWidth: 0,
    paddingInline: tokens.space3,
  },
  groupSummary: {
    alignItems: "baseline",
    cursor: "pointer",
    display: "grid",
    gap: tokens.space1,
    minHeight: 44,
    minWidth: 0,
    paddingBlock: tokens.space2,
  },
  sourceKey: { color: tokens.colorText, fontFamily: tokens.fontHeading, overflowWrap: "anywhere" },
  basis: {
    color: tokens.colorTextMuted,
    fontSize: "0.875rem",
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  groupBody: { display: "grid", gap: tokens.space2, minWidth: 0, paddingBlockEnd: tokens.space3 },
  source: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    margin: 0,
    overflowWrap: "anywhere",
  },
  retained: { color: tokens.colorText, fontSize: "0.875rem", fontWeight: 600, margin: 0 },
  unresolved: {
    color: tokens.colorTextMuted,
    lineHeight: 1.45,
    margin: 0,
    paddingInlineStart: tokens.space5,
  },
  triggers: { display: "grid", gap: tokens.space2, listStyle: "none", margin: 0, padding: 0 },
  trigger: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
    paddingBlockStart: tokens.space3,
  },
  triggerCopy: {
    display: "grid",
    gap: tokens.space1,
    lineHeight: 1.4,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  triggerAction: { justifySelf: "start", minWidth: 0 },
  unsupported: { color: tokens.colorTextMuted, fontSize: "0.875rem" },
  error: { color: tokens.colorDanger, lineHeight: 1.45, margin: 0 },
  acknowledgement: {
    alignItems: "start",
    display: "flex",
    gap: tokens.space2,
    lineHeight: 1.4,
    minHeight: 44,
    minWidth: 0,
  },
  checkbox: {
    accentColor: tokens.colorAccent,
    margin: 0,
    marginBlockStart: 2,
    minHeight: 24,
    minWidth: 24,
  },
  discardRow: {
    alignItems: "start",
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "grid",
    gap: tokens.space2,
    justifyItems: "start",
    minWidth: 0,
    paddingBlockStart: tokens.space3,
  },
});
