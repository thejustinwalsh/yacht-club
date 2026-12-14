import { paycheckProposalBaseline } from "../domain/src/paycheck-proposal-baseline.ts";
import type { SetupValue } from "../domain/src/setup.ts";
import { addCalendarDays, nextScheduledDateAfter } from "../domain/src/schedules.ts";
import {
  previewIncomeNetAmount,
  type IncomeSourceDto,
  type SetupDraftDto,
} from "../domain/src/setup.ts";
import { moneyToDto } from "../domain/src/money.ts";
import { formatMoneyValue } from "../ui/money-input.ts";
import type { AuthorizedHouseholdPlan } from "../server/setup-service.ts";
import type { CurrentPaycheckAllocation, HouseholdPlanSnapshot } from "../storage/index.ts";

export const planFactIntents = ["summary", "commitments", "payday"] as const;
export type PlanFactIntent = (typeof planFactIntents)[number];

export type PlanFactAnswer = Readonly<{
  text: string;
  source: Readonly<{
    kind: "saved-plan";
    asOf: string | null;
    setupRevision: number | null;
  }>;
}>;

function asOf(snapshot: HouseholdPlanSnapshot | null): string | null {
  const value = snapshot?.sourceDraft.asOfOn;
  return value === undefined || value.status === "not-entered" ? null : value.value;
}

function source(snapshot: HouseholdPlanSnapshot | null): PlanFactAnswer["source"] {
  return {
    kind: "saved-plan",
    asOf: asOf(snapshot),
    setupRevision: snapshot?.setupRevision ?? null,
  };
}

function answer(
  snapshot: HouseholdPlanSnapshot | null,
  allocation: CurrentPaycheckAllocation | null | undefined,
  text: string,
): PlanFactAnswer {
  const provenance = source(snapshot);
  return Object.freeze({
    text,
    source: Object.freeze({
      ...provenance,
      ...(allocation
        ? {
            asOf: allocation.aggregate
              ? (allocation.updatedAt ?? null)
              : allocation.review.deposit.confirmedOn,
          }
        : {}),
    }),
  });
}

function savedSnapshotLimit(snapshot: HouseholdPlanSnapshot): string {
  const date = asOf(snapshot);
  return date === null
    ? "This is a saved plan snapshot; later purchases are not included."
    : `This is a saved plan snapshot as of ${date}; later purchases are not included.`;
}

function activityUnavailableText(allocation: CurrentPaycheckAllocation): string {
  return allocation.activityUnavailable === "corrected-attribution"
    ? "Current spending is unavailable until bill assignments for corrected payments are reviewed."
    : allocation.activityUnavailable === "overlapping-periods"
      ? "Live activity is unavailable because pay periods overlap."
      : "Live activity is unavailable because the activity currencies do not match.";
}

function aggregateOf(allocation: CurrentPaycheckAllocation | null | undefined) {
  return allocation?.aggregate;
}

function money(value: { currency: string; minor: string }): string {
  return formatMoneyValue(value);
}

function statusWord(value: SetupValue<unknown>): string {
  return value.status === "estimated" ? "estimated " : "";
}

function sourceDraft(snapshot: HouseholdPlanSnapshot): SetupDraftDto {
  return snapshot.sourceDraft;
}

function strategyCommitments(allocation: CurrentPaycheckAllocation): string {
  const labels = {
    debt: "debt payments",
    "mortgage-principal": "extra mortgage principal",
    reserve: "reserves",
    investment: "investing",
    "budget-category": "budget categories",
  };
  const aggregate = aggregateOf(allocation);
  const totals = new Map<keyof typeof labels, bigint>();
  const strategyEntries = aggregate
    ? aggregate.strategyOccurrences
    : (allocation.proposal.strategyAllocations ?? []).map((entry) => ({
        targetKind: entry.target.kind,
        amount: entry.amount,
        funding: entry.funding,
      }));
  for (const entry of strategyEntries) {
    if (entry.funding !== "available-cash" || entry.targetKind === "obligation") continue;
    const kind =
      entry.targetKind === "debt" ||
      entry.targetKind === "mortgage-principal" ||
      entry.targetKind === "reserve" ||
      entry.targetKind === "investment" ||
      entry.targetKind === "budget-category"
        ? entry.targetKind
        : null;
    if (kind === null) continue;
    totals.set(kind, (totals.get(kind) ?? 0n) + BigInt(entry.amount.minor));
  }
  if (totals.size === 0) return "";
  const currency = aggregate?.actualIncome?.currency ?? allocation.review.actualIncome.currency;
  const descriptions = [...totals].map(
    ([kind, minor]) => `${money({ currency, minor: String(minor) })} for ${labels[kind]}`,
  );
  return `Your reviewed budget allocates ${descriptions.join("; ")}.`;
}

function savingsTreatmentSummary(allocation: CurrentPaycheckAllocation): string | null {
  const treatment = allocation.proposal.savingsTreatment;
  if (treatment?.kind !== "included-in-reserve") return null;
  return `This paycheck used the selected budget reserve of ${money(treatment.budgetAmount)} instead of the review's ${money(treatment.originalAmount)} savings target.`;
}

function summary(
  snapshot: HouseholdPlanSnapshot,
  allocation: CurrentPaycheckAllocation | null | undefined,
): string {
  if (allocation) {
    const aggregate = aggregateOf(allocation);
    if (aggregate) {
      if (aggregate.status === "mixed-currencies" || aggregate.status === "unavailable") {
        return aggregate.status === "mixed-currencies"
          ? "Combined spending is unavailable because the overlapping reviews use different currencies; configure conversion before combining them."
          : "Combined spending is unavailable until the overlapping reviews are reconciled.";
      }
      const parts = [
        `The combined paycheck allocation leaves ${money(aggregate.flexibleRemainder!)} after commitments.`,
        `Current available spending is ${money(aggregate.availableSpending!)} with ${money(aggregate.remainingReserved!)} remaining for commitments.`,
        `It sets aside ${money(aggregate.savings!)} for additional savings.`,
        `Posted activity since confirmation is ${money(aggregate.spending!)} in spending and ${money(aggregate.refunds!)} in refunds, for net spending of ${money(aggregate.netSpending!)}.`,
        `The combined view covers ${aggregate.reviewIds.length} paycheck reviews and ${aggregate.depositEventIds.length} confirmed deposits.`,
      ];
      const savingsTreatment = savingsTreatmentSummary(allocation);
      if (savingsTreatment) parts.push(savingsTreatment);
      const strategy = strategyCommitments(allocation);
      if (strategy) parts.push(strategy);
      return parts.join(" ");
    }
    const activity = allocation.activity;
    const baseline = paycheckProposalBaseline(allocation.review, allocation.proposal);
    const parts = activity
      ? [
          `Your saved paycheck allocation left ${money(baseline.flexibleRemainder!)} after commitments.`,
          `Current available spending is ${money(activity.availableSpending)} with ${money(activity.remainingReserved)} remaining for commitments.`,
          `It sets aside ${money(baseline.savings!)} for additional savings.`,
          `Posted activity since confirmation is ${money(activity.spending)} in spending and ${money(activity.refunds)} in refunds, for net spending of ${money(activity.netSpending)}.`,
          `The paycheck was confirmed on ${allocation.review.deposit.confirmedOn}.`,
        ]
      : [
          `Your saved paycheck allocation leaves ${money(baseline.flexibleRemainder!)} after commitments.`,
          `It reserves ${money(baseline.reserved!)} for commitments.`,
          `It sets aside ${money(baseline.savings!)} for additional savings.`,
          `The paycheck was confirmed on ${allocation.review.deposit.confirmedOn}.`,
          ...(allocation.activityUnavailable
            ? [
                activityUnavailableText(allocation),
                "The saved allocation is not a rolling available-spending figure.",
              ]
            : []),
        ];
    const savingsTreatment = savingsTreatmentSummary(allocation);
    if (savingsTreatment) parts.push(savingsTreatment);
    const strategy = strategyCommitments(allocation);
    if (strategy) parts.push(strategy);
    return parts.join(" ");
  }
  const preview = snapshot.payPeriodPreview;
  const parts: string[] = [];
  if (preview.status === "estimated") parts.push("This saved plan includes estimated inputs.");
  if (preview.safeToSpend === null) {
    parts.push(
      "Your saved plan does not have a safe-to-spend amount yet because setup information is incomplete.",
    );
  } else {
    parts.push(`Your saved plan leaves ${money(preview.safeToSpend)} after commitments.`);
  }
  if (preview.reserved !== null)
    parts.push(`${money(preview.reserved)} is reserved for commitments in this pay period.`);
  if (preview.nextExpectedPaydayOn !== null) {
    parts.push(`The next expected payday is ${preview.nextExpectedPaydayOn}.`);
  }
  parts.push("Expected pay is not counted until confirmed.", savedSnapshotLimit(snapshot));
  return parts.join(" ");
}

function commitments(
  snapshot: HouseholdPlanSnapshot,
  allocation: CurrentPaycheckAllocation | null | undefined,
): string {
  if (allocation) {
    const aggregate = aggregateOf(allocation);
    if (aggregate) {
      if (aggregate.status === "mixed-currencies" || aggregate.status === "unavailable") {
        return aggregate.status === "mixed-currencies"
          ? "Combined commitments are unavailable because the overlapping reviews use different currencies."
          : "Combined commitments are unavailable until the overlapping reviews are reconciled.";
      }
      const reservations = aggregate.reservationOccurrences;
      const strategy = strategyCommitments(allocation);
      if (reservations.length === 0)
        return strategy || "No commitments are reserved in the combined paycheck allocation.";
      const obligations = sourceDraft(snapshot).obligations;
      const labels =
        obligations.status === "not-entered"
          ? new Map<string, string>()
          : new Map(obligations.value.map((obligation) => [obligation.id, obligation.label]));
      const shown = reservations
        .slice(0, 5)
        .map(
          (reservation) =>
            `${labels.get(reservation.obligationId) ?? "Commitment"}: ${money(reservation.amount)} due ${reservation.dueOn}`,
        );
      const remaining = reservations.length - shown.length;
      const suffix =
        remaining > 0
          ? ` ${remaining} more commitment${remaining === 1 ? "" : "s"} are included.`
          : "";
      return `The combined paycheck allocation reserves ${shown.join("; ")}.${suffix}${strategy ? ` ${strategy}` : ""}`;
    }
    const reservations =
      allocation.activity?.reservations.map((entry) => ({
        ...entry,
        amount: entry.reserved,
      })) ?? allocation.review.reservations;
    const strategy = strategyCommitments(allocation);
    if (reservations.length === 0) {
      return strategy || "No commitments are reserved in the saved paycheck allocation.";
    }
    const obligations = sourceDraft(snapshot).obligations;
    const labels =
      obligations.status === "not-entered"
        ? new Map<string, string>()
        : new Map(obligations.value.map((obligation) => [obligation.id, obligation.label]));
    const shown = reservations.slice(0, 5).map((reservation) => {
      const label = labels.get(reservation.obligationId) ?? "Commitment";
      const activity = allocation.activity?.reservations.find(
        (item) =>
          item.obligationId === reservation.obligationId && item.dueOn === reservation.dueOn,
      );
      return `${label}: ${money(activity?.remaining ?? reservation.amount)} due ${reservation.dueOn}`;
    });
    const remaining = reservations.length - shown.length;
    const prefix = allocation.activity
      ? "Current remaining commitments are"
      : "The saved paycheck allocation reserves";
    const suffix =
      remaining > 0
        ? ` ${remaining} more commitment${remaining === 1 ? "" : "s"} are included.`
        : "";
    const unavailable = allocation.activityUnavailable
      ? ` ${activityUnavailableText(allocation)} The saved allocation is not a rolling available-spending figure.`
      : "";
    return `${prefix} ${shown.join("; ")}.${suffix}${unavailable}${strategy ? ` ${strategy}` : ""}`;
  }
  const preview = snapshot.payPeriodPreview;
  const estimateNote =
    preview.status === "estimated" ? "This saved plan includes estimated inputs. " : "";
  if (preview.status === "incomplete") {
    return `Your saved plan cannot list commitments yet because some setup inputs are incomplete. I won't treat unknown amounts as zero. ${savedSnapshotLimit(snapshot)}`;
  }
  if (preview.reservations.length === 0) {
    return `${estimateNote}No commitments are reserved in this saved pay-period plan. ${savedSnapshotLimit(snapshot)}`;
  }
  const obligations = sourceDraft(snapshot).obligations;
  const labels =
    obligations.status === "not-entered"
      ? new Map<string, string>()
      : new Map(obligations.value.map((obligation) => [obligation.id, obligation.label]));
  const shown = preview.reservations.slice(0, 5).map((reservation) => {
    const label = labels.get(reservation.obligationId) ?? "Commitment";
    return `${label}: ${money(reservation.amount)} due ${reservation.dueOn}`;
  });
  const remaining = preview.reservations.length - shown.length;
  const suffix =
    remaining > 0
      ? ` ${remaining} more commitment${remaining === 1 ? "" : "s"} are in the saved plan.`
      : "";
  return `${estimateNote}The saved plan reserves ${shown.join("; ")}.${suffix} ${savedSnapshotLimit(snapshot)}`;
}

function incomesForPayday(snapshot: HouseholdPlanSnapshot): readonly IncomeSourceDto[] {
  const incomes = sourceDraft(snapshot).incomeSources;
  return incomes.status === "not-entered" ? [] : incomes.value;
}

function payday(
  snapshot: HouseholdPlanSnapshot,
  allocation: CurrentPaycheckAllocation | null | undefined,
): string {
  if (allocation) {
    const aggregate = aggregateOf(allocation);
    if (aggregate) {
      if (aggregate.status === "mixed-currencies" || aggregate.status === "unavailable") {
        return aggregate.status === "mixed-currencies"
          ? "The combined payday view is unavailable because the overlapping reviews use different currencies."
          : "The combined payday view is unavailable until the overlapping reviews are reconciled.";
      }
      const payday = aggregate.nextPaydayOn;
      const dateText = payday
        ? `The next payday after the combined allocation is ${payday}.`
        : "The combined allocation does not have one next payday.";
      return `${dateText} It covers ${aggregate.depositEventIds.length} confirmed deposits totaling ${money(aggregate.actualIncome!)}.`;
    }
    const nextPayday = addCalendarDays(allocation.review.period!.endsOn, 1);
    return `The next payday after this saved allocation is ${nextPayday}. The paycheck was confirmed on ${allocation.review.deposit.confirmedOn} for ${money(allocation.review.actualIncome)}.`;
  }
  const preview = snapshot.payPeriodPreview;
  const date = preview.nextExpectedPaydayOn;
  if (date === null) {
    return `The saved plan does not have an expected payday. I won't infer a date or amount, and expected pay is not counted until confirmed. ${savedSnapshotLimit(snapshot)}`;
  }
  const asOfDate = asOf(snapshot);
  const draftCurrency = sourceDraft(snapshot).baseCurrency;
  const expectedCurrency = draftCurrency.status === "not-entered" ? undefined : draftCurrency.value;
  const values =
    asOfDate === null
      ? []
      : incomesForPayday(snapshot)
          .filter((income) => nextScheduledDateAfter(income.schedule, asOfDate) === date)
          .map((income) => ({
            income,
            value: previewIncomeNetAmount(income.pay, expectedCurrency),
          }));
  const amounts = values.flatMap(({ income, value }) =>
    value.status === "not-entered"
      ? []
      : [`${income.label}: ${statusWord(value)}${money(moneyToDto(value.value))}`],
  );
  const amountText =
    amounts.length > 0
      ? ` Expected pay listed in the saved plan is ${amounts.join("; ")}.`
      : " The saved plan does not contain an expected amount for that pay.";
  return `The next expected payday in the saved plan is ${date}.${amountText} Expected pay is not counted until confirmed. ${savedSnapshotLimit(snapshot)}`;
}

/** Answers bounded Patch plan questions from an already-authorized saved plan. */
export function answerPlanFact(
  authorized: AuthorizedHouseholdPlan,
  intent: PlanFactIntent,
): PlanFactAnswer {
  const snapshot = authorized.plan;
  if (snapshot === null) {
    return answer(
      null,
      null,
      "There is no saved plan yet. Complete setup to create one; I won't invent plan amounts or dates.",
    );
  }
  if (intent === "summary")
    return answer(
      snapshot,
      authorized.currentAllocation,
      summary(snapshot, authorized.currentAllocation),
    );
  if (intent === "commitments")
    return answer(
      snapshot,
      authorized.currentAllocation,
      commitments(snapshot, authorized.currentAllocation),
    );
  return answer(
    snapshot,
    authorized.currentAllocation,
    payday(snapshot, authorized.currentAllocation),
  );
}
