"use client";
import { PendingSignal } from "../../packages/ui/pending-feedback";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Surface, Text } from "../../packages/ui";
import {
  createHouseholdStrategyClient,
  householdStrategyView,
  readHouseholdStrategy,
  type HouseholdStrategyRecord,
} from "../../packages/data/src/household-strategy-client";
import type { HouseholdStrategy } from "../../packages/domain/src/household-strategy";
import type { PreparedBudgetImportDraft } from "../../packages/domain/src/household-draft-preparation";
import type { BudgetPeriodContext } from "../../packages/charts/budget-breakdown-geometry";
import { BudgetBreakdown } from "./budget-breakdown";
import { SelectionProvider, useSelection } from "./selection";
import * as stylex from "@stylexjs/stylex";
import { tokens } from "../../packages/ui/tokens.stylex";
import {
  HouseholdBudget as BudgetSurface,
  type HouseholdBudgetSaveInput,
} from "../../packages/ui/household-budget";

export type HouseholdBudgetProps = Readonly<{
  householdId: string;
  initialRecord?: HouseholdStrategyRecord;
  onSnapshot?: (snapshot: HouseholdStrategy | null) => void;
  periodContext?: BudgetPeriodContext;
  initialImport?: PreparedBudgetImportDraft | null;
  heading?: ReactNode;
  secondaryVisual?: ReactNode;
  preparedBudgetId?: string;
  onPreparedBudgetApplied?: () => void;
  onCancelImport?: () => void;
  onDiscardImport?: () => Promise<void>;
}>;

const styles = stylex.create({
  visualPair: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    alignItems: "start",
    gap: tokens.space4,
    minWidth: 0,
    "@container surface (min-width: 52rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  visualColumn: { minWidth: 0 },
});

/** Compact, read-only budget composition used on Plan. */
export function HouseholdBudgetSummary({
  householdId,
  strategy,
  periodContext,
  currency,
}: {
  householdId: string;
  strategy: HouseholdStrategy | null;
  periodContext: BudgetPeriodContext;
  currency: string;
}) {
  return (
    <SelectionProvider id={`budget-summary:${householdId}`}>
      <BudgetBreakdown
        strategy={strategy}
        context={periodContext}
        currency={currency}
        showData={false}
        compact
      />
    </SelectionProvider>
  );
}

/** Authorized connected adapter for the reusable budget composition. */
export function HouseholdBudget({
  householdId,
  initialRecord,
  onSnapshot,
  periodContext,
  initialImport,
  secondaryVisual,
  heading,
  preparedBudgetId,
  onPreparedBudgetApplied,
  onCancelImport,
  onDiscardImport,
}: HouseholdBudgetProps) {
  const [client] = useState(() => createHouseholdStrategyClient());
  const [savedRecord, setSavedRecord] = useState<HouseholdStrategyRecord | null>(null);
  const incomingRecord = initialRecord?.householdId === householdId ? initialRecord : null;
  const record = incomingRecord
    ? savedRecord?.householdId === householdId &&
      savedRecord.snapshot &&
      savedRecord.snapshot.revision > (incomingRecord.snapshot?.revision ?? 0)
      ? { ...incomingRecord, snapshot: savedRecord.snapshot }
      : incomingRecord
    : savedRecord?.householdId === householdId
      ? savedRecord
      : null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialRecord?.householdId === householdId) return;
    let active = true;
    void readHouseholdStrategy(client, householdId)
      .then((next) => {
        if (!active) return;
        setSavedRecord(next);
        onSnapshot?.(next.snapshot);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "Budget unavailable. Try again.");
      });
    return () => {
      active = false;
    };
  }, [client, householdId, initialRecord, onSnapshot]);

  if (error) return <p role="alert">{error}</p>;
  if (!record || record.householdId !== householdId) return <PendingSignal />;

  if (!record.snapshot && !record.catalog) {
    return (
      <Surface padding="md" aria-label="Budget">
        <Text>Set the household currency before adding budget allocations.</Text>
        <Link href="/setup">{record.role === "read-only" ? "Review setup" : "Set currency"}</Link>
      </Surface>
    );
  }

  const save = async (input: HouseholdBudgetSaveInput) => {
    const response = await client.mutations.householdStrategy.save({
      input: {
        householdId,
        strategy: {
          ...input.draft,
          expectedRevision: input.expectedRevision,
          requestId: input.requestId,
        },
        ...(preparedBudgetId ? { preparedBudgetId } : {}),
      },
      view: householdStrategyView,
    });
    if (response.error || !response.result) {
      throw response.error ?? new Error("Save was not confirmed.");
    }
    const nextRecord = response.result;
    const next = nextRecord.snapshot;
    setSavedRecord((current) => {
      if (
        current?.householdId === householdId &&
        current.snapshot &&
        next &&
        current.snapshot.revision > next.revision
      ) {
        return { ...nextRecord, snapshot: current.snapshot };
      }
      return nextRecord;
    });
    onSnapshot?.(next);
    if (preparedBudgetId) onPreparedBudgetApplied?.();
  };

  return (
    <SelectionProvider id={`budget-breakdown:${householdId}`}>
      <BudgetPresentation
        record={record}
        onSave={save}
        periodContext={periodContext}
        initialImport={initialImport}
        secondaryVisual={secondaryVisual}
        heading={heading}
        onCancelImport={onCancelImport}
        onDiscardImport={onDiscardImport}
      />
    </SelectionProvider>
  );
}

function BudgetPresentation({
  record,
  onSave,
  periodContext,
  initialImport,
  secondaryVisual,
  heading,
  onCancelImport,
  onDiscardImport,
}: {
  record: HouseholdStrategyRecord;
  onSave: (input: HouseholdBudgetSaveInput) => Promise<void>;
  periodContext?: BudgetPeriodContext;
  initialImport?: PreparedBudgetImportDraft | null;
  secondaryVisual?: ReactNode;
  heading?: ReactNode;
  onCancelImport?: () => void;
  onDiscardImport?: () => Promise<void>;
}) {
  const selection = useSelection();
  // Pinned semantic choices drive the rows. Transient hover/focus can inspect
  // the chart without moving controls or changing the editable collection.
  const selectedTargetKind =
    record.snapshot?.allocations.find((rule) => rule.target.kind === selection.pinnedId)?.target
      .kind ?? (selection.pinnedId === "obligation" ? "obligation" : undefined);
  return (
    <BudgetSurface
      householdId={record.householdId}
      snapshot={record.snapshot}
      targetChoices={record.catalog?.targets ?? []}
      incomeSourceChoices={record.catalog?.incomeSources ?? []}
      currency={record.catalog?.currency ?? record.snapshot?.currency ?? ""}
      expectedRevision={record.snapshot?.revision ?? 0}
      role={record.role}
      onSave={onSave}
      selectedTargetKind={selectedTargetKind}
      onClearSelection={selection.clear}
      initialImport={initialImport}
      heading={heading}
      onCancelImport={onCancelImport}
      onDiscardImport={onDiscardImport}
      summary={
        periodContext && (record.snapshot || record.catalog) ? (
          <div {...stylex.props(styles.visualPair)}>
            <div {...stylex.props(styles.visualColumn)}>
              <BudgetBreakdown
                strategy={record.snapshot}
                context={periodContext}
                currency={record.snapshot?.currency ?? record.catalog?.currency ?? ""}
              />
            </div>
            {secondaryVisual ? (
              <div {...stylex.props(styles.visualColumn)}>{secondaryVisual}</div>
            ) : null}
          </div>
        ) : undefined
      }
    />
  );
}
