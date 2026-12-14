"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import type { HouseholdRole } from "../security/access.ts";
import type {
  AllocationTarget,
  BudgetSchedule,
  HouseholdStrategy,
  StrategyAllocation,
} from "../domain/src/household-strategy.ts";
import { Button } from "./button";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { SelectField } from "./select";
import { Surface } from "./surface";
import { Text } from "./text";
import { CalendarDateField } from "./date-picker";
import { formatMoneyValue } from "./money-input";
import { tokens } from "./tokens.stylex";
import { DataTableDisclosure, DataTableHeader, dataTableStyles } from "./data-table-control";
import { PreparedBudgetImport } from "./prepared-budget-import";
import {
  mergePreparedBudgetImport,
  type PreparedBudgetCandidate,
  type PreparedBudgetImportDraft,
} from "../domain/src/household-draft-preparation.ts";

export type HouseholdBudgetTargetChoice = Readonly<{
  id: string;
  label: string;
  kind: AllocationTarget["kind"];
  currency?: string;
}>;
export type HouseholdBudgetIncomeChoice = Readonly<{
  id: string;
  label: string;
}>;

export type HouseholdBudgetCategory = Readonly<{ id: string; label: string }>;
export type HouseholdBudgetDraft = Omit<HouseholdStrategy, "householdId" | "revision"> & {
  categories?: readonly HouseholdBudgetCategory[];
};

export type HouseholdBudgetSaveInput = Readonly<{
  draft: HouseholdBudgetDraft;
  expectedRevision: number;
  requestId: string;
}>;

export type HouseholdBudgetProps = Readonly<{
  householdId: string;
  snapshot: HouseholdStrategy | null;
  targetChoices: readonly HouseholdBudgetTargetChoice[];
  incomeSourceChoices: readonly HouseholdBudgetIncomeChoice[];
  currency: string;
  expectedRevision?: number;
  role: HouseholdRole;
  onSave: (input: HouseholdBudgetSaveInput) => Promise<void> | void;
  summary?: ReactNode;
  heading?: ReactNode;
  onCancelImport?: () => void;
  onDiscardImport?: () => Promise<void>;
  selectedTargetKind?: AllocationTarget["kind"];
  onClearSelection?: () => void;
  initialImport?: PreparedBudgetImportDraft | null;
}>;

type DraftRule = StrategyAllocation & { target: AllocationTarget };
type EditBaseline = Readonly<{
  revision: number;
  currency: string;
  categories: readonly HouseholdBudgetCategory[];
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space5, minWidth: 0 },
  header: {
    alignItems: "end",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.5rem",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  lead: {
    color: tokens.colorTextMuted,
    lineHeight: 1.5,
    margin: 0,
    maxWidth: "44rem",
  },
  summary: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    "@media (max-width: 42rem)": { gridTemplateColumns: "1fr" },
  },
  metric: { display: "grid", gap: tokens.space1 },
  metricLabel: {
    color: tokens.colorTextMuted,
    fontSize: ".75rem",
    letterSpacing: ".04em",
    textTransform: "uppercase",
  },
  metricValue: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    fontVariantNumeric: "tabular-nums",
  },
  savedSummary: { display: "grid", gap: tokens.space3, minWidth: 0 },
  savedSchedule: {
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    margin: 0,
  },
  savedTableText: { textAlign: "start" },
  savedSelectionActions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: tokens.space2,
  },
  savedSelectionNote: {
    color: tokens.colorTextMuted,
    lineHeight: 1.5,
    margin: 0,
  },
  savedSelectionLink: {
    alignItems: "center",
    color: tokens.colorText,
    display: "inline-flex",
    fontFamily: tokens.fontUi,
    fontSize: ".875rem",
    minHeight: 44,
    textUnderlineOffset: 3,
  },
  savedGroup: {
    display: "grid",
    gap: {
      default: tokens.space1,
      "@container surface (min-width: 38rem)": tokens.space4,
    },
    gridTemplateColumns: {
      default: "1fr",
      "@container surface (min-width: 38rem)": "minmax(8rem, 10rem) minmax(0, 1fr)",
    },
    alignItems: {
      default: "stretch",
      "@container surface (min-width: 38rem)": "baseline",
    },
    minWidth: 0,
  },
  savedGroupTitle: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: ".75rem",
    fontWeight: 600,
    lineHeight: 1.5,
    margin: 0,
  },
  rows: { display: "grid", listStyle: "none", margin: 0, padding: 0 },
  allocationList: { display: "grid", gap: tokens.space2, minWidth: 0 },
  allocationSummaryTitle: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontWeight: 650,
    lineHeight: 1.2,
    overflowWrap: "anywhere",
  },
  row: {
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "start",
    borderBlockEnd: "1px solid",
    borderBlockEndColor: tokens.colorBorder,
    paddingBlock: tokens.space2,
  },
  rowMain: { display: "grid", gap: tokens.space1, minWidth: 0 },
  rowLabel: {
    fontFamily: tokens.fontUi,
    fontSize: "1rem",
    fontWeight: 500,
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  rowMeta: {
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    overflowWrap: "anywhere",
  },
  rowAmount: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontVariantNumeric: "tabular-nums",
    textAlign: "end",
  },
  rowActions: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "end",
    minWidth: 0,
  },
  rowEditAction: {
    alignSelf: "center",
    minHeight: 44,
    paddingInline: tokens.space2,
    whiteSpace: "nowrap",
  },
  editor: { display: "grid", gap: tokens.space4 },
  editorLayout: {
    display: "grid",
    gap: tokens.space4,
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    "@container surface (min-width: 44rem)": {
      alignItems: "start",
      gap: tokens.space5,
      gridTemplateColumns: "minmax(0, 28fr) minmax(0, 72fr)",
    },
  },
  allocationRail: {
    display: "none",
    minWidth: 0,
    "@container surface (min-width: 44rem)": {
      alignContent: "start",
      borderInlineEndColor: tokens.colorBorder,
      borderInlineEndStyle: "solid",
      borderInlineEndWidth: 1,
      display: "grid",
      gap: tokens.space3,
      paddingInlineEnd: tokens.space4,
    },
  },
  railHeading: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "space-between",
  },
  railTitle: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: ".75rem",
    fontWeight: 600,
    margin: 0,
  },
  railChoices: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
    gridAutoRows: "max-content",
    alignContent: "start",
    maxHeight: "24rem",
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
  railChoice: {
    alignItems: "start",
    display: "grid",
    justifyContent: "stretch",
    minHeight: 56,
    padding: tokens.space2,
    textAlign: "start",
    width: "100%",
  },
  railChoiceCopy: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
    textAlign: "start",
  },
  railChoiceTitle: { fontFamily: tokens.fontUi, overflowWrap: "anywhere" },
  railChoiceMeta: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    fontWeight: 400,
    lineHeight: 1.35,
    overflowWrap: "anywhere",
  },
  allocationPicker: {
    alignItems: "end",
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    minWidth: 0,
    "@container surface (min-width: 44rem)": { display: "none" },
  },
  focusedEditor: {
    containerName: "budget-editor",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
  },
  emptyEditor: { display: "grid", gap: tokens.space3, alignContent: "start" },
  editorRow: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
  },
  quickFields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "@container budget-editor (max-width: 29rem)": {
      gridTemplateColumns: "1fr",
    },
  },
  advancedSettings: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
  },
  advancedSummary: {
    alignItems: "center",
    color: tokens.colorTextMuted,
    cursor: "pointer",
    display: "flex",
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 600,
    minHeight: 44,
    paddingBlock: tokens.space2,
    textUnderlineOffset: 3,
  },
  advancedFields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "@container budget-editor (min-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1.5fr) repeat(2, minmax(0, 1fr))",
    },
    "@container budget-editor (max-width: 29rem)": {
      gridTemplateColumns: "1fr",
    },
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "space-between",
    alignItems: "center",
  },
  actionGroup: { display: "flex", flexWrap: "wrap", gap: tokens.space2 },
  status: {
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    minHeight: "1.25rem",
  },
  error: { color: tokens.colorDanger, fontSize: ".875rem", margin: 0 },
  empty: { display: "grid", gap: tokens.space3, maxWidth: "38rem" },
  divider: {
    border: 0,
    borderBlockStart: "1px solid",
    borderBlockStartColor: tokens.colorBorder,
    margin: 0,
  },
});

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `allocation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function requestId() {
  return makeId();
}

function dateToday() {
  return new Date().toISOString().slice(0, 10);
}

function scheduleLabel(
  schedule: BudgetSchedule,
  incomeSourceChoices: readonly HouseholdBudgetIncomeChoice[],
): string {
  if (schedule.kind === "per-paycheck") {
    return `Per paycheck · ${incomeSourceChoices.find((source) => source.id === schedule.incomeSourceId)?.label ?? "Configured income"}`;
  }
  if (schedule.kind === "weekly") return `Weekly · anchored ${schedule.anchorOn}`;
  if (schedule.kind === "fortnightly") return `Every two weeks · anchored ${schedule.anchorOn}`;
  if (schedule.kind === "monthly")
    return schedule.day.policy === "last-day"
      ? "Monthly · last day"
      : `Monthly · day ${schedule.day.day}`;
  if (schedule.kind === "semimonthly") return "Twice monthly";
  return `Specific dates · ${schedule.expectedOn.length} dates`;
}

function targetLabel(rule: StrategyAllocation, choices: readonly HouseholdBudgetTargetChoice[]) {
  return (
    choices.find((choice) => choice.id === rule.target.id && choice.kind === rule.target.kind)
      ?.label ?? rule.label
  );
}

function savedScheduleLabel(
  schedule: BudgetSchedule,
  sources: readonly HouseholdBudgetIncomeChoice[],
) {
  if (schedule.kind === "per-paycheck") {
    return `Per paycheck · ${sources.find((source) => source.id === schedule.incomeSourceId)?.label ?? "Income source unavailable"}`;
  }
  return scheduleLabel(schedule, sources);
}

function savedScheduleDetails(
  schedule: BudgetSchedule,
  sources: readonly HouseholdBudgetIncomeChoice[],
) {
  if (schedule.kind === "semimonthly") {
    const day = (value: typeof schedule.firstDay) =>
      value.policy === "last-day" ? "last day" : `day ${value.day}`;
    return `Twice monthly · ${day(schedule.firstDay)} and ${day(schedule.secondDay)}`;
  }
  if (schedule.kind === "irregular") return `Specific dates · ${schedule.expectedOn.join(", ")}`;
  return savedScheduleLabel(schedule, sources);
}

function percentageBasisLabel(
  rule: StrategyAllocation,
  sources: readonly HouseholdBudgetIncomeChoice[],
) {
  const amount = rule.amount;
  if (amount.kind !== "percentage") return null;
  const source = sources.find((item) => item.id === amount.incomeSourceId);
  return `of ${amount.basis === "gross-pay" ? "gross pay" : "confirmed net pay"} · ${source?.label ?? "Income source unavailable"}`;
}

function emptySchedule(): BudgetSchedule {
  return { kind: "monthly", day: { policy: "exact-day", day: 1 } };
}

function newRule(currency: string, target?: HouseholdBudgetTargetChoice): DraftRule {
  const generatedTarget = target ?? {
    kind: "budget-category" as const,
    id: makeId(),
    label: "New category",
  };
  return {
    id: makeId(),
    label: generatedTarget.label,
    target: { kind: generatedTarget.kind, id: generatedTarget.id },
    funding: "available-cash",
    amount: { kind: "fixed", amount: { currency, minor: "0" } },
    schedule: emptySchedule(),
    startsOn: dateToday(),
    endsOn: null,
  };
}

const groupLabels: Readonly<Record<AllocationTarget["kind"], string>> = {
  obligation: "Commitments",
  debt: "Debt payoff",
  "mortgage-principal": "Mortgage extra principal",
  reserve: "Reserves",
  investment: "Investing",
  "budget-category": "Discretionary",
};

const targetKinds: readonly AllocationTarget["kind"][] = [
  "obligation",
  "debt",
  "mortgage-principal",
  "reserve",
  "investment",
  "budget-category",
];

export function HouseholdBudget({
  householdId: _householdId,
  snapshot,
  targetChoices,
  incomeSourceChoices,
  currency: configuredCurrency,
  expectedRevision = 0,
  role,
  onSave,
  summary,
  heading,
  onCancelImport,
  onDiscardImport,
  selectedTargetKind,
  onClearSelection,
  initialImport,
}: HouseholdBudgetProps) {
  const canEdit = role === "owner";
  const currency = snapshot?.currency ?? configuredCurrency;
  const initialState = useMemo(() => {
    if (!initialImport) return { merged: null, conflict: null };
    try {
      return {
        merged: mergePreparedBudgetImport(
          {
            currency,
            allocations: snapshot?.allocations ?? [],
            categories: snapshot?.categories ?? [],
          },
          initialImport,
        ),
        conflict: null,
      };
    } catch (cause) {
      return {
        merged: null,
        conflict:
          cause instanceof Error
            ? cause.message
            : "Prepared budget conflicts with the saved budget.",
      };
    }
  }, [currency, initialImport, snapshot]);
  const initialAllocations = initialState.merged?.allocations ?? snapshot?.allocations ?? [];
  const initialCategories = initialState.merged?.categories ?? snapshot?.categories ?? [];
  const [editing, setEditing] = useState(() => !!initialImport && canEdit);
  const [activeRuleId, setActiveRuleId] = useState<string | null>(
    () => initialImport?.allocations[0]?.id ?? initialAllocations[0]?.id ?? null,
  );
  const [draft, setDraft] = useState<readonly DraftRule[]>(() =>
    initialAllocations.map((rule) => ({ ...rule })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(() => initialState.conflict);
  const [preparedConflict, setPreparedConflict] = useState<string | null>(
    () => initialState.conflict,
  );
  const [message, setMessage] = useState<string | null>(null);
  const requestRef = useRef<string | null>(null);
  const [baseline, setBaseline] = useState<EditBaseline | null>(() =>
    initialImport
      ? {
          revision: snapshot?.revision ?? expectedRevision,
          currency,
          categories: initialCategories,
        }
      : null,
  );
  const [invalidAmountIds, setInvalidAmountIds] = useState<ReadonlySet<string>>(() => new Set());
  const [rateDrafts, setRateDrafts] = useState<Readonly<Record<string, string>>>({});
  const [invalidRateIds, setInvalidRateIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingPreparedCandidates, setPendingPreparedCandidates] = useState<
    readonly PreparedBudgetCandidate[]
  >(() => initialImport?.candidates ?? []);
  const [preparedImportSession, setPreparedImportSession] = useState(0);
  const rules = editing ? draft : (snapshot?.allocations ?? []);
  const savedRules =
    !editing && selectedTargetKind !== undefined
      ? rules.filter((rule) => rule.target.kind === selectedTargetKind)
      : rules;
  const savedFirstSchedule = savedRules[0]?.schedule;
  const sharedSchedule =
    savedFirstSchedule &&
    savedRules.every((rule) => JSON.stringify(rule.schedule) === JSON.stringify(savedFirstSchedule))
      ? savedScheduleLabel(savedFirstSchedule, incomeSourceChoices)
      : null;

  function beginEdit(selectedRuleId?: string) {
    setBaseline({
      revision: snapshot?.revision ?? expectedRevision,
      currency,
      categories: snapshot?.categories ?? [],
    });
    const nextDraft = (snapshot?.allocations ?? []).map((rule) => ({
      ...rule,
    }));
    setDraft(nextDraft);
    setActiveRuleId(
      nextDraft.some((rule) => rule.id === selectedRuleId)
        ? (selectedRuleId ?? null)
        : (nextDraft[0]?.id ?? null),
    );
    setError(null);
    setMessage(null);
    requestRef.current = null;
    setInvalidAmountIds(new Set());
    setRateDrafts({});
    setInvalidRateIds(new Set());
    setEditing(true);
  }

  function beginNewAllocation() {
    setBaseline({
      revision: snapshot?.revision ?? expectedRevision,
      currency,
      categories: snapshot?.categories ?? [],
    });
    const rule = newRule(currency);
    setDraft([rule]);
    setActiveRuleId(rule.id);
    setError(null);
    setMessage(null);
    requestRef.current = null;
    setInvalidAmountIds(new Set());
    setRateDrafts({});
    setInvalidRateIds(new Set());
    setEditing(true);
  }

  function updateRule(id: string, patch: Partial<DraftRule>) {
    requestRef.current = null;
    setInvalidAmountIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setDraft((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  }

  async function save() {
    if (preparedConflict) {
      setError(preparedConflict);
      return;
    }
    if (pendingPreparedCandidates.length > 0) {
      setError("Add or discard each imported allocation before saving the budget.");
      return;
    }
    if (
      draft.some((rule) => invalidAmountIds.has(rule.id)) ||
      draft.some((rule) => invalidRateIds.has(rule.id))
    ) {
      setError("Check each amount and rate before saving the budget.");
      return;
    }
    if (
      draft.some((rule) => {
        const amount = rule.amount;
        return (
          amount.kind === "percentage" &&
          !incomeSourceChoices.some((source) => source.id === amount.incomeSourceId)
        );
      })
    ) {
      setError("Choose a configured income source for each pay percentage.");
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const existingCategories = baseline?.categories ?? [];
      const categories = Array.from(
        new Map(
          existingCategories
            .concat(
              draft
                .filter((rule) => rule.target.kind === "budget-category")
                .map((rule) => ({ id: rule.target.id, label: rule.label })),
            )
            .map((category) => [category.id, category] as const),
        ).values(),
      );
      const next: HouseholdBudgetDraft = {
        currency: baseline?.currency ?? currency,
        allocations: draft,
        categories,
        ...(snapshot?.investmentCoverage !== undefined
          ? { investmentCoverage: snapshot.investmentCoverage }
          : {}),
      };
      requestRef.current ??= requestId();
      await onSave({
        draft: next,
        expectedRevision: baseline?.revision ?? expectedRevision,
        requestId: requestRef.current,
      });
      requestRef.current = null;
      setPendingPreparedCandidates([]);
      setPreparedImportSession((current) => current + 1);
      setEditing(false);
      setMessage("Budget saved.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Budget could not be saved. Your draft is still here.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function discardImport() {
    if (!onDiscardImport || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onDiscardImport();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The imported budget could not be discarded. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div {...stylex.props(styles.root)} aria-busy={saving} data-household-budget>
      <div {...stylex.props(styles.header)}>
        <div>{heading ?? <h2 {...stylex.props(styles.title)}>Budget</h2>}</div>
        {canEdit && !editing ? (
          <Button onClick={() => beginEdit()} disabled={saving}>
            Edit budget
          </Button>
        ) : null}
      </div>
      {message ? (
        <p role="status" {...stylex.props(styles.status)}>
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
      ) : null}
      {editing ? (
        <Surface padding="md" aria-label="Edit budget">
          <div {...stylex.props(styles.editor)}>
            {baseline && (snapshot?.revision ?? expectedRevision) !== baseline.revision ? (
              <p role="status" {...stylex.props(styles.status)}>
                A newer budget is available. Your draft is unchanged. Cancel and edit again to start
                from the latest budget.
              </p>
            ) : null}
            {canEdit ? (
              <PreparedBudgetImport
                key={preparedImportSession}
                currency={currency}
                targetChoices={targetChoices}
                incomeSourceChoices={incomeSourceChoices}
                candidates={pendingPreparedCandidates}
                reservedTargetKeys={draft.map((rule) => `${rule.target.kind}:${rule.target.id}`)}
                disabled={saving}
                onLoad={(candidates) => {
                  setPendingPreparedCandidates(candidates);
                  setError(null);
                  setMessage(null);
                }}
                onAdd={(_, allocation) => {
                  setDraft((current) => [...current, allocation]);
                  setActiveRuleId(allocation.id);
                  requestRef.current = null;
                }}
                onResolve={(sourceKey) => {
                  setPendingPreparedCandidates((current) =>
                    current.filter((candidate) => candidate.sourceKey !== sourceKey),
                  );
                }}
                onDiscardRemaining={() => {
                  setPendingPreparedCandidates([]);
                  setPreparedImportSession((current) => current + 1);
                  setMessage("Remaining imported allocations discarded.");
                }}
              />
            ) : null}
            <div {...stylex.props(styles.editorLayout)}>
              <div
                role="group"
                aria-label="Choose an allocation"
                {...stylex.props(styles.allocationRail)}
              >
                <div {...stylex.props(styles.railHeading)}>
                  <h3 {...stylex.props(styles.railTitle)}>Allocations</h3>
                  <Button
                    aria-label="Add allocation"
                    size="compact"
                    variant="quiet"
                    onClick={() => {
                      const rule = newRule(baseline?.currency ?? currency);
                      setDraft((current) => [...current, rule]);
                      setActiveRuleId(rule.id);
                    }}
                  >
                    Add
                  </Button>
                </div>
                <div {...stylex.props(styles.railChoices)}>
                  {draft.map((rule) => {
                    const label = targetLabel(rule, targetChoices);
                    const amountLabel =
                      rule.amount.kind === "fixed"
                        ? formatMoneyValue(rule.amount.amount)
                        : `${(rule.amount.basisPoints / 100).toFixed(2)}%`;
                    return (
                      <Button
                        key={rule.id}
                        size="compact"
                        variant={activeRuleId === rule.id ? "secondary" : "quiet"}
                        aria-pressed={activeRuleId === rule.id}
                        aria-label={`Edit ${label}`}
                        className={stylex.props(styles.railChoice).className}
                        onClick={() => setActiveRuleId(rule.id)}
                      >
                        <span {...stylex.props(styles.railChoiceCopy)}>
                          <strong {...stylex.props(styles.railChoiceTitle)}>{label}</strong>
                          <span {...stylex.props(styles.railChoiceMeta)}>
                            {amountLabel} · {scheduleLabel(rule.schedule, incomeSourceChoices)}
                          </span>
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>
              <div {...stylex.props(styles.focusedEditor)}>
                <div {...stylex.props(styles.allocationPicker)}>
                  {draft.length ? (
                    <SelectField
                      label="Allocation"
                      value={activeRuleId ?? ""}
                      options={draft.map((rule) => ({
                        id: rule.id,
                        label: `${targetLabel(rule, targetChoices)} · ${rule.amount.kind === "fixed" ? formatMoneyValue(rule.amount.amount) : `${(rule.amount.basisPoints / 100).toFixed(2)}%`}`,
                      }))}
                      onChange={setActiveRuleId}
                    />
                  ) : null}
                  <Button
                    size="compact"
                    variant="quiet"
                    onClick={() => {
                      const rule = newRule(baseline?.currency ?? currency);
                      setDraft((current) => [...current, rule]);
                      setActiveRuleId(rule.id);
                    }}
                  >
                    Add allocation
                  </Button>
                </div>
                {draft.map((rule) => {
                  if (activeRuleId !== rule.id) return null;
                  const targetOptions = targetChoices.map((choice) => ({
                    id: `${choice.kind}:${choice.id}`,
                    label: choice.label,
                  }));
                  const targetValue = `${rule.target.kind}:${rule.target.id}`;
                  if (
                    rule.target.kind === "budget-category" &&
                    !targetOptions.some((option) => option.id === targetValue)
                  ) {
                    targetOptions.push({ id: targetValue, label: rule.label });
                  }
                  return (
                    <div key={rule.id} data-budget-row {...stylex.props(styles.editorRow)}>
                      <Field label="Allocation name">
                        <input
                          value={rule.label}
                          onChange={(event) => updateRule(rule.id, { label: event.target.value })}
                        />
                      </Field>
                      <div {...stylex.props(styles.quickFields)}>
                        {rule.amount.kind === "fixed" ? (
                          <MoneyField
                            label="Amount"
                            currency={baseline?.currency ?? currency}
                            minor={rule.amount.amount.minor}
                            onChange={(minor) => {
                              if (minor !== null) {
                                updateRule(rule.id, {
                                  amount: {
                                    kind: "fixed",
                                    amount: {
                                      currency: baseline?.currency ?? currency,
                                      minor,
                                    },
                                  },
                                });
                              } else {
                                setInvalidAmountIds((current) => new Set(current).add(rule.id));
                              }
                            }}
                          />
                        ) : (
                          <Field
                            label="Rate"
                            error={
                              invalidRateIds.has(rule.id)
                                ? "Enter a rate from 0 to 100, with up to two decimal places."
                                : undefined
                            }
                          >
                            <input
                              inputMode="decimal"
                              value={
                                rateDrafts[rule.id] ?? (rule.amount.basisPoints / 100).toString()
                              }
                              onChange={(event) => {
                                const entered = event.target.value;
                                setRateDrafts((current) => ({
                                  ...current,
                                  [rule.id]: entered,
                                }));
                                const valid =
                                  /^(?:\d{1,3})(?:\.\d{0,2})?$/.test(entered) &&
                                  Number(entered) <= 100;
                                setInvalidRateIds((current) => {
                                  const next = new Set(current);
                                  if (valid) next.delete(rule.id);
                                  else next.add(rule.id);
                                  return next;
                                });
                                if (!valid) return;
                                const amount = rule.amount;
                                if (amount.kind !== "percentage") return;
                                updateRule(rule.id, {
                                  amount: {
                                    kind: "percentage",
                                    basis: amount.basis,
                                    incomeSourceId: amount.incomeSourceId,
                                    basisPoints: Math.round(Number(entered) * 100),
                                  },
                                });
                              }}
                            />
                          </Field>
                        )}
                        <SelectField
                          label="Schedule"
                          value={rule.schedule.kind}
                          options={[
                            { id: "monthly", label: "Monthly" },
                            { id: "weekly", label: "Weekly" },
                            { id: "fortnightly", label: "Every two weeks" },
                            ...(incomeSourceChoices.length
                              ? [{ id: "per-paycheck", label: "Per paycheck" }]
                              : []),
                          ]}
                          onChange={(kind) =>
                            updateRule(rule.id, {
                              schedule:
                                kind === "monthly"
                                  ? {
                                      kind,
                                      day: { policy: "exact-day", day: 1 },
                                    }
                                  : kind === "per-paycheck"
                                    ? {
                                        kind: "per-paycheck",
                                        incomeSourceId: incomeSourceChoices[0]?.id ?? "",
                                      }
                                    : {
                                        kind: kind as "weekly" | "fortnightly",
                                        anchorOn: rule.startsOn,
                                      },
                            })
                          }
                        />
                        <SelectField
                          label="Amount type"
                          value={rule.amount.kind}
                          options={[
                            { id: "fixed", label: "Fixed amount" },
                            ...(incomeSourceChoices.length || rule.amount.kind === "percentage"
                              ? [{ id: "percentage", label: "Percent of pay" }]
                              : []),
                          ]}
                          onChange={(kind) => {
                            if (kind === rule.amount.kind) return;
                            if (kind === "fixed") {
                              setRateDrafts((current) => {
                                const next = { ...current };
                                delete next[rule.id];
                                return next;
                              });
                              setInvalidRateIds((current) => {
                                const next = new Set(current);
                                next.delete(rule.id);
                                return next;
                              });
                              updateRule(rule.id, {
                                amount: {
                                  kind: "fixed",
                                  amount: {
                                    currency: baseline?.currency ?? currency,
                                    minor: "0",
                                  },
                                },
                              });
                              return;
                            }
                            updateRule(rule.id, {
                              amount: {
                                kind: "percentage",
                                basis:
                                  rule.funding === "payroll-withheld"
                                    ? "gross-pay"
                                    : "confirmed-net-pay",
                                incomeSourceId: incomeSourceChoices[0]?.id ?? "",
                                basisPoints: 0,
                              },
                            });
                          }}
                        />
                        {rule.amount.kind === "percentage" ? (
                          <>
                            <SelectField
                              label="Pay basis"
                              value={rule.amount.basis}
                              options={
                                rule.funding === "payroll-withheld"
                                  ? [{ id: "gross-pay", label: "Gross pay" }]
                                  : [
                                      { id: "gross-pay", label: "Gross pay" },
                                      {
                                        id: "confirmed-net-pay",
                                        label: "Confirmed net pay",
                                      },
                                    ]
                              }
                              onChange={(basis) => {
                                if (
                                  rule.amount.kind !== "percentage" ||
                                  (basis !== "gross-pay" && basis !== "confirmed-net-pay")
                                )
                                  return;
                                updateRule(rule.id, {
                                  amount: { ...rule.amount, basis },
                                });
                              }}
                            />
                            {incomeSourceChoices.length ? (
                              <SelectField
                                label="Percentage income source"
                                value={rule.amount.incomeSourceId}
                                options={incomeSourceChoices}
                                onChange={(incomeSourceId) => {
                                  if (rule.amount.kind !== "percentage") return;
                                  updateRule(rule.id, {
                                    amount: { ...rule.amount, incomeSourceId },
                                  });
                                }}
                                required
                              />
                            ) : (
                              <Text role="status">
                                Configure an income source in setup to use a pay percentage.
                              </Text>
                            )}
                          </>
                        ) : null}
                        {rule.schedule.kind === "per-paycheck" ? (
                          <SelectField
                            label="Income source"
                            value={rule.schedule.incomeSourceId}
                            options={incomeSourceChoices}
                            onChange={(incomeSourceId) =>
                              updateRule(rule.id, {
                                schedule: {
                                  kind: "per-paycheck",
                                  incomeSourceId,
                                },
                              })
                            }
                            required
                          />
                        ) : null}
                      </div>
                      <details {...stylex.props(styles.advancedSettings)}>
                        <summary {...stylex.props(styles.advancedSummary)}>
                          More allocation settings
                        </summary>
                        <div {...stylex.props(styles.advancedFields)}>
                          {targetOptions.length ? (
                            <SelectField
                              label="Destination"
                              value={targetValue}
                              options={targetOptions}
                              onChange={(value) => {
                                const [kind, ...parts] = value.split(":");
                                const choice = targetChoices.find(
                                  (item) => `${item.kind}:${item.id}` === value,
                                );
                                updateRule(rule.id, {
                                  target: {
                                    kind: (choice?.kind ?? kind) as AllocationTarget["kind"],
                                    id: parts.join(":"),
                                  },
                                  label: choice?.label ?? rule.label,
                                  ...(rule.funding === "payroll-withheld" &&
                                  choice?.kind !== "investment" &&
                                  choice?.kind !== "reserve"
                                    ? { funding: "available-cash" as const }
                                    : {}),
                                });
                              }}
                            />
                          ) : (
                            <Text>New category target will be created from this label.</Text>
                          )}
                          <SelectField
                            label="Funding"
                            value={rule.funding}
                            options={[
                              { id: "available-cash", label: "Available cash" },
                              ...(["investment", "reserve"].includes(rule.target.kind)
                                ? [
                                    {
                                      id: "payroll-withheld",
                                      label: "Payroll withheld",
                                    },
                                  ]
                                : []),
                            ]}
                            onChange={(funding) => {
                              const nextFunding = funding as StrategyAllocation["funding"];
                              updateRule(rule.id, {
                                funding: nextFunding,
                                ...(rule.amount.kind === "percentage" &&
                                nextFunding === "payroll-withheld"
                                  ? {
                                      amount: {
                                        ...rule.amount,
                                        basis: "gross-pay" as const,
                                      },
                                    }
                                  : {}),
                              });
                            }}
                          />
                          <CalendarDateField
                            label="Starts"
                            value={rule.startsOn}
                            onChange={(startsOn) => updateRule(rule.id, { startsOn })}
                            required
                          />
                          {rule.schedule.kind === "monthly" ? (
                            <Field label="Day of month">
                              <input
                                inputMode="numeric"
                                min={1}
                                max={28}
                                type="number"
                                value={
                                  rule.schedule.day.policy === "exact-day"
                                    ? rule.schedule.day.day
                                    : ""
                                }
                                onChange={(event) =>
                                  updateRule(rule.id, {
                                    schedule: {
                                      kind: "monthly",
                                      day: {
                                        policy: "exact-day",
                                        day: Math.max(
                                          1,
                                          Math.min(28, Number(event.target.value || 1)),
                                        ),
                                      },
                                    },
                                  })
                                }
                              />
                            </Field>
                          ) : null}
                          <Button
                            variant="quiet"
                            onClick={() => {
                              const remaining = draft.filter((item) => item.id !== rule.id);
                              setDraft(remaining);
                              if (activeRuleId === rule.id)
                                setActiveRuleId(remaining[0]?.id ?? null);
                            }}
                          >
                            Remove
                          </Button>{" "}
                        </div>
                      </details>
                    </div>
                  );
                })}
                {!draft.length ? (
                  <div {...stylex.props(styles.emptyEditor)}>
                    <Text>No allocations in this draft.</Text>
                  </div>
                ) : null}
              </div>
            </div>
            <div {...stylex.props(styles.actions)}>
              <span {...stylex.props(styles.status)}>Changes stay local until you save.</span>
              <div {...stylex.props(styles.actionGroup)}>
                <Button
                  variant="quiet"
                  disabled={saving}
                  onClick={() => {
                    setEditing(false);
                    setPreparedConflict(null);
                    setPendingPreparedCandidates([]);
                    setPreparedImportSession((current) => current + 1);
                    setError(null);
                    setMessage(null);
                    onCancelImport?.();
                  }}
                >
                  Cancel
                </Button>
                {onDiscardImport ? (
                  <Button variant="quiet" disabled={saving} onClick={() => void discardImport()}>
                    Discard import
                  </Button>
                ) : null}
                <Button
                  onClick={save}
                  disabled={saving || pendingPreparedCandidates.length > 0 || !!preparedConflict}
                >
                  {saving ? "Saving…" : "Save budget"}
                </Button>
              </div>
            </div>
          </div>
        </Surface>
      ) : (
        <Surface padding="md" aria-label="Saved budget allocations">
          <div {...stylex.props(styles.savedSummary)}>
            {summary}
            {sharedSchedule ? (
              <p {...stylex.props(styles.savedSchedule)}>{sharedSchedule}</p>
            ) : null}
            {selectedTargetKind !== undefined ? (
              <div {...stylex.props(styles.savedSelectionActions)}>
                <Button
                  size="compact"
                  variant="quiet"
                  onClick={onClearSelection}
                  disabled={!onClearSelection}
                >
                  All allocations
                </Button>
              </div>
            ) : null}
            {selectedTargetKind !== undefined && !savedRules.length ? (
              <div {...stylex.props(styles.empty)}>
                {selectedTargetKind === "obligation" ? (
                  <>
                    <p {...stylex.props(styles.savedSelectionNote)}>
                      These commitments come from your saved bills.
                    </p>
                    <a href="/setup" {...stylex.props(styles.savedSelectionLink)}>
                      Review commitments
                    </a>
                  </>
                ) : (
                  <p {...stylex.props(styles.savedSelectionNote)}>
                    No saved allocations in this category.
                  </p>
                )}
              </div>
            ) : null}
            {selectedTargetKind === undefined && !rules.length ? (
              <div {...stylex.props(styles.empty)}>
                <Text>No allocations are saved yet.</Text>
                {canEdit ? (
                  <Button onClick={beginNewAllocation}>Add an allocation</Button>
                ) : (
                  <Text>An owner can edit this budget.</Text>
                )}
              </div>
            ) : null}
            {targetKinds.map((kind) => {
              const group = savedRules.filter((rule) => rule.target.kind === kind);
              if (!group.length) return null;
              return (
                <section
                  key={kind}
                  data-budget-saved-group={kind}
                  aria-label={groupLabels[kind]}
                  {...stylex.props(styles.savedGroup)}
                >
                  <h3 {...stylex.props(styles.savedGroupTitle)}>{groupLabels[kind]}</h3>
                  <ul {...stylex.props(styles.rows)}>
                    {group.map((rule) => {
                      const context = [
                        sharedSchedule
                          ? null
                          : savedScheduleLabel(rule.schedule, incomeSourceChoices),
                        percentageBasisLabel(rule, incomeSourceChoices),
                        rule.funding === "payroll-withheld" ? "Payroll withheld" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <li key={rule.id} {...stylex.props(styles.row)}>
                          <div {...stylex.props(styles.rowMain)}>
                            <span {...stylex.props(styles.rowLabel)}>
                              {targetLabel(rule, targetChoices)}
                            </span>
                            {context ? (
                              <span {...stylex.props(styles.rowMeta)}>{context}</span>
                            ) : null}
                          </div>
                          <div {...stylex.props(styles.rowActions)}>
                            <span {...stylex.props(styles.rowAmount)}>
                              {rule.amount.kind === "fixed"
                                ? formatMoneyValue(rule.amount.amount)
                                : `${(rule.amount.basisPoints / 100).toFixed(2)}%`}
                            </span>
                            {canEdit ? (
                              <Button
                                type="button"
                                size="compact"
                                variant="quiet"
                                aria-label={`Edit ${rule.label}`}
                                data-budget-edit-id={rule.id}
                                className={stylex.props(styles.rowEditAction).className}
                                onClick={() => beginEdit(rule.id)}
                              >
                                Edit
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            <DataTableDisclosure label="Allocation details">
              <table {...stylex.props(dataTableStyles.table)} aria-label="Saved allocation policy">
                <DataTableHeader>
                  {["Allocation", "Amount", "Funding", "Schedule", "Starts", "Ends"].map(
                    (label) => (
                      <th
                        key={label}
                        scope="col"
                        {...stylex.props(
                          dataTableStyles.cell,
                          dataTableStyles.header,
                          label === "Amount" ? null : styles.savedTableText,
                        )}
                      >
                        {label}
                      </th>
                    ),
                  )}
                </DataTableHeader>
                <tbody>
                  {rules.map((rule) => (
                    <tr key={rule.id}>
                      <th
                        scope="row"
                        {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}
                      >
                        {targetLabel(rule, targetChoices)}
                      </th>
                      <td {...stylex.props(dataTableStyles.cell)}>
                        {rule.amount.kind === "fixed"
                          ? formatMoneyValue(rule.amount.amount)
                          : `${(rule.amount.basisPoints / 100).toFixed(2)}% ${percentageBasisLabel(rule, incomeSourceChoices)}`}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, styles.savedTableText)}>
                        {rule.funding === "available-cash" ? "Available cash" : "Payroll withheld"}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, styles.savedTableText)}>
                        {savedScheduleDetails(rule.schedule, incomeSourceChoices)}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, styles.savedTableText)}>
                        {rule.startsOn}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, styles.savedTableText)}>
                        {rule.endsOn ?? "No end date"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableDisclosure>
          </div>
        </Surface>
      )}
    </div>
  );
}
