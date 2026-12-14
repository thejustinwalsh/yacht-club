"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import { moneyToDto, type MoneyDto } from "../../packages/domain/src/money";
import type {
  MonthEndEvidenceReference,
  MonthEndReviewResult,
} from "../../packages/domain/src/month-end-review";
import type {
  MonthEndReconciliation,
  SaveMonthEndReviewInput,
} from "../../packages/server/month-end-review-service";
import {
  createMonthEndReviewClient,
  monthEndReviewView,
  type HouseholdMonthEndReviewRecord,
} from "../../packages/data/src/month-end-review-client";
import { Button, Field, FieldGroup, MoneyField, Surface } from "../../packages/ui";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { AnimatedNumber } from "../../packages/ui/animated-number";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { AllocationFlow } from "../../packages/charts/allocation-flow";
import { SelectionProvider, useBehaviorScope, useInspection, useSelection } from "./selection";
import { useAppTheme } from "./app-state";
import { HouseholdShell } from "./household-shell";
import { MonthEndProviderEvidence } from "./month-end-provider-evidence";
import { ReviewNavigation } from "./review-navigation";
import { useRenderCoordinator } from "./render-coordinator";
import { s } from "./month-end-review-page.stylex";

type GoalDraft = Readonly<{ amount: string | null; source: string }>;
type Draft = Readonly<{
  closingCash: string | null;
  obligations: string | null;
  earmarks: string | null;
  closingSource: string;
  obligationsSource: string;
  earmarksSource: string;
  goals: Readonly<Record<string, GoalDraft>>;
  acknowledged: boolean;
}>;

function blankDraft(goalIds: readonly string[]): Draft {
  return {
    closingCash: null,
    obligations: null,
    earmarks: null,
    closingSource: "",
    obligationsSource: "",
    earmarksSource: "",
    goals: Object.fromEntries(goalIds.map((id) => [id, { amount: null, source: "" }])),
    acknowledged: false,
  };
}

function previousMonthInTimezone(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  if (!year || !month) throw new Error("The household timezone could not be read.");
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function lastDay(month: string): `${number}-${string}-${string}` {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function manualReference(id: string, source: string): MonthEndEvidenceReference {
  return { sourceId: id, revision: 1, provenance: `owner-reconciled:${source.trim()}` };
}

function labelFromProvenance(value: string | undefined): string {
  return value?.replace(/^owner-reconciled:/, "") ?? "";
}

function draftFromRecord(record: HouseholdMonthEndReviewRecord, goalIds: readonly string[]): Draft {
  const saved = record.record?.input;
  if (!saved) return blankDraft(goalIds);
  const funded = new Map(saved.goals.map((goal) => [goal.id, goal]));
  const evidence = saved.evidence;
  return {
    closingCash: evidence.closingCash.minor,
    obligations: evidence.obligations.minor,
    earmarks: evidence.existingEarmarks.minor,
    closingSource: labelFromProvenance(evidence.references.cashAccounts.provenance),
    obligationsSource: labelFromProvenance(evidence.references.obligations.provenance),
    earmarksSource: labelFromProvenance(evidence.references.earmarks.provenance),
    goals: Object.fromEntries(
      goalIds.map((id) => {
        const item = funded.get(id);
        return [
          id,
          {
            amount: item?.funded.minor ?? null,
            source: labelFromProvenance(item?.reference.provenance),
          },
        ];
      }),
    ),
    acknowledged:
      evidence.coverage.cashAccounts === "complete" &&
      evidence.coverage.obligations === "complete" &&
      evidence.coverage.reserves === "complete" &&
      evidence.coverage.earmarks === "complete" &&
      evidence.reconciliationFlags.every((flag) => flag.resolved),
  };
}

function ReferenceResult({ record }: { record: HouseholdMonthEndReviewRecord }) {
  const result = record.record?.result ?? null;
  const goalName = (goalId: string) =>
    record.record?.input.goals.find((goal) => goal.id === goalId)?.label ??
    record.context.goalPolicy?.goals.find((goal) => goal.id === goalId)?.label ??
    "Previously configured goal";
  if (!record.record || !result) return null;
  if (result.status === "unavailable") {
    return (
      <Surface padding="lg" tone="subtle">
        <div {...stylex.props(s.proposalStack)}>
          <h2 {...stylex.props(s.sectionTitle)}>Saved proposal</h2>
          <p {...stylex.props(s.notice)}>
            This review is saved, but the allocation is unavailable because its evidence or goal
            priorities are incomplete.
          </p>
          <ul {...stylex.props(s.list)}>
            {result.reasons.map((reason) => (
              <li key={reason} {...stylex.props(s.notice)}>
                {reason.replaceAll("-", " ")}
              </li>
            ))}
          </ul>
          <p {...stylex.props(s.meta)}>
            Review revision {record.record.revision} · saved{" "}
            {new Date(record.record.createdAt).toLocaleString()}
          </p>
        </div>
      </Surface>
    );
  }
  return (
    <Surface padding="lg" tone="subtle">
      <div {...stylex.props(s.proposalStack)}>
        <h2 {...stylex.props(s.sectionTitle)}>Saved proposal</h2>
        <div {...stylex.props(s.proposalLayout)}>
          <SelectionProvider
            id={`month-end-review-proposal:${result.reviewId}:${record.record.revision}`}
          >
            <SurplusFlow result={result} goalName={goalName} />
          </SelectionProvider>
          <div {...stylex.props(s.proposalSummary)}>
            <div aria-label="Proposal summary" {...stylex.props(s.summaryMetrics)}>
              <Metric label="Protected cash" value={result.protected.total} quiet />
              <Metric label="Remaining after goals" value={result.remainder} quiet />
            </div>
            {BigInt(result.protectedCashShortfall.minor) > 0n ? (
              <Metric label="Cash shortfall" value={result.protectedCashShortfall} warning />
            ) : null}
            <details {...stylex.props(s.breakdown)}>
              <summary {...stylex.props(s.breakdownSummary)}>Protection breakdown</summary>
              <div {...stylex.props(s.breakdownContent)}>
                <p {...stylex.props(s.notice)}>
                  Protected cash includes obligations, reserve floors, and existing earmarks;
                  earmarks are already part of closing cash.
                </p>
                <div {...stylex.props(s.breakdownRows)}>
                  <Metric label="Unpaid obligations" value={result.protected.obligations} />
                  <Metric label="Reserve floors" value={result.protected.requiredReserveBalance} />
                  <Metric label="Existing earmarks" value={result.protected.existingEarmarks} />
                  <Metric label="Month-end cash" value={result.closingCash} />
                  <Metric label="Cash shortfall" value={result.protectedCashShortfall} />
                </div>
              </div>
            </details>
          </div>
        </div>
        <p {...stylex.props(s.meta)}>
          Owner-reconciled · {record.record.input.evidence.month} close · review revision{" "}
          {record.record.revision} · saved {new Date(record.record.createdAt).toLocaleString()}
        </p>
      </div>
    </Surface>
  );
}

type ReadyMonthEndResult = Extract<MonthEndReviewResult, { status: "ready" }>;
type SurplusDestinationValue = Readonly<{
  id: string;
  label: string;
  minor: string;
  color: string;
}>;

function SurplusDestination({
  destination,
  currency,
}: {
  destination: SurplusDestinationValue;
  currency: string;
}) {
  const inspection = useInspection(destination.id);
  const amount = formatMoneyValue({ currency, minor: destination.minor });
  return (
    <button
      type="button"
      aria-label={`Inspect ${destination.label} allocation, ${amount}`}
      aria-pressed={inspection.pinned}
      data-selected={inspection.selected}
      {...inspection.props}
      {...stylex.props(s.flowLegendItem, inspection.selected ? s.flowLegendSelected : null)}
    >
      <span
        aria-hidden="true"
        {...stylex.props(s.flowSwatch)}
        style={{ backgroundColor: destination.color }}
      />
      <span {...stylex.props(s.flowLabel)}>{destination.label}</span>
      <strong {...stylex.props(s.rowValue)}>{amount}</strong>
    </button>
  );
}

function SurplusFlow({
  result,
  goalName,
}: {
  result: ReadyMonthEndResult;
  goalName: (goalId: string) => string;
}) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const scope = useBehaviorScope();
  const graphConsistent =
    result.surplus.currency === result.remainder.currency &&
    result.allocations.every(
      (allocation) => allocation.amount.currency === result.surplus.currency,
    ) &&
    result.allocations.every((allocation) => /^\d+$/.test(allocation.amount.minor)) &&
    /^\d+$/.test(result.surplus.minor) &&
    /^\d+$/.test(result.remainder.minor) &&
    result.allocations.reduce((sum, allocation) => sum + BigInt(allocation.amount.minor), 0n) +
      BigInt(result.remainder.minor) ===
      BigInt(result.surplus.minor);
  const surplusMinor = /^\d+$/.test(result.surplus.minor) ? BigInt(result.surplus.minor) : 0n;
  const allocationColors =
    theme === "dark" ? ["#FF784F", "#B49AFF", "#E5EA36"] : ["#ED4B18", "#6435D7", "#737900"];
  const flowAllocations: readonly SurplusDestinationValue[] = [
    ...result.allocations.map((allocation, index) => ({
      id: `goal:${allocation.goalId}`,
      label: goalName(allocation.goalId),
      minor: allocation.amount.minor,
      color: allocationColors[index % 2]!,
    })),
    {
      id: "remainder",
      label: "Remaining after goals",
      minor: result.remainder.minor,
      color: allocationColors[2]!,
    },
  ];
  return (
    <section
      aria-labelledby="month-end-surplus-split"
      {...stylex.props(s.flowSection)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          selection.clear();
        }
      }}
    >
      <div {...stylex.props(s.flowHeading)}>
        <div {...stylex.props(s.proposalAmount)}>
          <span {...stylex.props(s.meta)}>PROPOSED SURPLUS</span>
          <p aria-label={formatMoneyValue(result.surplus)} {...stylex.props(s.heroAmount)}>
            <span {...stylex.props(s.heroCurrency)}>{result.surplus.currency}</span>{" "}
            <span {...stylex.props(s.heroNumber)}>
              <AnimatedNumber
                value={formatMoneyValue(result.surplus).slice(result.surplus.currency.length + 1)}
              />
            </span>
          </p>
        </div>
        <span id="month-end-surplus-split" {...stylex.props(s.flowKicker)}>
          SURPLUS SPLIT
        </span>
      </div>
      {surplusMinor > 0n && graphConsistent ? (
        <>
          <AllocationFlow
            allocations={flowAllocations}
            totalMinor={result.surplus.minor}
            selectedId={selection.selectedId ?? null}
            theme={theme}
            scheduler={scheduler}
            ariaLabel={`Proposed surplus of ${formatMoneyValue(result.surplus)} split into ${[
              ...result.allocations.map((allocation) => goalName(allocation.goalId)),
              "remaining after goals",
            ].join(", ")}`}
            height={200}
            onHover={(id) => scope?.hover(id)}
            onFocus={(id) => scope?.focus(id)}
            onActivate={(id) => scope?.pin(id)}
          />
          <div role="group" aria-label="Surplus destinations" {...stylex.props(s.flowLegend)}>
            {flowAllocations.map((destination) => (
              <SurplusDestination
                key={destination.id}
                destination={destination}
                currency={result.surplus.currency}
              />
            ))}
          </div>
          {selection.pinnedId ? (
            <div {...stylex.props(s.flowActions)}>
              <Button size="compact" variant="quiet" onClick={selection.clear}>
                Clear selected destination
              </Button>
            </div>
          ) : null}
        </>
      ) : surplusMinor === 0n ? (
        <p {...stylex.props(s.notice)}>
          {BigInt(result.protectedCashShortfall.minor) > 0n
            ? "No surplus is available while protected cash is below the required amount."
            : "No surplus is available for goal allocations."}
        </p>
      ) : (
        <p role="status" {...stylex.props(s.notice)}>
          The saved allocation amounts do not reconcile with the recorded surplus, so the graph is
          unavailable.
        </p>
      )}
    </section>
  );
}

function Metric({
  label,
  value,
  quiet = false,
  warning = false,
}: {
  label: string;
  value: MoneyDto;
  quiet?: boolean;
  warning?: boolean;
}) {
  return (
    <div {...stylex.props(s.metric, quiet ? s.quietMetric : null)}>
      <span {...stylex.props(s.metricLabel)}>{label}</span>
      <strong {...stylex.props(s.amount, warning ? s.warningAmount : null)}>
        {formatMoneyValue(value)}
      </strong>
    </div>
  );
}

export default function MonthEndReviewPage() {
  const [client] = useState(createMonthEndReviewClient);
  const [record, setRecord] = useState<HouseholdMonthEndReviewRecord | null>(null);
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const [draft, setDraft] = useState<Draft>(() => blankDraft([]));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acknowledgedMonthZone, setAcknowledgedMonthZone] = useState(false);
  const saveRequestId = useRef<string | null>(null);
  const monthRequest = useRef(0);
  const initialMonth = useRef(selectedMonth);
  const updateDraft = (update: (current: Draft) => Draft) => {
    saveRequestId.current = null;
    setDraft(update);
  };

  const loadMonth = useCallback(
    async (id: string, month: string) => {
      const refs = await client.request(
        { monthEndReview: { args: { householdId: id, month }, view: monthEndReviewView } },
        { mode: "network-only" },
      );
      const snapshot = await client.readView<
        HouseholdMonthEndReviewRecord,
        ViewSelection<typeof monthEndReviewView>,
        typeof monthEndReviewView
      >(monthEndReviewView, refs.monthEndReview);
      return snapshot.data;
    },
    [client],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch("/api/session", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Sign in with household access to review the month.");
      const session: unknown = await response.json();
      if (
        !session ||
        typeof session !== "object" ||
        !("householdId" in session) ||
        typeof session.householdId !== "string"
      )
        throw new Error("Household access could not be confirmed.");
      const id = session.householdId;
      const requested = new URLSearchParams(window.location.search).get("month");
      const requestedMonth =
        requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : null;
      let current = await loadMonth(id, requestedMonth ?? initialMonth.current);
      if (active && requestedMonth) setSelectedMonth(requestedMonth);
      if (current.context.timezone && !requestedMonth) {
        const localDefault = previousMonthInTimezone(current.context.timezone);
        if (localDefault !== initialMonth.current) {
          current = await loadMonth(id, localDefault);
          if (active) setSelectedMonth(localDefault);
        }
      }
      if (active) {
        setHouseholdId(id);
        setRecord(current);
        const goalIds = current.context.goalPolicy?.goals.map((goal) => goal.id) ?? [];
        setDraft(draftFromRecord(current, goalIds));
        setAcknowledgedMonthZone(true);
      }
    })()
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : "The month-end review could not be opened.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadMonth]);

  const policy = record?.context.goalPolicy;
  const strategy = record?.context.strategy;
  const currency = strategy?.currency ?? "USD";
  const readOnly = record?.role !== "owner";
  const maxMonth = useMemo(() => {
    if (!record?.context.timezone) return "";
    try {
      return previousMonthInTimezone(record.context.timezone);
    } catch {
      return "";
    }
  }, [record?.context.timezone]);
  const isCompleted = Boolean(
    maxMonth && selectedMonth <= maxMonth && record?.month === selectedMonth && !loading,
  );
  const goals = policy?.goals ?? [];

  const changeMonth = async (month: string) => {
    const request = ++monthRequest.current;
    setSelectedMonth(month);
    saveRequestId.current = null;
    setActionError(null);
    if (!householdId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    setLoading(true);
    try {
      const next = await loadMonth(householdId, month);
      if (request !== monthRequest.current) return;
      setRecord(next);
      setDraft(draftFromRecord(next, next.context.goalPolicy?.goals.map((goal) => goal.id) ?? []));
      setAcknowledgedMonthZone(true);
    } catch (reason) {
      if (request !== monthRequest.current) return;
      setActionError(reason instanceof Error ? reason.message : "This month could not be loaded.");
    } finally {
      if (request === monthRequest.current) setLoading(false);
    }
  };

  const refresh = async (id: string, month: string) => {
    const next = await loadMonth(id, month);
    setRecord(next);
    setDraft(draftFromRecord(next, next.context.goalPolicy?.goals.map((goal) => goal.id) ?? []));
  };

  const save = async () => {
    if (!record || !householdId || !policy || !strategy) return;
    setBusy(true);
    setActionError(null);
    try {
      const amount = (minor: string | null, label: string): MoneyDto => {
        if (minor === null) throw new Error(`${label} is required before saving.`);
        if (BigInt(minor) < 0n) throw new Error(`${label} cannot be negative.`);
        return moneyToDto({ currency: strategy.currency, minor: BigInt(minor) });
      };
      const source = (value: string, label: string) => {
        if (!value.trim()) throw new Error(`Enter an evidence source for ${label.toLowerCase()}.`);
        return value.trim();
      };
      if (!draft.acknowledged)
        throw new Error("Confirm that the amounts and completeness reflect your reconciliation.");
      if (!acknowledgedMonthZone || !isCompleted)
        throw new Error("Choose a completed month in the household timezone.");
      const closingSource = source(draft.closingSource, "closing cash");
      const obligationsSource = source(draft.obligationsSource, "unpaid obligations");
      const earmarksSource = source(draft.earmarksSource, "existing earmarks");
      const cashRef = manualReference(`manual:${selectedMonth}:cash`, closingSource);
      const obligationsRef = manualReference(
        `manual:${selectedMonth}:obligations`,
        obligationsSource,
      );
      const earmarksRef = manualReference(`manual:${selectedMonth}:earmarks`, earmarksSource);
      const fundedGoals = policy.goals.map((goal) => {
        const input = draft.goals[goal.id];
        if (!input) throw new Error(`Enter the funded amount for ${goal.label}.`);
        const goalSource = source(input.source, goal.label);
        return {
          goalId: goal.id,
          funded: amount(input.amount, `${goal.label} funded amount`),
          source: `owner-reconciled:${goalSource}`,
          reference: manualReference(`manual:${selectedMonth}:goal:${goal.id}`, goalSource),
        };
      });
      const reconciliation: MonthEndReconciliation = {
        month: selectedMonth,
        closingOn: lastDay(selectedMonth),
        closingCash: amount(draft.closingCash, "Closing cash at month-end"),
        closingCashSource: `owner-reconciled:${closingSource}`,
        obligations: amount(draft.obligations, "Unpaid obligations"),
        obligationsSource: `owner-reconciled:${obligationsSource}`,
        existingEarmarks: amount(draft.earmarks, "Cash already earmarked for goals"),
        earmarksSource: `owner-reconciled:${earmarksSource}`,
        references: { cashAccounts: cashRef, obligations: obligationsRef, earmarks: earmarksRef },
        coverage: { cashAccounts: "complete", obligations: "complete", earmarks: "complete" },
        reconciliationFlags: [],
        fundedGoals,
      };
      const input: SaveMonthEndReviewInput = {
        requestId: (saveRequestId.current ??= crypto.randomUUID()),
        expectedRevision: record.record?.revision ?? 0,
        expectedGoalRevision: policy.revision,
        expectedStrategyRevision: strategy.revision,
        reconciliation,
      };
      const result = await client.mutations.monthEndReview.save({
        input: { householdId, review: input },
        view: monthEndReviewView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("The review was not confirmed as saved.");
      setRecord(result.result);
      await refresh(householdId, selectedMonth);
      saveRequestId.current = null;
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : "The month-end review could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <HouseholdShell title="Month-end review">
      <div {...stylex.props(s.reviewToolbar)}>
        <ReviewNavigation current="month-end" />
        {record ? (
          <div {...stylex.props(s.monthBar)}>
            <Field
              label="Review month"
              hint={record.context.timezone ?? "Household timezone is required."}
            >
              <input
                type="month"
                value={selectedMonth}
                max={maxMonth || undefined}
                disabled={busy}
                onChange={(event) => void changeMonth(event.target.value)}
              />
            </Field>
          </div>
        ) : null}
      </div>
      {error ? (
        <FieldGroup legend="Reconnect to your household" description={error}>
          <Button onClick={() => location.reload()}>Try again</Button>
        </FieldGroup>
      ) : loading && !record ? (
        <PendingSignal />
      ) : !record ? null : (
        <div {...stylex.props(s.stack)}>
          <div {...stylex.props(s.reviewPage)}>
            <ReferenceResult record={record} />
            {readOnly ? (
              <p {...stylex.props(s.notice)}>
                Only a household owner can update month-end evidence.
              </p>
            ) : null}
            <details
              key={selectedMonth}
              open={!record.record}
              {...stylex.props(s.evidenceDisclosure)}
            >
              <summary {...stylex.props(s.disclosureSummary)}>
                {readOnly ? "View month-end evidence" : "Review or update evidence"}
              </summary>
              <Surface padding="lg">
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                  }}
                  {...stylex.props(s.section)}
                >
                  {!(policy && strategy && record.context.timezone) ? (
                    <FieldGroup
                      bordered={false}
                      legend="Complete household setup"
                      description={`Set ${[
                        !record.context.timezone ? "the household timezone" : null,
                        !policy ? "goal priorities" : null,
                        !strategy ? "the household strategy" : null,
                      ]
                        .filter((item) => item !== null)
                        .join(" and ")} before reviewing month-end allocations.`}
                    >
                      <div {...stylex.props(s.actions)}>
                        {!record.context.timezone ? (
                          <Link href="/setup" {...stylex.props(s.link)}>
                            Set household timezone
                          </Link>
                        ) : null}
                        {!policy ? (
                          <Link href="/investments#goal-policy" {...stylex.props(s.link)}>
                            Open goal settings
                          </Link>
                        ) : null}
                        {!strategy ? (
                          <Link href="/setup" {...stylex.props(s.link)}>
                            Set household strategy
                          </Link>
                        ) : null}
                      </div>
                    </FieldGroup>
                  ) : (
                    <>
                      <div {...stylex.props(s.section)}>
                        <h2 {...stylex.props(s.sectionTitle)}>Closing cash and commitments</h2>
                        <p {...stylex.props(s.notice)}>
                          Reconcile final-day balances. Earmarks are included in closing cash;
                          obligations and reserves are protected before goal allocations.
                        </p>
                        <div {...stylex.props(s.reserveGroup)}>
                          <h3 {...stylex.props(s.reserveTitle)}>Reserve floors</h3>
                          {policy.reserves.length ? (
                            <ul {...stylex.props(s.list)}>
                              {policy.reserves.map((reserve) => (
                                <li key={reserve.id} {...stylex.props(s.row)}>
                                  <span {...stylex.props(s.rowLabel)}>{reserve.label}</span>
                                  <strong {...stylex.props(s.rowValue)}>
                                    {formatMoneyValue(reserve.minimum)}
                                  </strong>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p {...stylex.props(s.notice)}>None configured</p>
                          )}
                        </div>
                        <MonthEndProviderEvidence
                          evidence={record.providerEvidence}
                          currency={currency}
                          timezone={record.context.timezone}
                          canEdit={!readOnly && !busy && isCompleted}
                          onUse={(closingCash, closingSource) =>
                            updateDraft((value) => ({
                              ...value,
                              closingCash,
                              closingSource,
                              acknowledged: false,
                            }))
                          }
                        />
                        <div {...stylex.props(s.cashFields)}>
                          <div {...stylex.props(s.evidencePair)}>
                            <MoneyField
                              label="Closing cash at month-end"
                              currency={currency}
                              minor={draft.closingCash}
                              onChange={(minor) =>
                                updateDraft((value) => ({ ...value, closingCash: minor }))
                              }
                              disabled={readOnly || busy}
                            />
                            <Field
                              label="Evidence source for closing cash"
                              hint="For example, a statement or owner reconciliation label."
                            >
                              <input
                                value={draft.closingSource}
                                maxLength={120}
                                onChange={(event) =>
                                  updateDraft((value) => ({
                                    ...value,
                                    closingSource: event.target.value,
                                  }))
                                }
                                disabled={readOnly || busy}
                              />
                            </Field>
                          </div>
                          <div {...stylex.props(s.evidencePair)}>
                            <MoneyField
                              label="Unpaid obligations"
                              currency={currency}
                              minor={draft.obligations}
                              onChange={(minor) =>
                                updateDraft((value) => ({ ...value, obligations: minor }))
                              }
                              disabled={readOnly || busy}
                            />
                            <Field label="Evidence source for unpaid obligations">
                              <input
                                value={draft.obligationsSource}
                                maxLength={120}
                                onChange={(event) =>
                                  updateDraft((value) => ({
                                    ...value,
                                    obligationsSource: event.target.value,
                                  }))
                                }
                                disabled={readOnly || busy}
                              />
                            </Field>
                          </div>
                          <div {...stylex.props(s.evidencePair)}>
                            <MoneyField
                              label="Cash already earmarked for goals"
                              currency={currency}
                              minor={draft.earmarks}
                              onChange={(minor) =>
                                updateDraft((value) => ({ ...value, earmarks: minor }))
                              }
                              disabled={readOnly || busy}
                            />
                            <Field label="Evidence source for existing earmarks">
                              <input
                                value={draft.earmarksSource}
                                maxLength={120}
                                onChange={(event) =>
                                  updateDraft((value) => ({
                                    ...value,
                                    earmarksSource: event.target.value,
                                  }))
                                }
                                disabled={readOnly || busy}
                              />
                            </Field>
                          </div>
                        </div>
                        <p {...stylex.props(s.meta)}>
                          Reserve floors use your saved policy. Evidence sources are owner-declared.
                        </p>
                      </div>
                      <div {...stylex.props(s.section)}>
                        <h2 {...stylex.props(s.sectionTitle)}>Existing goal funding</h2>
                        <p {...stylex.props(s.notice)}>
                          Funding from cash or other sources reduces each goal's remaining target.
                        </p>
                        <ul {...stylex.props(s.list)}>
                          {goals.map((goal) => {
                            const value = draft.goals[goal.id] ?? { amount: null, source: "" };
                            return (
                              <li key={goal.id} {...stylex.props(s.goal)}>
                                <div {...stylex.props(s.goalHead)}>
                                  <strong {...stylex.props(s.goalName)}>{goal.label}</strong>
                                  <span {...stylex.props(s.meta)}>
                                    Priority {goal.priority} · target{" "}
                                    {formatMoneyValue(goal.target)}
                                  </span>
                                </div>
                                <div {...stylex.props(s.fields)}>
                                  <MoneyField
                                    label={`Existing funded amount · ${goal.label}`}
                                    currency={currency}
                                    minor={value.amount}
                                    onChange={(minor) =>
                                      updateDraft((current) => ({
                                        ...current,
                                        goals: {
                                          ...current.goals,
                                          [goal.id]: { ...value, amount: minor },
                                        },
                                      }))
                                    }
                                    disabled={readOnly || busy}
                                  />
                                  <Field label={`Evidence source · ${goal.label}`}>
                                    <input
                                      value={value.source}
                                      maxLength={120}
                                      onChange={(event) =>
                                        updateDraft((current) => ({
                                          ...current,
                                          goals: {
                                            ...current.goals,
                                            [goal.id]: { ...value, source: event.target.value },
                                          },
                                        }))
                                      }
                                      disabled={readOnly || busy}
                                    />
                                  </Field>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                      <label {...stylex.props(s.checkbox)}>
                        <input
                          type="checkbox"
                          checked={draft.acknowledged}
                          onChange={(event) =>
                            updateDraft((value) => ({
                              ...value,
                              acknowledged: event.target.checked,
                            }))
                          }
                          disabled={readOnly || busy}
                          {...stylex.props(s.check)}
                        />
                        <span>
                          I reconciled this month's amounts and completeness, including all
                          unresolved items.
                        </span>
                      </label>
                      {actionError ? (
                        <p role="alert" {...stylex.props(s.error)}>
                          {actionError}
                        </p>
                      ) : null}
                      {!isCompleted ? (
                        <p {...stylex.props(s.notice)}>
                          Only months completed in the household timezone can be saved.
                        </p>
                      ) : null}
                      <div {...stylex.props(s.actions)}>
                        {!readOnly ? (
                          <Button type="submit" disabled={busy || !isCompleted}>
                            {busy ? "Saving…" : "Save review"}
                          </Button>
                        ) : null}
                      </div>
                    </>
                  )}
                </form>
              </Surface>
            </details>
          </div>
        </div>
      )}
    </HouseholdShell>
  );
}
