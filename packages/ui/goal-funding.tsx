"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import type { SaleGoalCoverageDto } from "../domain/src/sale-goal-coverage";
import {
  createAllocationSelectionScope,
  HighlightTarget,
  Inspectable,
  Selectable,
} from "../behaviors/selection";
import { useRenderCoordinator, useRenderBehaviorWorld } from "../behaviors/render-coordinator";
import { FundingWaterfall } from "../charts/funding-waterfall";
import { formatMoneyValue } from "./money-input";
import * as stylex from "@stylexjs/stylex";
import { styles } from "./goal-funding.stylex";

export type GoalFundingProps = Readonly<{
  coverage: SaleGoalCoverageDto;
  goalLabel: string;
  targetOn?: string | null;
}>;

const STAGES = [
  {
    id: "proceeds",
    label: "Net proceeds",
    value: (coverage: SaleGoalCoverageDto) => coverage.proposedNetProceeds,
  },
  {
    id: "reserve",
    label: "Reserve first",
    value: (coverage: SaleGoalCoverageDto) => coverage.allocatedToReserve,
  },
  {
    id: "goal",
    label: "Toward goal",
    value: (coverage: SaleGoalCoverageDto) => coverage.allocatedToGoal,
  },
  {
    id: "remainder",
    label: "Left over",
    value: (coverage: SaleGoalCoverageDto) => coverage.remainder,
  },
] as const;
type FundingStageId = (typeof STAGES)[number]["id"];
const STAGE_IDS = STAGES.map(({ id }) => id);
const isStageId = (id: string | null): id is FundingStageId =>
  id !== null && STAGES.some((stage) => stage.id === id);

const subscribeColorScheme = (listener: () => void) => {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia("(prefers-color-scheme: light)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const getLightColorScheme = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches;
const getServerColorScheme = () => false;

export function GoalFunding({ coverage, goalLabel, targetOn = null }: GoalFundingProps) {
  const instanceId = useId();
  const scheduler = useRenderCoordinator();
  const world = useRenderBehaviorWorld();
  const isLight = useSyncExternalStore(
    subscribeColorScheme,
    getLightColorScheme,
    getServerColorScheme,
  );
  const [scope, setScope] = useState<ReturnType<typeof createAllocationSelectionScope> | null>(
    null,
  );

  useEffect(() => {
    if (!world?.isInitialized) return;
    const next = createAllocationSelectionScope(`goal-funding-${instanceId}`, world);
    const bindings = STAGE_IDS.map((id) =>
      next.attach(id, [Inspectable, Selectable, HighlightTarget]),
    );
    setScope(next);
    return () => {
      bindings.forEach((binding) => binding.dispose());
      next.dispose();
    };
  }, [instanceId, world]);

  const selection = useSyncExternalStore(
    scope?.subscribe ?? (() => () => {}),
    scope?.getSnapshot ?? (() => EMPTY_SELECTION),
    () => EMPTY_SELECTION,
  );
  // Keep UI callbacks scoped to the four stable stage IDs.
  const inspect = (id: string | null) => {
    if (id === null || isStageId(id)) scope?.hover(id);
  };
  const focus = (id: string | null) => {
    if (id === null || isStageId(id)) scope?.focus(id);
  };
  const activate = (id: string) => {
    if (isStageId(id)) scope?.pin(id);
  };
  const stillNeeded = coverage.remainingGoalShortfall;

  return (
    <section
      aria-label={`${goalLabel} funding comparison`}
      data-goal-funding=""
      data-selected-id={selection.selectedId ?? ""}
      {...stylex.props(styles.root)}
      onKeyDown={(event) => {
        if (event.key === "Escape") scope?.clear();
      }}
    >
      <div aria-label="Funding amounts" role="group" {...stylex.props(styles.stages)}>
        {STAGES.map((stage) => {
          const value = stage.value(coverage);
          const amount = value === null ? "Unknown" : formatMoneyValue(value);
          const highlighted = selection.selectedId === stage.id;
          return (
            <StageControl
              key={stage.id}
              id={stage.id}
              label={stage.label}
              amount={amount}
              highlighted={highlighted}
              pinned={selection.pinnedId === stage.id}
              onInspect={inspect}
              onFocus={focus}
              onActivate={activate}
            />
          );
        })}
      </div>
      <FundingWaterfall
        coverage={coverage}
        theme={isLight ? "light" : "dark"}
        scheduler={scheduler}
        selectedId={selection.selectedId}
        onInspect={inspect}
        onActivate={activate}
        ariaLabel={`${goalLabel} funding waterfall`}
      />
      <div {...stylex.props(styles.outcome)}>
        <div {...stylex.props(styles.outcomeValue)}>
          <span {...stylex.props(styles.outcomeLabel)}>
            {coverage.goalCovered === true ? "Still needed" : `${goalLabel} still needed`}
          </span>
          <strong aria-live="polite" {...stylex.props(styles.outcomeAmount)}>
            {stillNeeded === null ? "Unknown" : formatMoneyValue(stillNeeded)}
          </strong>
        </div>
        {targetOn ? (
          <time dateTime={targetOn} {...stylex.props(styles.targetDate)}>
            Target {formatDate(targetOn)}
          </time>
        ) : null}
      </div>
    </section>
  );
}

function StageControl({
  id,
  label,
  amount,
  highlighted,
  pinned,
  onInspect,
  onFocus,
  onActivate,
}: {
  id: (typeof STAGES)[number]["id"];
  label: string;
  amount: string;
  highlighted: boolean;
  pinned: boolean;
  onInspect(id: string | null): void;
  onFocus(id: string | null): void;
  onActivate(id: string): void;
}) {
  return (
    <button
      type="button"
      aria-label={`${label}: ${amount}`}
      aria-pressed={pinned}
      title={`${label}: ${amount}`}
      data-funding-stage={id}
      {...stylex.props(styles.stage, highlighted ? styles.stageSelected : null)}
      onPointerEnter={() => onInspect(id)}
      onPointerLeave={() => onInspect(null)}
      onFocus={() => onFocus(id)}
      onBlur={() => onFocus(null)}
      onClick={() => onActivate(id)}
    >
      <span {...stylex.props(styles.stageLabel)}>
        <span aria-hidden="true" {...stylex.props(styles.cue, stageStyleFor(id))} />
        {label}
      </span>
      <strong {...stylex.props(styles.stageAmount)}>
        {amount === "Unknown" ? (
          amount
        ) : (
          <>
            <span {...stylex.props(styles.currency)}>{amount.slice(0, 3)}</span>
            <span>{amount.slice(4).replace(/\.00$/, "")}</span>
          </>
        )}
      </strong>
    </button>
  );
}

function stageStyleFor(id: FundingStageId) {
  switch (id) {
    case "proceeds":
      return styles.stageProceeds;
    case "reserve":
      return styles.stageReserve;
    case "goal":
      return styles.stageGoal;
    case "remainder":
      return styles.stageRemainder;
  }
}

function formatDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(parsed);
}

const EMPTY_SELECTION = Object.freeze({
  scopeId: "",
  hoveredId: null,
  focusedId: null,
  pinnedId: null,
  selectedId: null,
  source: null,
  revision: 0,
});
