"use client";

import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type {
  PatchPlanningContext,
  PatchPlanningGoalAssessment,
  PatchPlanningDecisionResult,
  PatchPlanningGrant,
  PatchPlanningPurchaseAssessment,
  PatchPlanningProposal,
  PatchPlanningResource,
  PatchPlanningResourceKind,
  PatchPlanningTrackedAction,
} from "../../packages/agent/patch-planning-contract";
import type { MoneyDto } from "../../packages/domain/src/money";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { Button } from "../../packages/ui";
import { s } from "./patch-planning-controls.stylex";

const resourceLabels: Record<PatchPlanningResourceKind, string> = {
  goal: "Savings goal",
  "budget-category": "Budget category",
  obligation: "Obligation",
};

type Assessment = PatchPlanningPurchaseAssessment | PatchPlanningGoalAssessment;
type AssessmentFact = Readonly<{ label: string; value: MoneyDto | number | null }>;

function assessmentStatus(status: string): string {
  switch (status) {
    case "fits":
      return "Fits this plan";
    case "tight":
      return "Close to the limit";
    case "short":
      return "Over available capacity";
    default:
      return "Needs more information";
  }
}

function assessmentFacts(value: Assessment): readonly AssessmentFact[] {
  if ("payPeriod" in value.result) {
    return [
      { label: "Cash after purchase", value: value.result.cash.after },
      { label: "Reserve gap before", value: value.result.cash.reserveShortfall.before },
      { label: "Reserve gap after purchase", value: value.result.cash.reserveShortfall.after },
      { label: "Pay-period capacity after", value: value.result.payPeriod.capacityAfter },
      {
        label: "Conditional after expected income",
        value: value.result.payPeriod.conditionalCapacityAfterExpectedIncome,
      },
      { label: "Known cost this period", value: value.result.costs.knownCostInPeriod },
    ];
  }
  return [
    { label: "Goal shortfall", value: value.result.goalShortfall },
    { label: "Pay dates remaining", value: value.result.payDatesRemaining },
    { label: "Needed per paycheck", value: value.result.requiredPerPaycheck },
    { label: "Confirmed capacity", value: value.result.confirmedCapacityPerPaycheck },
    { label: "Remainder after contribution", value: value.result.remainderAfterContribution },
  ];
}

function formatFact(value: AssessmentFact["value"]): string {
  if (value === null) return "Not available";
  if (typeof value === "number") return String(value);
  return formatMoneyValue(value);
}

function missingInputLabel(key: string): string {
  const labels: Record<string, string> = {
    "cash.availableSpending": "spendable cash",
    "cash.reserveBalance": "reserve balance",
    "cash.reserveFloor": "reserve target",
    "payPeriod.schedule": "pay schedule",
    "payPeriod.confirmedIncome": "confirmed pay",
    "payPeriod.existingObligations": "current obligations",
    "payPeriod.plannedSpending": "planned spending",
    "payPeriod.plannedGoalContributions": "goal contributions",
    "goal.deadlineOn": "goal date",
    incomeSchedule: "pay schedule",
    confirmedIncomePerPayPeriod: "confirmed pay",
    existingPerPayPeriodCommitments: "current commitments",
    payDatesRemaining: "pay dates before the goal date",
  };
  return labels[key] ?? "other household details";
}

export function PatchPlanningAssessmentCard({
  assessment,
  answer,
}: Readonly<{ assessment: Assessment; answer?: string }>) {
  const status =
    "payPeriod" in assessment.result
      ? assessment.result.status
      : assessment.result.contributionStatus;
  const facts = assessmentFacts(assessment);
  return (
    <section {...stylex.props(s.root, s.assessmentRoot)} aria-label="Patch assessment results">
      <header {...stylex.props(s.header)}>
        <h2 {...stylex.props(s.title)}>
          {"payPeriod" in assessment.result ? "Purchase assessment" : "Savings goal"}
        </h2>
        <span
          {...stylex.props(
            s.assessmentStatus,
            status === "fits" && s.assessmentFit,
            status === "tight" && s.assessmentTight,
            status === "short" && s.assessmentShort,
          )}
        >
          {assessmentStatus(status)}
        </span>
      </header>
      {answer ? <p {...stylex.props(s.note)}>{answer}</p> : null}
      <dl {...stylex.props(s.values)}>
        {facts.map((fact) => (
          <div key={fact.label} {...stylex.props(s.valueRow)}>
            <dt {...stylex.props(s.valueLabel)}>{fact.label}</dt>
            <dd {...stylex.props(s.value)}>{formatFact(fact.value)}</dd>
          </div>
        ))}
      </dl>
      {assessment.today ? (
        <p {...stylex.props(s.meta)}>As of {displayDate(assessment.today)}</p>
      ) : null}
      {assessment.result.missingInputs.length > 0 ? (
        <p {...stylex.props(s.note)}>
          Needs: {[...new Set(assessment.result.missingInputs.map(missingInputLabel))].join(", ")}.
        </p>
      ) : null}
    </section>
  );
}

export type PatchPlanningProposalCardProps = Readonly<{
  /** Prepared by the authorized planning service; never assembled from model UI instructions. */
  action: PatchPlanningTrackedAction;
  proposal?: PatchPlanningProposal;
  context: PatchPlanningContext;
  conversationId: string;
  onCommit: (action: PatchPlanningTrackedAction, choice: "apply" | "review") => Promise<unknown>;
  onGrant: (resources: readonly PatchPlanningResource[]) => Promise<unknown>;
  onRevoke: (grantId: string) => Promise<unknown>;
  grant?: PatchPlanningGrant | null;
  busy?: boolean;
}>;

export type PlanningReviewQueueProps = Readonly<{
  context: PatchPlanningContext;
  onDecision: (
    proposalId: string,
    decision: "apply" | "reject",
  ) => Promise<PatchPlanningDecisionResult>;
  busy?: boolean;
  loading?: boolean;
  error?: string;
  onReload?: () => void;
}>;

function actionIdentity(action: PatchPlanningTrackedAction) {
  return `${action.kind}:${action.resourceId}`;
}

function moneyEntries(
  action: PatchPlanningTrackedAction,
): readonly Readonly<{ label: string; amount: MoneyDto }>[] {
  if (action.kind === "goal") return [{ label: "Target", amount: action.record.target }];
  if (action.kind === "budget-category") {
    const amount = action.record.allocation.amount;
    return amount.kind === "fixed" ? [{ label: "Allocation", amount: amount.amount }] : [];
  }
  return action.record.amount.status === "not-entered"
    ? []
    : [{ label: "Amount", amount: action.record.amount.value }];
}
function nonMoneyAmount(action: PatchPlanningTrackedAction): string | null {
  if (action.kind === "budget-category" && action.record.allocation.amount.kind === "percentage") {
    const amount = action.record.allocation.amount;
    return `${amount.basisPoints / 100}% of ${amount.basis === "gross-pay" ? "gross pay" : "confirmed net pay"}`;
  }
  return action.kind === "obligation" && action.record.amount.status === "not-entered"
    ? "Amount not entered"
    : null;
}
function actionDate(action: PatchPlanningTrackedAction): string | null {
  if (action.kind === "goal") return action.record.targetOn;
  if (action.kind === "budget-category") return action.record.allocation.startsOn;
  return action.record.nextDueOn;
}
function actionLabel(action: PatchPlanningTrackedAction): string {
  return action.kind === "budget-category" ? action.record.category.label : action.record.label;
}
function actionSchedule(action: PatchPlanningTrackedAction): string | null {
  if (action.kind === "goal") return null;
  const schedule =
    action.kind === "budget-category" ? action.record.allocation.schedule : action.record.schedule;
  switch (schedule.kind) {
    case "weekly":
      return `Weekly · ${weekday(schedule.anchorOn)}`;
    case "fortnightly":
      return `Every two weeks · from ${displayDate(schedule.anchorOn)}`;
    case "semimonthly":
      return `Twice a month · ${scheduleDay(schedule.firstDay)} and ${scheduleDay(schedule.secondDay)}`;
    case "monthly":
      return schedule.day.policy === "last-day"
        ? "Monthly · last day"
        : `Monthly · day ${schedule.day.day}`;
    case "per-paycheck":
      return "Per paycheck";
    case "irregular":
      return schedule.expectedOn.map(displayDate).join(", ");
  }
}

function weekday(value: string): string {
  return new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`),
  );
}
function scheduleDay(value: { policy: "exact-day"; day: number } | { policy: "last-day" }): string {
  return value.policy === "last-day" ? "last day" : `day ${value.day}`;
}
function actionConsequence(action: PatchPlanningTrackedAction): string | null {
  if (action.kind === "goal") return null;
  if (action.kind === "obligation")
    return action.record.essential ? "Essential commitment" : "Other commitment";
  const allocation = action.record.allocation;
  const funding =
    allocation.funding === "payroll-withheld" ? "Withheld from pay" : "From available cash";
  return allocation.endsOn ? `${funding} · Ends ${displayDate(allocation.endsOn)}` : funding;
}

function displayDate(value: string): string {
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(parsed.valueOf())
    ? value
    : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(parsed);
}

export function PatchPlanningProposalCard({
  action,
  proposal,
  context,
  conversationId,
  onCommit,
  onGrant,
  onRevoke,
  grant = null,
  busy = false,
}: PatchPlanningProposalCardProps) {
  const [grantBusy, setGrantBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const resource: PatchPlanningResource = {
    kind: action.kind,
    id: action.resourceId,
    operations: [action.operation],
  };
  const eligible =
    context.role !== "read-only" &&
    (action.operation === "create"
      ? context.canCreate[action.kind]
      : context.writableResources.some(
          (item) =>
            item.kind === resource.kind &&
            item.id === resource.id &&
            (item.operations === undefined || item.operations.includes(action.operation)),
        ));
  const sessionGrant =
    grant ??
    context.grants.find(
      (item) =>
        item.sessionId === conversationId &&
        item.resources.some(
          (entry) =>
            entry.kind === resource.kind &&
            entry.id === resource.id &&
            (entry.operations === undefined || entry.operations.includes(action.operation)),
        ),
    ) ??
    null;
  const granted = Boolean(
    sessionGrant?.resources.some(
      (item) =>
        item.kind === resource.kind &&
        item.id === resource.id &&
        (item.operations === undefined || item.operations.includes(action.operation)),
    ),
  );
  const values = moneyEntries(action);
  const recordDate = actionDate(action);

  async function commit(choice: "apply" | "review") {
    setActionBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await onCommit(action, choice);
      setMessage(choice === "apply" ? "Plan saved." : "Sent for household review.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This plan could not be saved.");
    } finally {
      setActionBusy(false);
    }
  }

  async function changeGrant() {
    setGrantBusy(true);
    setError(undefined);
    try {
      if (granted) {
        if (!sessionGrant) throw new Error("Session access has changed. Reload Patch settings.");
        await onRevoke(sessionGrant.id);
        setMessage("Patch’s session edit access was removed.");
      } else {
        if (!eligible) throw new Error("Your account cannot grant access to this item.");
        await onGrant([resource]);
        setMessage("Patch can save this proposed change for this session.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Session access could not be changed.");
    } finally {
      setGrantBusy(false);
    }
  }

  return (
    <section {...stylex.props(s.root)} aria-label="Patch plan proposal">
      <header {...stylex.props(s.header)}>
        <div>
          <p {...stylex.props(s.kicker)}>
            {resourceLabels[action.kind]} · {action.operation === "create" ? "New" : "Update"}
          </p>
          <h2 {...stylex.props(s.title)}>{actionLabel(action)}</h2>
        </div>
        <span {...stylex.props(s.status)}>{proposal ? "Awaiting review" : "Ready to review"}</span>
      </header>
      <dl {...stylex.props(s.values)}>
        {values.map(({ label, amount }) => (
          <div key={label} {...stylex.props(s.valueRow)}>
            <dt {...stylex.props(s.valueLabel)}>{label}</dt>
            <dd {...stylex.props(s.value)}>{formatMoneyValue(amount)}</dd>
          </div>
        ))}
        {nonMoneyAmount(action) ? (
          <div {...stylex.props(s.valueRow)}>
            <dt {...stylex.props(s.valueLabel)}>Amount</dt>
            <dd {...stylex.props(s.value)}>{nonMoneyAmount(action)}</dd>
          </div>
        ) : null}
        {recordDate ? (
          <div {...stylex.props(s.valueRow)}>
            <dt {...stylex.props(s.valueLabel)}>
              {action.kind === "goal"
                ? "Target date"
                : action.kind === "budget-category"
                  ? "Starts"
                  : "Next due"}
            </dt>
            <dd {...stylex.props(s.value)}>{displayDate(recordDate)}</dd>
          </div>
        ) : null}
      </dl>
      {actionSchedule(action) ? <p {...stylex.props(s.note)}>{actionSchedule(action)}</p> : null}
      {actionConsequence(action) ? (
        <p {...stylex.props(s.meta)}>{actionConsequence(action)}</p>
      ) : null}
      {context.role === "read-only" ? (
        <p {...stylex.props(s.note)}>Sent for household review.</p>
      ) : null}
      <div {...stylex.props(s.actions)}>
        {(!proposal || eligible) && (
          <Button
            disabled={busy || actionBusy || !context.canPropose}
            onClick={() => void commit((proposal && eligible) || granted ? "apply" : "review")}
            size="compact"
          >
            {(proposal && eligible) || granted
              ? action.kind === "goal"
                ? "Save goal"
                : action.kind === "budget-category"
                  ? "Save category"
                  : "Save obligation"
              : "Send for review"}
          </Button>
        )}
        {eligible ? (
          <Button
            {...stylex.props(s.secondaryButton)}
            disabled={busy || grantBusy}
            onClick={() => void changeGrant()}
            size="compact"
            type="button"
          >
            {granted ? "Revoke session edits" : "Allow Patch edits"}
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" {...stylex.props(s.error)}>
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" {...stylex.props(s.note)}>
          {message}
        </p>
      ) : null}
      {sessionGrant && sessionGrant.resources.length > 0 ? (
        <p {...stylex.props(s.meta)}>
          Session access ends {displayDate(sessionGrant.expiresAt.slice(0, 10))}.
        </p>
      ) : null}
      <span {...stylex.props(s.srOnly)}>{actionIdentity(action)}</span>
    </section>
  );
}

export function PlanningReviewQueue({
  context,
  onDecision,
  busy = false,
  loading = false,
  error: loadError,
  onReload,
}: PlanningReviewQueueProps) {
  const proposals = context.pendingProposals;
  const [busyId, setBusyId] = useState<string>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();

  async function decide(proposal: PatchPlanningProposal, decision: "apply" | "reject") {
    setBusyId(proposal.id);
    setError(undefined);
    setMessage(undefined);
    try {
      await onDecision(proposal.id, decision);
      setMessage(decision === "apply" ? "Change applied." : "Proposal rejected.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Proposal could not be updated.");
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <section {...stylex.props(s.root, s.queueRoot)} aria-label="Patch planning reviews">
      <header {...stylex.props(s.header)}>
        <h2 {...stylex.props(s.title)}>Patch proposals</h2>
        <span {...stylex.props(s.status)}>{proposals.length} pending</span>
      </header>
      {loadError ? (
        <p role="alert" {...stylex.props(s.error)}>
          {loadError}
        </p>
      ) : null}
      {error ? (
        <p role="alert" {...stylex.props(s.error)}>
          {error}
        </p>
      ) : null}
      {loading ? (
        <p role="status" {...stylex.props(s.note)}>
          Loading household proposals…
        </p>
      ) : null}
      {message ? (
        <p role="status" {...stylex.props(s.note)}>
          {message}
        </p>
      ) : null}
      {!loading && proposals.length === 0 ? (
        <p {...stylex.props(s.note)}>No pending proposals.</p>
      ) : null}
      {proposals.length > 0 ? (
        <ul {...stylex.props(s.queue)}>
          {proposals.map((proposal) => {
            const kind = proposal.action.kind;
            const changed =
              proposal.sourceRevisions.goalPolicy !== context.sourceRevisions.goalPolicy ||
              proposal.sourceRevisions.householdStrategy !==
                context.sourceRevisions.householdStrategy ||
              proposal.sourceRevisions.setup !== context.sourceRevisions.setup;
            const allowed = context.canReview[kind] && proposal.status === "pending";
            const proposalValues = moneyEntries(proposal.action);
            return (
              <li key={proposal.id} {...stylex.props(s.queueItem)}>
                <div {...stylex.props(s.queueHeading)}>
                  <p {...stylex.props(s.queueTitle)}>{actionLabel(proposal.action)}</p>
                  <span {...stylex.props(s.status)}>{resourceLabels[kind]}</span>
                </div>
                <p {...stylex.props(s.note)}>
                  {proposalValues.map(({ amount }) => formatMoneyValue(amount)).join(" · ")}
                  {nonMoneyAmount(proposal.action) ? ` · ${nonMoneyAmount(proposal.action)}` : ""}
                  {actionSchedule(proposal.action) ? ` · ${actionSchedule(proposal.action)}` : ""}
                  {actionDate(proposal.action)
                    ? ` · ${displayDate(actionDate(proposal.action)!)}`
                    : ""}
                </p>
                {actionConsequence(proposal.action) ? (
                  <p {...stylex.props(s.meta)}>{actionConsequence(proposal.action)}</p>
                ) : null}
                <p {...stylex.props(s.meta)}>
                  From a household member · submitted {displayDate(proposal.createdAt.slice(0, 10))}
                  {proposal.expiresAt
                    ? ` · Expires ${displayDate(proposal.expiresAt.slice(0, 10))}`
                    : ""}
                </p>
                {changed ? (
                  <p {...stylex.props(s.error)}>
                    The plan changed. Ask Patch for an updated proposal, or reject this one.
                  </p>
                ) : null}
                {allowed ? (
                  <div {...stylex.props(s.actions)}>
                    <Button
                      disabled={busy || Boolean(busyId) || changed}
                      onClick={() => void decide(proposal, "apply")}
                      size="compact"
                    >
                      Apply
                    </Button>
                    <Button
                      {...stylex.props(s.secondaryButton)}
                      disabled={busy || Boolean(busyId)}
                      onClick={() => void decide(proposal, "reject")}
                      size="compact"
                    >
                      Reject
                    </Button>
                  </div>
                ) : context.role === "read-only" ? (
                  <p {...stylex.props(s.meta)}>A household editor must review this item.</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {loadError && onReload ? (
        <div {...stylex.props(s.actions)}>
          <Button onClick={onReload} size="compact" variant="secondary">
            Reload proposals
          </Button>
        </div>
      ) : null}
      {busyId ? (
        <p role="status" {...stylex.props(s.meta)}>
          Saving review…
        </p>
      ) : null}
      {busy ? (
        <p role="status" {...stylex.props(s.meta)}>
          Updating proposals…
        </p>
      ) : null}
    </section>
  );
}
