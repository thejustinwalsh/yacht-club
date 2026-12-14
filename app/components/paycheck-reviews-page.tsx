"use client";
import { ReviewNavigation } from "./review-navigation";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import {
  createPaycheckReviewClient,
  paycheckReviewsView,
  type HouseholdPaycheckReviewsRecord,
} from "../../packages/data/src/paycheck-review-client";
import { paycheckProposalBaseline } from "../../packages/domain/src/paycheck-proposal-baseline";
import { moneyFromDto, moneyToDto, type MoneyDto } from "../../packages/domain/src/money";
import {
  eligibleSavingsReserveTargets,
  type PaycheckReviewDto,
  type PaycheckSavingsTreatmentChoice,
} from "../../packages/domain/src/paycheck-review";
import type { SetupValue } from "../../packages/domain/src/setup";
import {
  ReviewConfigurationEditor,
  PaycheckReviewSummary,
} from "../../packages/ui/paycheck-review";
import {
  Amount,
  Bento,
  BentoItem,
  Button,
  FieldGroup,
  ReviewRow,
  Status,
  Surface,
} from "../../packages/ui";
import { Timestamp } from "../../packages/ui/timestamp";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { HouseholdShell } from "./household-shell";
import { PaycheckAllocation } from "./plan-allocation";
import { PaycheckActivityPanel } from "./paycheck-activity-panel";
import { RouteAssistant } from "./route-assistant";
import { s } from "./paycheck-reviews-page.stylex";
const help = {
  description:
    "General guidance about paycheck reviews and proposed savings. No account data is sent to a model.",
  suggestions: [
    { label: "What does this reserve?", prompt: "What does this reserve?" },
    { label: "What should I review?", prompt: "What should I review before saving?" },
  ],
  answer(input: string) {
    return /reserve|saving|review|check/.test(input)
      ? "A paycheck review starts from a posted deposit. Check the income source, dated commitments, savings reservation, and flexible remainder. Missing information stays visible; it is never assumed to be zero."
      : "A paycheck review starts from a posted deposit. Choose the income source it belongs to and enter a savings reservation. Missing information stays visible; it is never assumed to be zero.";
  },
};

function BlockedPaycheckLead({
  review,
  onEdit,
  readOnly,
}: {
  review: PaycheckReviewDto;
  onEdit: () => void;
  readOnly: boolean;
}) {
  const missing = review.missing.map(missingPaycheckGuidance);
  return (
    <Surface padding="md" role="group" aria-label="Blocked paycheck review">
      <div {...stylex.props(s.blockedLead)}>
        <header {...stylex.props(s.depositLead)}>
          <div>
            <span {...stylex.props(s.depositLabel)}>Confirmed deposit</span>
            <Amount size="display" tone="positive">
              {formatMoneyValue(review.actualIncome)}
            </Amount>
            <p {...stylex.props(s.depositDate)}>
              Posted {review.deposit.confirmedOn}
              {review.period
                ? ` · Pay period ${review.period.startsOn}–${review.period.endsOn}`
                : " · Pay period needs details"}
            </p>
          </div>
          <Status tone="warning">Needs details</Status>
        </header>
        <section {...stylex.props(s.blocker)} aria-label="Next step">
          <div>
            <h2 {...stylex.props(s.blockerTitle)}>Next step</h2>
            <p {...stylex.props(s.notice)}>
              {missing[0] ??
                "Complete the missing paycheck details before allocating this deposit."}
            </p>
          </div>
          {!readOnly ? (
            <Button variant="secondary" onClick={onEdit}>
              Update review
            </Button>
          ) : null}
        </section>
        <ul {...stylex.props(s.rows)} aria-label="Known pay-period details">
          {review.expectedIncome ? (
            <ReviewRow
              title="Expected take-home pay"
              amount={formatMoneyValue(review.expectedIncome)}
            />
          ) : null}
          {review.allocation.reserved ? (
            <ReviewRow
              title="Commitments to reserve"
              amount={formatMoneyValue(review.allocation.reserved)}
            />
          ) : null}
          {review.allocation.savings ? (
            <ReviewRow
              title="Savings reservation"
              amount={formatMoneyValue(review.allocation.savings)}
            />
          ) : null}
        </ul>
        {missing.length > 1 ? (
          <details>
            <summary>Other details to complete ({missing.length - 1})</summary>
            <ul {...stylex.props(s.missingList)}>
              {missing.slice(1).map((detail, index) => (
                <li key={`${index}-${detail}`}>{detail}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </Surface>
  );
}

function reviewStatusLabel(status: PaycheckReviewDto["status"]): string {
  if (status === "blocked") return "Needs details";
  if (status === "estimated") return "Review estimate";
  if (status === "shortfall") return "Shortfall";
  return status === "completed" ? "Plan saved" : "Ready to review";
}

function missingPaycheckGuidance(missing: PaycheckReviewDto["missing"][number]): string {
  if (missing === "savings-allocation")
    return "Enter the savings reservation, or mark it not entered.";
  if (missing === "obligations" || missing === "empty-obligations-acknowledgement")
    return "Add the commitments due this pay period, or confirm that there are none.";
  if (missing === "base-currency")
    return "Choose a household currency before reviewing this paycheck.";
  if (missing.startsWith("income-source:"))
    return "Choose the income source that received this deposit.";
  if (missing.startsWith("income-pay:") || missing.startsWith("income-deductions:"))
    return "Complete the selected income source’s pay details.";
  if (missing.startsWith("next-expected-payday:")) return "Add the next expected payday.";
  if (missing.startsWith("obligation-amount:"))
    return "Enter the amount for each commitment due this period.";
  return "Update overdue commitments before allocating this paycheck.";
}

function ReviewsContent() {
  const [client] = useState(createPaycheckReviewClient);
  const sourceParameter = useSearchParams()?.get("source") ?? null;
  const appliedSource = useRef<string | null | undefined>(undefined);
  const [record, setRecord] = useState<HouseholdPaycheckReviewsRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [grossOnly, setGrossOnly] = useState(false);
  const [configuration, setConfiguration] = useState<{
    sourceIncomeId: string;
    savings: SetupValue<MoneyDto>;
    confirmedGrossPay?: MoneyDto | null;
  }>({ sourceIncomeId: "", savings: { status: "not-entered" } });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deepLinkState, setDeepLinkState] = useState<null | "focused" | "missing">(null);
  const [savingsTreatment, setSavingsTreatment] = useState<PaycheckSavingsTreatmentChoice | null>(
    null,
  );
  const deepLinkTarget = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const initiatingControl = useRef<string | null>(null);
  const configureRequest = useRef<string | null>(null),
    completeRequest = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch("/api/session", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Sign in with household access to continue.");
      const { householdId } = await response.json();
      const refs = await client.request(
        {
          paycheckReviews: { args: { householdId }, view: paycheckReviewsView },
        },
        { mode: "network-only" },
      );
      const snapshot = await client.readView<
        HouseholdPaycheckReviewsRecord,
        ViewSelection<typeof paycheckReviewsView>,
        typeof paycheckReviewsView
      >(paycheckReviewsView, refs.paycheckReviews);
      if (active) setRecord(snapshot.data);
    })().catch((reason) => {
      if (active)
        setError(reason instanceof Error ? reason.message : "Reviews could not be opened.");
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [client]);
  const fail = (reason: Error) => {
    if ("code" in reason && (reason.code === "UNAUTHORIZED" || reason.code === "FORBIDDEN")) {
      setRecord(null);
      setError("Sign in again to check your household access.");
    }
    throw reason;
  };
  const stored = record?.reviews.find((item) => item.sourceId === selected);
  const pending = record?.pendingInbox.find((item) => item.sourceId === selected);
  const outstandingReviews =
    record?.reviews.filter((item) => item.review.status !== "completed") ?? [];
  const completedReviews =
    record?.reviews.filter((item) => item.review.status === "completed") ?? [];
  const plan = record?.currentPlan;
  const incomeSources =
    plan?.sourceDraft.incomeSources.status === "not-entered" || !plan
      ? []
      : plan.sourceDraft.incomeSources.value;
  const readOnly = record?.role === "read-only";
  const choose = (sourceId: string, edit: boolean, onlyGross = false) => {
    pendingFocus.current = sourceId;
    initiatingControl.current = sourceId;
    setSelected(sourceId);
    setEditing(edit);
    setGrossOnly(onlyGross);
    setDeepLinkState(null);
    setActionError(null);
    configureRequest.current = null;
    completeRequest.current = null;
    setConfiguration({
      sourceIncomeId:
        record?.reviews.find((item) => item.sourceId === sourceId)?.review.deposit.sourceIncomeId ??
        "",
      savings: { status: "not-entered" },
      confirmedGrossPay:
        record?.reviews.find((item) => item.sourceId === sourceId)?.review.confirmedGrossPay ??
        null,
    });
  };
  useEffect(() => {
    if (!record || appliedSource.current === sourceParameter) return;
    appliedSource.current = sourceParameter;
    const sourceId = sourceParameter;
    if (!sourceId) {
      setSelected(null);
      setEditing(false);
      setGrossOnly(false);
      setDeepLinkState(null);
      return;
    }
    const pendingMatch = record.pendingInbox.some((item) => item.sourceId === sourceId);
    const reviewMatch = record.reviews.find((item) => item.sourceId === sourceId);
    if (pendingMatch || reviewMatch) {
      const review = reviewMatch?.review;
      setSelected(sourceId);
      setEditing(pendingMatch);
      setGrossOnly(false);
      setDeepLinkState("focused");
      pendingFocus.current = null;
      initiatingControl.current = null;
      setActionError(null);
      configureRequest.current = null;
      completeRequest.current = null;
      setConfiguration({
        sourceIncomeId: review?.deposit.sourceIncomeId ?? "",
        savings: { status: "not-entered" },
        confirmedGrossPay: review?.confirmedGrossPay ?? null,
      });
    } else {
      setSelected(null);
      setEditing(false);
      setGrossOnly(false);
      setDeepLinkState("missing");
    }
  }, [record, sourceParameter]);
  useEffect(() => {
    if (!deepLinkTarget.current || !selected) return;
    const shouldFocusDeepLink = deepLinkState === "focused";
    const shouldFocusSelection = pendingFocus.current === selected;
    if (!shouldFocusDeepLink && !shouldFocusSelection) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    deepLinkTarget.current.focus({ preventScroll: true });
    deepLinkTarget.current.scrollIntoView({
      block: "start",
      behavior: reduced ? "auto" : "smooth",
    });
    if (shouldFocusSelection) pendingFocus.current = null;
  }, [deepLinkState, selected, editing]);
  const selectedProposals =
    record?.proposals
      .filter((item) => item.proposal.sourceReviewId === stored?.review.id)
      .sort((left, right) => right.proposedAt.localeCompare(left.proposedAt)) ?? [];
  const selectedProposal = selectedProposals[0];
  const reviewSavings = stored?.review.allocation.savings;
  const selectedSavingsTreatment = selectedProposal?.proposal.savingsTreatment;
  const strategy = plan?.strategy;
  const allocationStrategy =
    selectedProposal?.proposal.strategyRevision === strategy?.revision ? strategy : null;
  const allocationLabels = new Map(
    allocationStrategy?.allocations.map((item): [string, string] => [item.id, item.label]) ?? [],
  );
  const categoryLabels = new Map(
    allocationStrategy?.categories?.map((item): [string, string] => [item.id, item.label]) ?? [],
  );
  const strategyPreview = record?.strategyPreviews.find(
    (item) => item.reviewId === stored?.review.id,
  )?.allocation;
  const savingsReserveOptions =
    stored?.review.allocation.savings && strategyPreview?.preview.strategyAllocations
      ? eligibleSavingsReserveTargets(
          stored.review.allocation.savings,
          strategyPreview.preview.strategyAllocations.flatMap((entry) =>
            entry.amount === null ? [] : [{ ...entry, amount: entry.amount }],
          ),
          stored.review.period ?? undefined,
        ).map((option) => ({
          ...option,
          label:
            strategy?.allocations.find(
              (allocation) =>
                allocation.target.kind === "reserve" && allocation.target.id === option.targetId,
            )?.label ?? "Reserve",
        }))
      : [];
  const needsSavingsTreatment = savingsReserveOptions.length > 0;
  useEffect(() => {
    setSavingsTreatment(null);
  }, [stored?.review.id, strategy?.revision]);
  const strategyRemainingAfterSavings =
    strategyPreview?.preview.remainingCash && stored?.review.allocation.savings
      ? moneyToDto({
          currency: strategyPreview.preview.remainingCash.currency,
          minor:
            moneyFromDto(strategyPreview.preview.remainingCash).minor -
            (savingsTreatment?.kind === "included-in-reserve"
              ? 0n
              : moneyFromDto(stored.review.allocation.savings).minor) +
            (strategyPreview.preview.strategyAllocations ?? [])
              .filter(
                (entry) =>
                  entry.amount !== null &&
                  entry.funding === "available-cash" &&
                  entry.target.kind === "budget-category",
              )
              .reduce((total, entry) => total + BigInt(entry.amount!.minor), 0n),
        })
      : strategyPreview?.preview.remainingCash;
  const strategyNeedsReview = Boolean(
    stored?.review.status === "completed" &&
    strategy &&
    selectedProposal?.proposal.strategyRevision !== strategy.revision,
  );
  const unresolvedStrategy =
    !strategyPreview ||
    strategyPreview.status === "unavailable" ||
    strategyPreview.preview.strategyAllocations.some((entry) => entry.amount === null);
  const grossBasisApplies = Boolean(
    stored &&
    strategyPreview?.preview.strategyAllocations.some((entry) => {
      const allocation = strategy?.allocations.find((rule) => rule.id === entry.allocationId);
      return (
        entry.amount === null &&
        entry.on === stored.review.deposit.confirmedOn &&
        allocation?.amount.kind === "percentage" &&
        allocation.amount.basis === "gross-pay" &&
        allocation.amount.incomeSourceId === stored.review.deposit.sourceIncomeId
      );
    }),
  );
  const returnToInbox = () => {
    setSelected(null);
    setEditing(false);
    setDeepLinkState(null);
    setActionError(null);
    const sourceId = initiatingControl.current;
    requestAnimationFrame(() => {
      if (!sourceId) return;
      const target = Array.from(
        document.querySelectorAll<HTMLElement>("[data-review-trigger-source-id]"),
      ).find((element) => element.dataset.reviewTriggerSourceId === sourceId);
      if (!target) return;
      target.closest("details")?.setAttribute("open", "");
      target.focus();
      initiatingControl.current = null;
    });
  };
  return (
    <HouseholdShell title="Paycheck reviews">
      <div {...stylex.props(s.reviewToolbar)}>
        <ReviewNavigation current="paycheck" />
        {selected ? (
          <Button variant="quiet" disabled={busy} onClick={returnToInbox}>
            All paychecks
          </Button>
        ) : null}
      </div>
      {error ? (
        <FieldGroup legend="Let’s reconnect" description={error}>
          <Button onClick={() => location.reload()}>Try again</Button>
        </FieldGroup>
      ) : !record ? (
        <PendingSignal />
      ) : (
        <>
          {!plan ? (
            <FieldGroup
              legend="Start with your household plan"
              description="Save your pay schedule and commitments before reviewing a deposit."
            >
              <Link href="/setup" {...stylex.props(s.link)}>
                Continue setup
              </Link>
            </FieldGroup>
          ) : null}
          {readOnly ? (
            <p {...stylex.props(s.notice)}>
              You can read reviews and proposals. An owner or editor can make changes.
            </p>
          ) : null}
          {!selected ? (
            <>
              {record.pendingInbox.length > 0 || outstandingReviews.length > 0 ? (
                <Surface padding="md">
                  <div {...stylex.props(s.inbox)}>
                    <h2 {...stylex.props(s.heading)}>Paychecks to review</h2>
                    <ul {...stylex.props(s.rows)}>
                      {record.pendingInbox.map((item) => (
                        <ReviewRow
                          key={item.sourceId}
                          state="attention"
                          title="Confirmed paycheck"
                          description={<Timestamp value={item.postedAt} />}
                          amount={formatMoneyValue(item.amount)}
                          status={<Status tone="info">Ready to map</Status>}
                          action={
                            <Button
                              variant="secondary"
                              disabled={!plan || readOnly || busy}
                              data-review-trigger-source-id={item.sourceId}
                              onClick={() => choose(item.sourceId, true)}
                            >
                              Review paycheck
                            </Button>
                          }
                        />
                      ))}
                      {outstandingReviews.map((item) => (
                        <ReviewRow
                          key={item.sourceId}
                          data-review-id={item.review.id}
                          state="attention"
                          title={
                            incomeSources.find(
                              (source) => source.id === item.review.deposit.sourceIncomeId,
                            )?.label ?? "Paycheck review"
                          }
                          description={`${item.review.deposit.confirmedOn} · Confirmed deposit`}
                          amount={formatMoneyValue(item.review.actualIncome)}
                          status={
                            <Status
                              tone={item.review.status === "shortfall" ? "danger" : "warning"}
                              icon="clock"
                            >
                              {reviewStatusLabel(item.review.status)}
                            </Status>
                          }
                          action={
                            <Button
                              variant="secondary"
                              disabled={busy}
                              data-review-trigger-source-id={item.sourceId}
                              onClick={() => choose(item.sourceId, false)}
                            >
                              Open review
                            </Button>
                          }
                        />
                      ))}
                    </ul>
                  </div>
                </Surface>
              ) : null}
              {completedReviews.length > 0 ? (
                <Surface padding="md">
                  <details
                    open={record.pendingInbox.length === 0 && outstandingReviews.length === 0}
                  >
                    <summary>{`Completed reviews (${completedReviews.length})`}</summary>
                    <div {...stylex.props(s.inbox)}>
                      <ul {...stylex.props(s.rows)}>
                        {completedReviews.map((item) => (
                          <ReviewRow
                            key={item.sourceId}
                            data-review-id={item.review.id}
                            title={
                              incomeSources.find(
                                (source) => source.id === item.review.deposit.sourceIncomeId,
                              )?.label ?? "Paycheck review"
                            }
                            description={`${item.review.deposit.confirmedOn} · Confirmed deposit`}
                            amount={formatMoneyValue(item.review.actualIncome)}
                            status={<Status tone="success">Plan saved</Status>}
                            action={
                              <Button
                                variant="secondary"
                                disabled={busy}
                                data-review-trigger-source-id={item.sourceId}
                                onClick={() => choose(item.sourceId, false)}
                              >
                                Open review
                              </Button>
                            }
                          />
                        ))}
                      </ul>
                    </div>
                  </details>
                </Surface>
              ) : null}
              {record.pendingInbox.length === 0 &&
              outstandingReviews.length === 0 &&
              completedReviews.length === 0 ? (
                <Surface padding="md">
                  <p {...stylex.props(s.notice)}>
                    No confirmed paycheck deposits yet. Record or import a posted paycheck in
                    Accounts to begin.
                  </p>
                </Surface>
              ) : null}
              <div {...stylex.props(s.actions)}>
                <Link href="/accounts" {...stylex.props(s.link)}>
                  Record or import activity
                </Link>
              </div>
            </>
          ) : null}
          {deepLinkState === "focused" && stored?.review.status === "completed" ? (
            <p role="status" {...stylex.props(s.notice)}>
              This paycheck review is complete.
            </p>
          ) : null}
          {deepLinkState === "missing" ? (
            <p role="status" {...stylex.props(s.notice)}>
              That paycheck review is no longer pending. Showing your review inbox.
            </p>
          ) : null}
          {selected && plan && (editing || (!stored && pending)) ? (
            <div
              ref={deepLinkTarget}
              tabIndex={-1}
              data-deep-link-active={deepLinkState === "focused" || undefined}
              {...stylex.props(s.deepLink)}
            >
              <ReviewConfigurationEditor
                key={selected}
                currency={
                  plan.sourceDraft.baseCurrency.status === "not-entered"
                    ? ""
                    : plan.sourceDraft.baseCurrency.value
                }
                incomeSources={incomeSources.map((source) => ({
                  id: source.id,
                  label: source.label,
                }))}
                value={configuration}
                grossOnly={grossOnly}
                readOnly={readOnly}
                onChange={(value) => {
                  setConfiguration(value);
                  configureRequest.current = null;
                }}
                onSubmit={async (value) => {
                  setBusy(true);
                  try {
                    configureRequest.current ??= crypto.randomUUID();
                    const result = await client.mutations.paycheckReview.configure({
                      input: {
                        householdId: record.householdId,
                        sourceId: selected,
                        sourceIncomeId: value.sourceIncomeId,
                        savingsAllocation: value.savings,
                        ...(value.confirmedGrossPay
                          ? { confirmedGrossPay: value.confirmedGrossPay }
                          : {}),
                        expectedPlanRevision: plan.setupRevision,
                        expectedInboxRevision: stored?.inboxRevision ?? pending!.revision,
                        expectedReviewRevision: stored?.review.revision ?? null,
                        requestId: configureRequest.current,
                      },
                      view: paycheckReviewsView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Review save was not confirmed.");
                    setRecord(result.result);
                    setEditing(false);
                    configureRequest.current = null;
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </div>
          ) : null}
          {stored && !editing ? (
            <div
              ref={deepLinkTarget}
              tabIndex={-1}
              data-deep-link-active={deepLinkState === "focused" || undefined}
              {...stylex.props(s.reviewStack, deepLinkState === "focused" ? s.deepLink : null)}
              data-active-review={stored.review.id}
            >
              {stored.review.status === "blocked" ? (
                <BlockedPaycheckLead
                  review={stored.review}
                  onEdit={() => choose(stored.sourceId, true)}
                  readOnly={readOnly || busy}
                />
              ) : (
                <Bento>
                  <BentoItem span={12} mediumSpan={6}>
                    <PaycheckReviewSummary
                      review={{
                        ...stored.review,
                        allocation: paycheckProposalBaseline(
                          stored.review,
                          selectedProposal?.proposal,
                        ),
                      }}
                    />
                  </BentoItem>
                  <BentoItem
                    span={stored.review.status === "completed" ? 8 : 12}
                    mediumSpan={6}
                    className={stylex.props(s.supportItem).className}
                  >
                    <PaycheckAllocation
                      review={stored.review}
                      allocationLabels={allocationLabels}
                      categoryLabels={categoryLabels}
                      proposal={selectedProposal?.proposal}
                      density="compact"
                    />
                  </BentoItem>
                  {stored.review.status === "completed" ? (
                    <BentoItem
                      span={4}
                      mediumSpan={6}
                      className={stylex.props(s.activityItem).className}
                    >
                      <PaycheckActivityPanel
                        record={record}
                        review={stored.review}
                        onChange={setRecord}
                      />
                    </BentoItem>
                  ) : null}
                </Bento>
              )}
              {strategyNeedsReview && strategy ? (
                <Surface
                  padding="md"
                  role="group"
                  aria-label="Review current budget"
                  className={stylex.props(s.budgetPanel).className}
                >
                  <h3 {...stylex.props(s.savedHeading)}>Apply your updated budget</h3>
                  <p {...stylex.props(s.notice)}>
                    Review the dated targets for this paycheck before applying the updated budget.
                  </p>
                  <div {...stylex.props(s.budgetBody)}>
                    {strategyPreview?.preview.strategyAllocations ? (
                      <ul {...stylex.props(s.rows)}>
                        {strategyPreview.preview.strategyAllocations
                          .filter((entry) => entry.amount !== null)
                          .map((entry) => (
                            <ReviewRow
                              key={`${entry.allocationId}-${entry.on}`}
                              title={
                                strategy.allocations.find((rule) => rule.id === entry.allocationId)
                                  ?.label ?? entry.target.kind.replaceAll("-", " ")
                              }
                              description={`${entry.on} · ${entry.funding === "payroll-withheld" ? "Payroll withheld" : "Available cash"}`}
                              amount={formatMoneyValue(entry.amount!)}
                            />
                          ))}
                        <ReviewRow
                          title={
                            savingsTreatment?.kind === "included-in-reserve"
                              ? "Review savings"
                              : "Additional savings from review"
                          }
                          description={
                            savingsTreatment?.kind === "included-in-reserve"
                              ? `Use ${savingsReserveOptions.find((option) => option.targetId === savingsTreatment.targetId)?.label ?? "the selected reserve"} from budget instead of this review’s savings target`
                              : "In addition to your budget"
                          }
                          amount={
                            stored.review.allocation.savings
                              ? formatMoneyValue(stored.review.allocation.savings)
                              : "Not entered"
                          }
                        />
                        {strategyRemainingAfterSavings ? (
                          <ReviewRow
                            title="Flexible amount after savings"
                            amount={formatMoneyValue(strategyRemainingAfterSavings)}
                          />
                        ) : null}
                      </ul>
                    ) : null}
                    <div {...stylex.props(s.budgetDecision)}>
                      {needsSavingsTreatment && reviewSavings ? (
                        <FieldGroup
                          legend="Count this review’s savings"
                          description="Keep this review’s savings in addition to your budget, or use a reserve already included in your budget instead."
                          bordered={false}
                        >
                          <label
                            {...stylex.props(
                              s.savingsChoice,
                              savingsTreatment?.kind === "separate" ? s.savingsSelected : null,
                              readOnly || busy ? s.choiceDisabled : null,
                            )}
                          >
                            <input
                              {...stylex.props(s.choiceInput)}
                              type="radio"
                              aria-label="Keep as additional savings"
                              aria-describedby={`review-savings-separate-${stored.review.id}`}
                              name={`savings-treatment-${stored.review.id}`}
                              disabled={readOnly || busy}
                              checked={savingsTreatment?.kind === "separate"}
                              onChange={() => setSavingsTreatment({ kind: "separate" })}
                            />
                            <span {...stylex.props(s.choiceCopy)}>
                              <strong>Keep as additional savings</strong>
                              <span
                                id={`review-savings-separate-${stored.review.id}`}
                                {...stylex.props(s.choiceDetail)}
                              >
                                {formatMoneyValue(reviewSavings)} in addition to your budget
                              </span>
                            </span>
                          </label>
                          {savingsReserveOptions.map((option) => (
                            <label
                              key={option.targetId}
                              {...stylex.props(
                                s.savingsChoice,
                                savingsTreatment?.kind === "included-in-reserve" &&
                                  savingsTreatment.targetId === option.targetId
                                  ? s.savingsSelected
                                  : null,
                                readOnly || busy ? s.choiceDisabled : null,
                              )}
                            >
                              <input
                                {...stylex.props(s.choiceInput)}
                                type="radio"
                                aria-label={`Use ${option.label} from budget`}
                                aria-describedby={`review-savings-reserve-${stored.review.id}-${option.targetId}`}
                                name={`savings-treatment-${stored.review.id}`}
                                disabled={readOnly || busy}
                                checked={
                                  savingsTreatment?.kind === "included-in-reserve" &&
                                  savingsTreatment.targetId === option.targetId
                                }
                                onChange={() =>
                                  setSavingsTreatment({
                                    kind: "included-in-reserve",
                                    targetId: option.targetId,
                                  })
                                }
                              />
                              <span {...stylex.props(s.choiceCopy)}>
                                <strong>Use {option.label} from budget</strong>
                                <span
                                  id={`review-savings-reserve-${stored.review.id}-${option.targetId}`}
                                  {...stylex.props(s.choiceDetail)}
                                >
                                  {formatMoneyValue(option.amount)} already budgeted, replacing this
                                  review’s {formatMoneyValue(reviewSavings)} savings
                                </span>
                              </span>
                            </label>
                          ))}
                        </FieldGroup>
                      ) : null}
                      {unresolvedStrategy ? (
                        <>
                          <p role="status" {...stylex.props(s.notice)}>
                            The updated budget needs more confirmed income detail before it can be
                            applied.
                          </p>
                          {grossBasisApplies && !stored.review.confirmedGrossPay ? (
                            <div {...stylex.props(s.actions)}>
                              <p {...stylex.props(s.notice)}>
                                Enter gross pay from this paycheck’s pay stub in review settings to
                                apply gross-pay allocations.
                              </p>
                              <Button
                                disabled={readOnly || busy || !stored.review.allocation.savings}
                                onClick={() => {
                                  setSelected(stored.sourceId);
                                  setEditing(true);
                                  setGrossOnly(true);
                                  setConfiguration({
                                    sourceIncomeId: stored.review.deposit.sourceIncomeId,
                                    savings: {
                                      status: "known",
                                      value: stored.review.allocation.savings!,
                                    },
                                    confirmedGrossPay: null,
                                  });
                                  setActionError(null);
                                  configureRequest.current = null;
                                }}
                              >
                                Add gross pay
                              </Button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      <div {...stylex.props(s.actions)}>
                        <Button
                          disabled={
                            readOnly ||
                            busy ||
                            !plan ||
                            !strategyPreview ||
                            strategyPreview.status === "unavailable" ||
                            !strategyPreview.preview.strategyAllocations ||
                            strategyPreview.preview.strategyAllocations.some(
                              (entry) => entry.amount === null,
                            ) ||
                            (needsSavingsTreatment && savingsTreatment === null)
                          }
                          onClick={async () => {
                            if (busy || !plan || !strategy) return;
                            setBusy(true);
                            setActionError(null);
                            try {
                              const requestId = crypto.randomUUID();
                              const result = await client.mutations.paycheckReview.proposeStrategy({
                                input: {
                                  householdId: record.householdId,
                                  reviewId: stored.review.id,
                                  expectedPlanRevision: plan.setupRevision,
                                  expectedReviewRevision: stored.review.revision,
                                  expectedStrategyRevision: strategy.revision,
                                  proposalId: `strategy-proposal-${requestId}`,
                                  proposalVersion: 1,
                                  requestId,
                                  ...(needsSavingsTreatment && savingsTreatment
                                    ? { savingsTreatment }
                                    : {}),
                                },
                                view: paycheckReviewsView,
                              });
                              if (result.error) fail(result.error);
                              if (!result.result)
                                throw new Error("Current budget proposal was not confirmed.");
                              setRecord(result.result);
                            } catch (reason) {
                              setActionError(
                                reason instanceof Error
                                  ? reason.message
                                  : "Current budget proposal could not be saved.",
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {busy ? "Saving proposal…" : "Apply budget to this paycheck"}
                        </Button>
                      </div>
                    </div>
                  </div>
                </Surface>
              ) : selectedProposal ? (
                <details {...stylex.props(s.savedDetails)}>
                  <summary {...stylex.props(s.savedSummary)}>Saved allocation</summary>
                  <Surface
                    padding="md"
                    role="group"
                    aria-label="Plan saved"
                    className={stylex.props(s.savedPanel).className}
                  >
                    <h3 {...stylex.props(s.savedHeading)}>
                      {selectedProposal.proposal.strategyRevision === undefined
                        ? "Plan saved"
                        : "Budget proposal saved"}
                    </h3>
                    {selectedSavingsTreatment ? (
                      <p {...stylex.props(s.notice)}>
                        {selectedSavingsTreatment.kind === "included-in-reserve"
                          ? `Used ${strategy?.allocations.find((allocation) => allocation.target.kind === "reserve" && allocation.target.id === selectedSavingsTreatment.targetId)?.label ?? "the selected budget reserve"} (${formatMoneyValue(selectedSavingsTreatment.budgetAmount)}) instead of this paycheck review’s ${formatMoneyValue(selectedSavingsTreatment.originalAmount)} savings target.`
                          : `Review savings of ${formatMoneyValue(selectedSavingsTreatment.originalAmount)} remain additional to the typed budget targets.`}
                      </p>
                    ) : selectedProposal.proposal.strategyRevision !== undefined ? (
                      <p {...stylex.props(s.notice)}>
                        Historical proposal; review savings remain separate from budget targets.
                      </p>
                    ) : null}
                    <ul {...stylex.props(s.rows)}>
                      {selectedProposal.proposal.allocations.map((item) => (
                        <ReviewRow
                          key={item.id}
                          title={
                            item.id === "savings"
                              ? "Additional savings"
                              : item.id.replaceAll("-", " ")
                          }
                          amount={formatMoneyValue(item.amount)}
                        />
                      ))}
                      {selectedProposal.proposal.strategyAllocations?.map((item) => (
                        <ReviewRow
                          key={`strategy-${item.allocationId}-${item.on}`}
                          title={item.target.kind.replaceAll("-", " ")}
                          description={`${item.on} · ${item.funding === "payroll-withheld" ? "Payroll withheld" : "Available cash"}`}
                          amount={formatMoneyValue(item.amount)}
                        />
                      ))}
                    </ul>
                  </Surface>
                </details>
              ) : stored.review.status !== "blocked" ? (
                <div {...stylex.props(s.actions)}>
                  <Button
                    disabled={
                      readOnly ||
                      busy ||
                      !plan ||
                      !["ready", "estimated"].includes(stored.review.status)
                    }
                    onClick={async () => {
                      if (busy || !plan) return;
                      setBusy(true);
                      setActionError(null);
                      completeRequest.current ??= crypto.randomUUID();
                      try {
                        const result = await client.mutations.paycheckReview.complete({
                          input: {
                            householdId: record.householdId,
                            reviewId: stored.review.id,
                            expectedPlanRevision: plan.setupRevision,
                            expectedReviewRevision: stored.review.revision,
                            proposalId: `proposal-${completeRequest.current}`,
                            proposalVersion: 1,
                            requestId: completeRequest.current,
                          },
                          view: paycheckReviewsView,
                        });
                        if (result.error) fail(result.error);
                        if (!result.result) throw new Error("Plan save was not confirmed.");
                        setRecord(result.result);
                        completeRequest.current = null;
                      } catch (reason) {
                        setActionError(
                          reason instanceof Error ? reason.message : "Plan could not be saved.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {busy ? "Saving plan…" : "Save plan"}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={readOnly || busy}
                    onClick={() => choose(stored.sourceId, true)}
                  >
                    Adjust review
                  </Button>
                  <Link href="/setup" {...stylex.props(s.link)}>
                    Update household plan
                  </Link>
                </div>
              ) : null}
              {actionError ? (
                <p role="alert">
                  {actionError} Reload to check the latest plan before trying again.
                </p>
              ) : null}
            </div>
          ) : null}
          <RouteAssistant help={help} available={Boolean(record && !error)} />
        </>
      )}
    </HouseholdShell>
  );
}
export default function PaycheckReviewsPage() {
  return (
    <Suspense fallback={<PendingSignal />}>
      <ReviewsContent />
    </Suspense>
  );
}
