"use client";

import { patchPlanningChangedEvent } from "./patch-planning-client";
import { paycheckProposalBaseline } from "../../packages/domain/src/paycheck-proposal-baseline";
import { isSupportedHouseholdTimeZone } from "../../packages/domain/src/setup";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { useRenderBehaviorWorld } from "../../packages/behaviors/render-coordinator";
import { HouseholdBudget, HouseholdBudgetSummary } from "./household-budget";
import {
  createHouseholdStrategyClient,
  readHouseholdStrategy,
  type HouseholdStrategyRecord,
} from "../../packages/data/src/household-strategy-client";
import type {
  HouseholdStrategy,
  AllocationBase,
} from "../../packages/domain/src/household-strategy";
import type { BudgetPeriodContext } from "../../packages/charts/budget-breakdown-geometry";
import { composeHouseholdStrategyPreview } from "../../packages/domain/src/household-strategy-preview";
import { SignInAction } from "./sign-in-action";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ViewSelection } from "@nkzw/fate";
import { addCalendarDays } from "../../packages/domain/src/schedules";
import * as stylex from "@stylexjs/stylex";
import {
  createSetupFateClient,
  householdPlanView,
  setupView,
  type HouseholdPlanRecord,
  type SetupDraftRecord,
} from "../../packages/data/src/setup-client";
import type { PreparedBudgetReview } from "../../packages/domain/src/household-draft-preparation";
import {
  Surface,
  ReviewRow,
  ReviewCard,
  Status,
  SourceStamp,
  FieldGroup,
  Button,
  Item,
  Group,
  Section,
  ChartFrame,
  Text,
} from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { RouteAssistant } from "./route-assistant";
import { HouseholdShell } from "./household-shell";
import { PaycheckAllocation, PlanAllocation } from "./plan-allocation";
import { planHelp } from "./plan-help";
import { PlanSpending } from "./plan-spending";
import { PlanMortgageScenario } from "./plan-mortgage-scenario";
import { PlanCreditCards } from "./plan-credit-cards";
import { PlanInvestmentSignals } from "./plan-investment-signals";
import { PlanMonthEnd } from "./plan-month-end";
import { PlanReserves } from "./plan-reserves";
import { SavedPlanSummary } from "../../packages/ui/saved-plan-summary";
import { Reveal } from "../../packages/ui/page-reveal";
import { RelativeTimestamp } from "../../packages/ui/relative-timestamp";
import { PlanPeriodHeader } from "../../packages/ui/plan-period-header";
import {
  beginLayoutTransition,
  useLayoutTransitionScope,
} from "../../packages/behaviors/layout-transition";
const styles = stylex.create({
  secondaryBudget: { display: "grid", minWidth: 0, blockSize: "100%" },
  lead: {
    color: tokens.colorTextMuted,
    lineHeight: 1.5,
    maxWidth: 680,
    margin: 0,
  },
  priorityTitle: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    letterSpacing: "-0.02em",
    margin: 0,
    marginBottom: tokens.space3,
  },
  reviewAction: {
    alignItems: "center",
    backgroundColor: tokens.colorPrimary,
    borderRadius: tokens.radiusSm,
    color: tokens.colorPrimaryText,
    display: "inline-flex",
    fontFamily: tokens.fontHeading,
    fontWeight: 650,
    justifyContent: "space-between",
    gap: tokens.space3,
    width: "100%",
    minHeight: 44,
    paddingBlock: tokens.space2,
    paddingInline: tokens.space4,
    textDecoration: "none",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    transitionDuration: "140ms",
    transitionProperty: "background-color, transform",
    transitionTimingFunction: "ease-out",
    ":hover": { backgroundColor: "#F2F56A" },
    ":active": { transform: "translateY(1px)" },
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 3,
      outlineStyle: "solid",
      outlineWidth: 3,
    },
  },
  rows: {
    listStyle: "none",
    padding: 0,
    margin: 0,
    display: "grid",
    gap: tokens.space3,
  },
  link: {
    color: tokens.colorText,
    textDecoration: "underline",
    textUnderlineOffset: 4,
    display: "inline-flex",
    alignItems: "center",
    minHeight: 44,
  },
  budgetHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: tokens.space3,
  },
  reviewCard: {
    gap: tokens.space3,
    padding: tokens.space3,
  },
});
function PlanContent({ surface = "plan" }: { surface?: "plan" | "budget" }) {
  const [client] = useState(() => createSetupFateClient());
  const [strategyClient] = useState(() => createHouseholdStrategyClient());
  const [budgetRecord, setBudgetRecord] = useState<HouseholdStrategyRecord | null>(null);
  const [strategy, setStrategy] = useState<HouseholdStrategy | null>(null);
  const [record, setRecord] = useState<HouseholdPlanRecord | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [preparedBudgetReview, setPreparedBudgetReview] = useState<PreparedBudgetReview | null>(
    null,
  );
  const [preparedBudgetReady, setPreparedBudgetReady] = useState(false);
  const [preparedBudgetError, setPreparedBudgetError] = useState<string | null>(null);
  const discardPreparedBudgetRequest = useRef<{ stageId: string; requestId: string } | null>(null);
  const hasPlan = Boolean(record?.plan);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { scope: layoutScope, snapshot: layoutSnapshot } = useLayoutTransitionScope(
    "plan",
    useRenderBehaviorWorld(),
  );
  useEffect(() => {
    let active = true;
    let loading = false;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = new AbortController();
    const refresh = async () => {
      if (!active || loading) return;
      clearTimeout(timer);
      loading = true;
      let accessDenied = false;
      try {
        const response = await fetch("/api/session", {
          cache: "no-store",
          signal: abort.signal,
        });
        accessDenied = response.status === 401 || response.status === 403;
        if (active) setNeedsSignIn(response.status === 401);
        if (!response.ok)
          throw new Error(
            response.status === 401
              ? "Sign in to open your plan."
              : response.status === 403
                ? "Your account needs household access."
                : "Your plan is temporarily unavailable.",
          );
        const { householdId } = await response.json();
        const [refs, budget] = await Promise.all([
          client.request(
            { householdPlan: { args: { householdId }, view: householdPlanView } },
            { mode: "network-only" },
          ),
          readHouseholdStrategy(strategyClient, householdId),
        ]);
        const result = await client.readView<
          HouseholdPlanRecord,
          ViewSelection<typeof householdPlanView>,
          typeof householdPlanView
        >(householdPlanView, refs.householdPlan);
        let stagedBudget: PreparedBudgetReview | null = null;
        let stagedBudgetReady = false;
        let stagedBudgetError: string | null = null;
        if (surface === "budget" && result.data.role === "owner") {
          try {
            const setupRefs = await client.request(
              { setup: { args: { householdId }, view: setupView } },
              { mode: "network-only" },
            );
            const setup = await client.readView<
              SetupDraftRecord,
              ViewSelection<typeof setupView>,
              typeof setupView
            >(setupView, setupRefs.setup);
            if (setup.data.householdId !== householdId)
              throw new Error("The prepared budget belongs to a different household.");
            const candidate = setup.data.role === "owner" ? setup.data.preparedBudgetReview : null;
            stagedBudget = candidate;
            stagedBudgetReady = Boolean(
              candidate &&
              candidate.setupRevision === setup.data.revision &&
              setup.data.completion?.setupRevision === setup.data.revision,
            );
          } catch (reason) {
            stagedBudgetError =
              reason instanceof Error ? reason.message : "The prepared budget could not be loaded.";
          }
        }
        if (active) {
          if (surface === "budget") {
            setPreparedBudgetReview(stagedBudget);
            setPreparedBudgetReady(stagedBudgetReady);
            setPreparedBudgetError(stagedBudgetError);
          }
          setBudgetRecord((previous) =>
            previous?.householdId === budget.householdId &&
            (previous.snapshot?.revision ?? 0) > (budget.snapshot?.revision ?? 0)
              ? previous
              : budget,
          );
          setStrategy((previous) =>
            previous &&
            previous.householdId === householdId &&
            previous.revision > (budget.snapshot?.revision ?? 0)
              ? previous
              : budget.snapshot,
          );
          setRecord((previous) =>
            JSON.stringify(previous) === JSON.stringify(result.data) ? previous : result.data,
          );
          setError(null);
          setRefreshError(null);
          loaded = true;
        }
      } catch (reason) {
        if (!active) return;
        const denied =
          accessDenied ||
          (typeof reason === "object" &&
            reason !== null &&
            "code" in reason &&
            (reason.code === "UNAUTHORIZED" || reason.code === "FORBIDDEN"));
        if (denied || !loaded) {
          if (
            typeof reason === "object" &&
            reason !== null &&
            "code" in reason &&
            reason.code === "UNAUTHORIZED"
          )
            setNeedsSignIn(true);
          setRecord(null);
          setBudgetRecord(null);
          setStrategy(null);
          setError(reason instanceof Error ? reason.message : "Your plan could not be loaded.");
        } else {
          setRefreshError("Updates are temporarily unavailable. Showing the last loaded plan.");
        }
      } finally {
        loading = false;
        if (active && !document.hidden) timer = setTimeout(() => void refresh(), 60_000);
      }
    };
    const onVisibility = () => {
      clearTimeout(timer);
      if (!document.hidden) void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(patchPlanningChangedEvent, onVisibility);
    return () => {
      active = false;
      abort.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(patchPlanningChangedEvent, onVisibility);
    };
  }, [client, strategyClient, surface]);
  useEffect(() => {
    if (!hasPlan || error || !layoutScope || typeof document === "undefined") return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      !beginLayoutTransition(layoutScope, {
        hidden: document.hidden,
        reducedMotion,
        reason: "data",
      })
    )
      return;
    if (reducedMotion) return;
    const settle = window.setTimeout(() => layoutScope.dispatch({ type: "settle" }), 620);
    const onVisibility = () => {
      if (document.hidden) layoutScope.dispatch({ type: "cancel" });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(settle);
      document.removeEventListener("visibilitychange", onVisibility);
      layoutScope.dispatch({ type: "cancel" });
    };
  }, [error, layoutScope, hasPlan, record?.householdId]);
  const plan = record?.plan,
    preview = plan?.payPeriodPreview;
  const onBudgetSnapshot = (next: HouseholdStrategy | null) => {
    setBudgetRecord((current) =>
      next && current && record && current.householdId === record.householdId
        ? { ...current, snapshot: next }
        : current,
    );
    setStrategy(next);
  };
  const discardPreparedBudget = async () => {
    if (!record || !preparedBudgetReview) return;
    if (discardPreparedBudgetRequest.current?.stageId !== preparedBudgetReview.id) {
      discardPreparedBudgetRequest.current = {
        stageId: preparedBudgetReview.id,
        requestId: crypto.randomUUID(),
      };
    }
    setPreparedBudgetError(null);
    const { result, error: mutationError } = await client.mutations.setup[
      "discard-prepared-budget"
    ]({
      input: {
        householdId: record.householdId,
        expectedStageId: preparedBudgetReview.id,
        requestId: discardPreparedBudgetRequest.current.requestId,
      },
      view: setupView,
    });
    if (mutationError || !result)
      throw new Error("The prepared budget could not be discarded. Reload and try again.");
    if (result.householdId !== record.householdId)
      throw new Error("The prepared budget belongs to a different household.");
    discardPreparedBudgetRequest.current = null;
    setPreparedBudgetReview(result.preparedBudgetReview);
    setPreparedBudgetReady(false);
  };
  const obligationLabels = new Map(
    plan && plan.sourceDraft.obligations.status !== "not-entered"
      ? plan.sourceDraft.obligations.value.map((item): [string, string] => [item.id, item.label])
      : [],
  );
  const current = record?.currentAllocation;
  const allocationStrategy =
    current?.proposal.strategyRevision === strategy?.revision ? strategy : null;
  const allocationLabels = new Map(
    allocationStrategy?.allocations.map((item): [string, string] => [item.id, item.label]) ?? [],
  );
  const categoryLabels = new Map(
    allocationStrategy?.categories?.map((item): [string, string] => [item.id, item.label]) ?? [],
  );
  const review = current?.review;
  const aggregate = current?.aggregate ?? null;
  const aggregateUnavailable = Boolean(
    aggregate && (aggregate.status === "mixed-currencies" || aggregate.status === "unavailable"),
  );
  const allocationAvailable = Boolean((review || preview) && !aggregateUnavailable);
  const budgetNeedsReview = Boolean(
    review?.status === "completed" &&
    strategy &&
    current?.proposal.strategyRevision !== strategy.revision,
  );
  const activity = current?.activity;
  const spendingActivity = aggregate
    ? !aggregateUnavailable && aggregate.spending && aggregate.netSpending
      ? {
          dailyActivity: aggregate.dailyActivity,
          spending: aggregate.spending,
          netSpending: aggregate.netSpending,
          availableSpending: aggregate.availableSpending,
          remainingReserved: aggregate.remainingReserved,
        }
      : null
    : current?.activity;
  const baseline =
    review && !aggregate ? paycheckProposalBaseline(review, current?.proposal) : null;
  const period = aggregate ? aggregate.period : (review?.period ?? preview?.period);
  // A valid overlapping aggregate supplies one household planning window and
  // only the confirmed bases/reservations from the reviews that formed it.
  // An unavailable household aggregate must not silently show an anchor-only budget.
  const useCombinedBudgetContext =
    aggregate?.status === "combined-period" && aggregate.period !== null;
  const budgetPeriod = aggregateUnavailable
    ? undefined
    : useCombinedBudgetContext
      ? aggregate.period
      : (review?.period ?? preview?.period);
  const budgetAvailable = useCombinedBudgetContext
    ? (aggregate.actualIncome ?? undefined)
    : (review?.actualIncome ??
      (plan?.sourceDraft.availableFunds.status !== "not-entered"
        ? plan?.sourceDraft.availableFunds.value
        : undefined));
  const budgetBases: AllocationBase[] = useCombinedBudgetContext
    ? [...(current?.budgetConfirmedBases ?? [])]
    : [];
  if (!useCombinedBudgetContext && review) {
    const source = {
      incomeSourceId: review.deposit.sourceIncomeId,
      on: review.deposit.confirmedOn,
    };
    budgetBases.push({ ...source, basis: "confirmed-net-pay", amount: review.actualIncome });
    if (review.confirmedGrossPay)
      budgetBases.push({ ...source, basis: "gross-pay", amount: review.confirmedGrossPay });
  }
  const budgetPeriodContext: BudgetPeriodContext | undefined = budgetPeriod
    ? {
        period: budgetPeriod,
        confirmedBases: budgetBases,
        ...(budgetAvailable
          ? {
              reservationInput: {
                availableFunds: budgetAvailable,
                alreadyReserved: useCombinedBudgetContext
                  ? (current?.budgetReservations ?? [])
                  : (review?.reservations ?? preview?.reservations ?? []),
              },
            }
          : {}),
        incomeSchedules:
          plan?.sourceDraft.incomeSources.status !== "not-entered" &&
          plan?.sourceDraft.incomeSources
            ? plan.sourceDraft.incomeSources.value.map((source) => ({
                incomeSourceId: source.id,
                schedule: source.schedule,
              }))
            : [],
      }
    : undefined;
  const strategyPreview =
    !review &&
    strategy &&
    preview?.period &&
    plan?.sourceDraft.availableFunds.status !== "not-entered" &&
    plan?.sourceDraft.availableFunds
      ? composeHouseholdStrategyPreview({
          period: preview.period,
          availableFunds: plan.sourceDraft.availableFunds.value,
          alreadyReserved: preview.reservations,
          strategy,
          confirmedBases: [],
          incomeSchedules:
            plan.sourceDraft.incomeSources.status === "not-entered"
              ? []
              : plan.sourceDraft.incomeSources.value.map((source) => ({
                  incomeSourceId: source.id,
                  schedule: source.schedule,
                })),
        })
      : null;
  const remaining = aggregate
    ? aggregate.availableSpending
    : strategyPreview
      ? strategyPreview.remainingCash
      : (activity?.availableSpending ?? baseline?.flexibleRemainder ?? preview?.safeToSpend);
  const reserved = aggregate
    ? aggregate.remainingReserved
    : strategyPreview
      ? strategyPreview.committedCash
        ? {
            currency: strategyPreview.reserved.currency,
            minor: String(
              BigInt(strategyPreview.reserved.minor) + BigInt(strategyPreview.committedCash.minor),
            ),
          }
        : null
      : (activity?.remainingReserved ?? baseline?.reserved ?? preview?.reserved);
  const reservations = aggregate
    ? aggregate.reservationOccurrences
    : (strategyPreview?.reservations ?? review?.reservations ?? preview?.reservations ?? []);
  const nextPayday = aggregate
    ? aggregate.nextPaydayOn
    : review?.period
      ? addCalendarDays(review.period.endsOn, 1)
      : preview?.nextExpectedPaydayOn;
  const spendingAvailable = Boolean(spendingActivity?.dailyActivity && period);
  const budgetPlacedInActivity = Boolean(
    allocationAvailable && !spendingAvailable && budgetPeriodContext,
  );
  const budgetCurrency =
    strategy?.currency ??
    budgetRecord?.catalog?.currency ??
    (plan && plan.sourceDraft.baseCurrency.status !== "not-entered"
      ? plan.sourceDraft.baseCurrency.value
      : "");
  const budgetSummary = record ? (
    <Surface padding="md" aria-label="Budget summary">
      <div {...stylex.props(styles.budgetHeading)}>
        <h2 {...stylex.props(styles.priorityTitle)}>Budget</h2>
        <Link href="/budget" {...stylex.props(styles.link)} aria-label="Budget details">
          Details →
        </Link>
      </div>
      {budgetPeriodContext && budgetCurrency ? (
        <HouseholdBudgetSummary
          householdId={record.householdId}
          strategy={strategy}
          periodContext={budgetPeriodContext}
          currency={budgetCurrency}
        />
      ) : (
        <p {...stylex.props(styles.lead)}>
          {budgetCurrency ? "Pay period needed." : "Set currency."}
        </p>
      )}
    </Surface>
  ) : null;
  const allocationChart = review ? (
    <PaycheckAllocation
      density="compact"
      showData={surface === "budget"}
      obligationLabels={obligationLabels}
      allocationLabels={allocationLabels}
      categoryLabels={categoryLabels}
      review={review}
      activity={activity}
      proposal={current?.proposal}
      aggregate={aggregate}
    />
  ) : (
    <PlanAllocation
      density="compact"
      showData={surface === "budget"}
      obligationLabels={obligationLabels}
      strategyPreview={strategyPreview}
      allocationLabels={allocationLabels}
      preview={
        strategyPreview
          ? {
              ...preview!,
              reserved: strategyPreview.reserved,
              safeToSpend: strategyPreview.remainingCash,
              reservations: strategyPreview.reservations,
            }
          : preview!
      }
    />
  );
  if (surface === "budget" && record && !error) {
    return (
      <HouseholdShell
        title="Budget"
        header={
          plan ? (
            <PlanPeriodHeader
              startsOn={period?.startsOn ?? null}
              endsOn={period?.endsOn ?? null}
              nextPayday={nextPayday ?? null}
              source={
                <SourceStamp
                  source={current ? "Current plan" : "Saved preview"}
                  kind="manual"
                  asOf={
                    <RelativeTimestamp
                      value={current?.updatedAt ?? current?.savedAt ?? plan.completedAt}
                    />
                  }
                />
              }
            />
          ) : undefined
        }
      >
        {refreshError ? (
          <Status tone="warning" role="status">
            {refreshError}
          </Status>
        ) : null}
        {preparedBudgetError ? (
          <Status tone="warning" role="status">
            {preparedBudgetError}
          </Status>
        ) : null}
        {record.role === "owner" && preparedBudgetReview && !preparedBudgetReady ? (
          <Status tone="warning" role="status">
            Prepared budget ·{" "}
            {preparedBudgetReview.budget.allocations.length +
              preparedBudgetReview.budget.candidates.length}{" "}
            allocations{" "}
            <Link href="/setup" {...stylex.props(styles.link)}>
              Review setup
            </Link>
          </Status>
        ) : null}
        <Section layout="grid" density="compact" aria-label="Budget overview">
          <Item span={8} mediumSpan={4}>
            <SavedPlanSummary
              density="compact"
              label={aggregate ? "Available to spend" : "After commitments"}
              amount={
                aggregateUnavailable || !remaining ? "Not yet known" : formatMoneyValue(remaining)
              }
              reserved={
                aggregateUnavailable || !reserved ? "Not yet known" : formatMoneyValue(reserved)
              }
              nextPayday={nextPayday ?? "Not yet set"}
              showNextPayday={false}
              status={
                !review && preview?.status === "estimated" ? (
                  <Status tone="warning">Uses estimates</Status>
                ) : null
              }
            />
          </Item>
          {plan ? (
            <Item span={4} mediumSpan={2}>
              <PlanCreditCards
                key={`${record.householdId}:${record.role}`}
                householdId={record.householdId}
                role={record.role}
                strategyRevision={strategy?.revision ?? 0}
                summaryOnly
              />
            </Item>
          ) : null}
        </Section>
        {allocationAvailable ? (
          <Section layout="grid" density="compact" aria-label="Pay period allocation">
            <Item span={12}>{allocationChart}</Item>
          </Section>
        ) : null}
        <div id="household-budget">
          <HouseholdBudget
            key={
              record.role === "owner" && preparedBudgetReady && preparedBudgetReview
                ? `prepared:${record.householdId}:${preparedBudgetReview.id}`
                : `saved:${record.householdId}`
            }
            heading={
              record.role === "owner" && preparedBudgetReady && preparedBudgetReview ? (
                <h2 {...stylex.props(styles.priorityTitle)}>Review prepared budget</h2>
              ) : (
                <h2 {...stylex.props(styles.priorityTitle)}>Allocations</h2>
              )
            }
            initialRecord={budgetRecord ?? undefined}
            householdId={record.householdId}
            onSnapshot={onBudgetSnapshot}
            periodContext={budgetPeriodContext}
            secondaryVisual={
              spendingActivity?.dailyActivity && period ? (
                <PlanSpending activity={spendingActivity} period={period} showData />
              ) : (
                <ChartFrame density="compact" title="Spending rhythm" detail="Purchases · refunds">
                  <Text>Recorded spending isn’t available for this period.</Text>
                </ChartFrame>
              )
            }
            initialImport={
              record.role === "owner" && preparedBudgetReady
                ? preparedBudgetReview?.budget
                : undefined
            }
            preparedBudgetId={
              record.role === "owner" && preparedBudgetReady ? preparedBudgetReview?.id : undefined
            }
            onPreparedBudgetApplied={() => {
              setPreparedBudgetReview(null);
              setPreparedBudgetReady(false);
            }}
            onDiscardImport={
              record.role === "owner" && preparedBudgetReady ? discardPreparedBudget : undefined
            }
          />
        </div>
        {plan ? (
          <>
            {reservations.length > 0 ? (
              <Surface padding="md" aria-label="Commitments">
                <h2 {...stylex.props(styles.priorityTitle)}>Commitments</h2>
                <ul {...stylex.props(styles.rows)}>
                  {reservations.map((item) => (
                    <ReviewRow
                      key={`${item.obligationId}:${item.dueOn}`}
                      title={
                        plan.sourceDraft.obligations.status === "not-entered"
                          ? "Commitment"
                          : (plan.sourceDraft.obligations.value.find(
                              (value) => value.id === item.obligationId,
                            )?.label ?? "Commitment")
                      }
                      amount={formatMoneyValue(
                        activity?.reservations.find(
                          (entry) =>
                            entry.obligationId === item.obligationId && entry.dueOn === item.dueOn,
                        )?.remaining ?? item.amount,
                      )}
                      description={`Due ${item.dueOn}`}
                    />
                  ))}
                </ul>
              </Surface>
            ) : null}
          </>
        ) : null}
        {plan ? (
          <PlanReserves
            householdId={record.householdId}
            currency={
              plan.sourceDraft.baseCurrency.status === "not-entered"
                ? ""
                : plan.sourceDraft.baseCurrency.value
            }
            asOfOn={
              plan.sourceDraft.asOfOn.status === "not-entered" ? "" : plan.sourceDraft.asOfOn.value
            }
          />
        ) : null}
        <PlanCreditCards
          key={`${record.householdId}:${record.role}`}
          householdId={record.householdId}
          role={record.role}
          strategyRevision={strategy?.revision ?? 0}
        />
        <RouteAssistant help={planHelp} available />
      </HouseholdShell>
    );
  }
  return (
    <HouseholdShell
      title={surface === "budget" ? "Budget" : "Plan"}
      header={
        plan && !error ? (
          <PlanPeriodHeader
            startsOn={period?.startsOn ?? null}
            endsOn={period?.endsOn ?? null}
            nextPayday={nextPayday ?? null}
            source={
              <SourceStamp
                source={current ? "Current plan" : "Saved preview"}
                kind="manual"
                asOf={
                  <RelativeTimestamp
                    value={current?.updatedAt ?? current?.savedAt ?? plan.completedAt}
                  />
                }
              />
            }
          />
        ) : undefined
      }
    >
      {refreshError && record && !error ? (
        <Status tone="warning" role="status">
          {refreshError}
        </Status>
      ) : null}
      {plan &&
      !error &&
      (plan.sourceDraft.householdTimeZone.status !== "known" ||
        !isSupportedHouseholdTimeZone(plan.sourceDraft.householdTimeZone.value)) ? (
        <FieldGroup legend="Set your household time zone">
          <Link href="/setup" {...stylex.props(styles.link)}>
            Set time zone
          </Link>
        </FieldGroup>
      ) : null}
      {error ? (
        <FieldGroup
          legend={needsSignIn ? "Sign in to open your plan" : "Plan could not be loaded"}
          description={error}
        >
          {needsSignIn ? (
            <SignInAction />
          ) : (
            <Button onClick={() => location.reload()}>Try again</Button>
          )}
        </FieldGroup>
      ) : !record ? (
        <PendingSignal />
      ) : !plan ? (
        <>
          <Group gap="xl">
            <FieldGroup
              legend="Complete your pay-period setup"
              description="Funds, pay dates, and commitments needed."
            >
              <Link {...stylex.props(styles.reviewAction)} href="/setup">
                {record.role === "read-only" ? "Review setup" : "Continue setup"}{" "}
                <span aria-hidden="true">→</span>
              </Link>
            </FieldGroup>
            <div id="household-budget">
              <Surface padding="md" aria-label="Budget summary">
                <h2 {...stylex.props(styles.priorityTitle)}>Budget</h2>
                {budgetPeriodContext ? (
                  <HouseholdBudgetSummary
                    householdId={record.householdId}
                    strategy={strategy}
                    periodContext={budgetPeriodContext}
                    currency={strategy?.currency ?? ""}
                  />
                ) : (
                  <p {...stylex.props(styles.lead)}>Pay period needed.</p>
                )}
                <Link href="/budget" {...stylex.props(styles.link)}>
                  Open budget →
                </Link>
              </Surface>
            </div>
            <Section layout="grid" aria-label="Saved household plan">
              <Item span={12}>
                <PlanReserves
                  householdId={record.householdId}
                  currency={strategy?.currency ?? ""}
                  asOfOn=""
                  summaryOnly
                />
              </Item>
              <Item span={12}>
                <PlanMortgageScenario
                  key={record.householdId}
                  householdId={record.householdId}
                  strategy={strategy}
                  onStrategyChange={setStrategy}
                />
              </Item>
              <Item span={12}>
                <PlanInvestmentSignals key={record.householdId} householdId={record.householdId} />
              </Item>
            </Section>
          </Group>
        </>
      ) : (
        <>
          <Group gap="md">
            <Section
              layout="grid"
              density="compact"
              aria-label="Plan overview"
              data-layout-phase={layoutSnapshot.phase}
              aria-busy={layoutSnapshot.phase === "entering"}
            >
              <Item span={8} mediumSpan={4}>
                <Reveal stage={1} shine>
                  <SavedPlanSummary
                    density="compact"
                    label={
                      aggregate
                        ? "Available to spend"
                        : strategyPreview
                          ? "Planned spending"
                          : activity
                            ? "Available this period"
                            : "After commitments"
                    }
                    amount={
                      aggregateUnavailable
                        ? "Not yet known"
                        : remaining
                          ? formatMoneyValue(remaining)
                          : "Not yet known"
                    }
                    reserved={
                      aggregateUnavailable
                        ? "Not yet known"
                        : reserved
                          ? formatMoneyValue(reserved)
                          : "Not yet known"
                    }
                    nextPayday={nextPayday ?? "Not yet set"}
                    showNextPayday={false}
                    status={
                      !review && preview?.status === "estimated" ? (
                        <Status tone="warning">Uses estimates</Status>
                      ) : null
                    }
                    footer={
                      aggregateUnavailable ? (
                        <p {...stylex.props(styles.lead)}>
                          {aggregate?.status === "mixed-currencies"
                            ? "Mixed currencies; totals can’t be combined."
                            : aggregate?.unresolved.some(
                                  (entry) => entry.reason === "missing-occurrence-scope",
                                )
                              ? "Allocation dates needed."
                              : aggregate?.unresolved.some(
                                    (entry) => entry.reason === "conflicting-occurrence",
                                  )
                                ? "Conflicting allocation dates."
                                : "Paycheck review needed."}
                        </p>
                      ) : budgetNeedsReview ? undefined : activity ||
                        (aggregate &&
                          !aggregateUnavailable) ? undefined : current?.activityUnavailable ? (
                        <p {...stylex.props(styles.lead)}>
                          {current.activityUnavailable === "corrected-attribution"
                            ? "Bill assignment needed"
                            : current.activityUnavailable === "overlapping-periods"
                              ? "Overlapping periods"
                              : current.activityUnavailable === "mixed-currencies"
                                ? "Currency conversion needed"
                                : "Activity unavailable"}
                        </p>
                      ) : undefined
                    }
                  />
                </Reveal>
              </Item>
              <Item span={4} mediumSpan={2}>
                <Reveal stage={2}>
                  <ReviewCard
                    {...stylex.props(styles.reviewCard)}
                    icon={
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                      >
                        {review?.status === "completed" && !budgetNeedsReview ? (
                          <path d="m5 12 4 4L19 6" />
                        ) : (
                          <>
                            <circle cx="12" cy="12" r="8" />
                            <path d="M12 7v5l3 2" />
                          </>
                        )}
                      </svg>
                    }
                    title={
                      budgetNeedsReview
                        ? "Budget changed"
                        : review?.status === "completed"
                          ? "Pay period reviewed"
                          : review
                            ? "Paycheck review"
                            : "Awaiting paycheck"
                    }
                    description={
                      review ? (
                        <time dateTime={review.deposit.confirmedOn}>
                          {review.deposit.confirmedOn}
                        </time>
                      ) : undefined
                    }
                  >
                    {review ? (
                      <Link
                        href={`/paycheck-reviews?source=${encodeURIComponent(review.deposit.eventId)}`}
                        {...stylex.props(styles.reviewAction)}
                      >
                        {budgetNeedsReview
                          ? "Review changes"
                          : review.status === "completed"
                            ? "View review"
                            : "Review paycheck"}
                        <span aria-hidden="true">→</span>
                      </Link>
                    ) : null}
                  </ReviewCard>
                </Reveal>
              </Item>
            </Section>
            <Section layout="grid" density="compact" aria-label="Mortgage outcome and coverage">
              <Item span={8} mediumSpan={4}>
                <Reveal stage={3} shine>
                  <PlanMortgageScenario
                    key={record.householdId}
                    householdId={record.householdId}
                    strategy={strategy}
                    onStrategyChange={setStrategy}
                  />
                </Reveal>
              </Item>
              <Item span={4} mediumSpan={2}>
                <Group gap="md">
                  <PlanReserves
                    key={record.householdId}
                    householdId={record.householdId}
                    currency={budgetCurrency}
                    asOfOn={
                      plan.sourceDraft.asOfOn.status === "not-entered"
                        ? ""
                        : plan.sourceDraft.asOfOn.value
                    }
                    summaryOnly
                  />
                  <PlanCreditCards
                    key={`${record.householdId}:${record.role}`}
                    householdId={record.householdId}
                    role={record.role}
                    strategyRevision={strategy?.revision ?? 0}
                    summaryOnly
                  />
                </Group>
              </Item>
            </Section>
            {allocationAvailable || (spendingActivity?.dailyActivity && period) ? (
              <Section layout="grid" density="compact" aria-label="Pay period activity">
                {allocationAvailable ? (
                  <Item
                    span={spendingAvailable || budgetPeriodContext ? 6 : 12}
                    mediumSpan={spendingAvailable || budgetPeriodContext ? 3 : 6}
                  >
                    <Reveal stage={4} shine stretch>
                      {allocationChart}
                    </Reveal>
                  </Item>
                ) : null}
                {!spendingAvailable && budgetPeriodContext ? (
                  <Item span={6} mediumSpan={3}>
                    {budgetSummary}
                  </Item>
                ) : null}
                {spendingActivity?.dailyActivity && period ? (
                  <Item
                    span={allocationAvailable ? 6 : 12}
                    mediumSpan={allocationAvailable ? 3 : 6}
                    size="chart"
                  >
                    <Reveal stage={4} shine stretch>
                      <PlanSpending activity={spendingActivity} period={period} showData={false} />
                    </Reveal>
                  </Item>
                ) : null}
              </Section>
            ) : null}
            <PlanInvestmentSignals key={record.householdId} householdId={record.householdId} />
            <Section layout="grid" density="compact" aria-label="Budget and reserves">
              {budgetPlacedInActivity ? null : (
                <Item span={8} mediumSpan={3}>
                  <div id="household-budget" {...stylex.props(styles.secondaryBudget)}>
                    {budgetSummary}
                  </div>
                </Item>
              )}
              <Item span={budgetPlacedInActivity ? 6 : 4} mediumSpan={3}>
                {budgetPlacedInActivity ? (
                  <PlanMonthEnd key={record.householdId} householdId={record.householdId} />
                ) : (
                  <PlanMonthEnd key={record.householdId} householdId={record.householdId} />
                )}
              </Item>
            </Section>
          </Group>
        </>
      )}
      <RouteAssistant help={planHelp} available={Boolean(record && !error)} />
    </HouseholdShell>
  );
}

export default function HouseholdPlan() {
  return <PlanContent />;
}

export function HouseholdBudgetPage() {
  return <PlanContent surface="budget" />;
}
