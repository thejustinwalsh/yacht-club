"use client";

import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  parsePreparedBudgetCandidates,
  type PreparedBudgetCandidate,
} from "../domain/src/household-draft-preparation.ts";
import type {
  AllocationTarget,
  BudgetSchedule,
  StrategyAllocation,
} from "../domain/src/household-strategy.ts";
import { isCalendarDate } from "../domain/src/schedules.ts";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { SelectField } from "./select";
import { Surface } from "./surface";
import { Text } from "./text";
import { formatMoneyValue } from "./money-input";
import { tokens } from "./tokens.stylex";
import type { HouseholdBudgetIncomeChoice, HouseholdBudgetTargetChoice } from "./household-budget";

const MAX_PREPARED_BUDGET_BYTES = 5 * 1024 * 1024;
const NEW_CATEGORY_VALUE = "__create-new-budget-category__";

type CandidateScheduleKind = "" | "monthly" | "weekly" | "fortnightly" | "per-paycheck";
type CandidateResolution = Readonly<{
  targetId: string;
  scheduleKind: CandidateScheduleKind;
  monthlyDay: string;
  anchorOn: string;
  startsOn: string;
  scheduleIncomeSourceId: string;
  percentageIncomeSourceId: string;
}>;

export type PreparedBudgetImportProps = Readonly<{
  currency: string;
  targetChoices: readonly HouseholdBudgetTargetChoice[];
  incomeSourceChoices: readonly HouseholdBudgetIncomeChoice[];
  candidates: readonly PreparedBudgetCandidate[];
  reservedTargetKeys: readonly string[];
  disabled?: boolean;
  onLoad(candidates: readonly PreparedBudgetCandidate[]): void;
  onAdd(candidate: PreparedBudgetCandidate, allocation: StrategyAllocation): void;
  onResolve(sourceKey: string): void;
  onDiscardRemaining(): void;
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space3, minWidth: 0 },
  action: { justifySelf: "start" },
  input: { display: "none" },
  panel: { display: "grid", gap: tokens.space4, minWidth: 0 },
  heading: {
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "space-between",
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    letterSpacing: "-0.025em",
    margin: 0,
  },
  copy: { color: tokens.colorTextMuted, lineHeight: 1.45, margin: 0 },
  list: { display: "grid", gap: tokens.space3, listStyle: "none", margin: 0, padding: 0 },
  candidate: {
    borderBlockStart: "1px solid",
    borderBlockStartColor: tokens.colorBorder,
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
    paddingBlockStart: tokens.space3,
  },
  candidateHeader: {
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "space-between",
  },
  candidateLabel: {
    fontFamily: tokens.fontUi,
    fontSize: ".9375rem",
    fontWeight: 600,
    lineHeight: 1.35,
    overflowWrap: "anywhere",
  },
  amount: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontVariantNumeric: "tabular-nums",
    textAlign: "end",
  },
  detail: { color: tokens.colorTextMuted, fontSize: ".8125rem", lineHeight: 1.4, margin: 0 },
  fields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@media (max-width: 36rem)": { gridTemplateColumns: "1fr" },
  },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space2, alignItems: "center" },
  error: { color: tokens.colorDanger, fontSize: ".8125rem", lineHeight: 1.4, margin: 0 },
  status: { color: tokens.colorTextMuted, fontSize: ".8125rem", lineHeight: 1.4, margin: 0 },
});

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `allocation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function initialResolution(candidate: PreparedBudgetCandidate): CandidateResolution {
  const scheduleKind =
    candidate.targetKind === "budget-category"
      ? "monthly"
      : candidate.cadenceHint === "monthly"
        ? "monthly"
        : candidate.cadenceHint === "per-paycheck"
          ? "per-paycheck"
          : "";
  return {
    targetId: "",
    scheduleKind,
    monthlyDay: "",
    anchorOn: "",
    startsOn: "",
    scheduleIncomeSourceId: "",
    percentageIncomeSourceId: "",
  };
}

function amountLabel(candidate: PreparedBudgetCandidate) {
  if (candidate.amount.kind === "fixed") return formatMoneyValue(candidate.amount.amount);
  return `${(candidate.amount.basisPoints / 100).toFixed(2)}% · ${candidate.amount.basis === "gross-pay" ? "gross pay" : "confirmed net pay"}`;
}

function targetKindLabel(kind: AllocationTarget["kind"]) {
  switch (kind) {
    case "obligation":
      return "commitment";
    case "debt":
      return "debt";
    case "mortgage-principal":
      return "mortgage extra principal";
    case "reserve":
      return "reserve";
    case "investment":
      return "investment";
    case "budget-category":
      return "budget category";
  }
}

function monthlyDay(value: string): number | null {
  if (!/^\d{1,2}$/.test(value)) return null;
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= 28 ? day : null;
}

function resolvedSchedule(resolution: CandidateResolution): BudgetSchedule | null {
  if (resolution.scheduleKind === "monthly") {
    const day = monthlyDay(resolution.monthlyDay);
    return day === null ? null : { kind: "monthly", day: { policy: "exact-day", day } };
  }
  if (resolution.scheduleKind === "weekly" || resolution.scheduleKind === "fortnightly") {
    if (!isCalendarDate(resolution.anchorOn)) return null;
    return { kind: resolution.scheduleKind, anchorOn: resolution.anchorOn };
  }
  if (resolution.scheduleKind === "per-paycheck") {
    if (!resolution.scheduleIncomeSourceId) return null;
    return { kind: "per-paycheck", incomeSourceId: resolution.scheduleIncomeSourceId };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canAdd(
  candidate: PreparedBudgetCandidate,
  resolution: CandidateResolution,
  currency: string,
  reservedTargetKeys: readonly string[],
) {
  const targetValid =
    resolution.targetId === NEW_CATEGORY_VALUE
      ? candidate.targetKind === "budget-category"
      : Boolean(resolution.targetId);
  const amountCurrencyValid =
    candidate.amount.kind !== "fixed" || candidate.amount.amount.currency === currency;
  const schedule = resolvedSchedule(resolution);
  const startValid = isCalendarDate(resolution.startsOn);
  const percentageSourceValid =
    candidate.amount.kind !== "percentage" || Boolean(resolution.percentageIncomeSourceId);
  const destinationAvailable =
    resolution.targetId === NEW_CATEGORY_VALUE ||
    !reservedTargetKeys.includes(`${candidate.targetKind}:${resolution.targetId}`);
  return (
    targetValid &&
    destinationAvailable &&
    amountCurrencyValid &&
    schedule !== null &&
    startValid &&
    percentageSourceValid
  );
}

function createAllocation(
  candidate: PreparedBudgetCandidate,
  resolution: CandidateResolution,
  targetChoices: readonly HouseholdBudgetTargetChoice[],
): StrategyAllocation | null {
  const schedule = resolvedSchedule(resolution);
  if (!schedule || !isCalendarDate(resolution.startsOn)) return null;
  const targetChoice = targetChoices.find(
    (choice) => choice.kind === candidate.targetKind && choice.id === resolution.targetId,
  );
  const targetId = resolution.targetId === NEW_CATEGORY_VALUE ? makeId() : targetChoice?.id;
  if (!targetId) return null;
  const amount =
    candidate.amount.kind === "fixed"
      ? candidate.amount
      : {
          ...candidate.amount,
          incomeSourceId: resolution.percentageIncomeSourceId,
        };
  return {
    id: makeId(),
    label: candidate.label,
    target: { kind: candidate.targetKind, id: targetId },
    funding: candidate.funding,
    amount,
    schedule,
    startsOn: resolution.startsOn,
    endsOn: null,
  };
}

export function PreparedBudgetImport({
  currency,
  targetChoices,
  incomeSourceChoices,
  candidates,
  reservedTargetKeys,
  disabled = false,
  onLoad,
  onAdd,
  onResolve,
  onDiscardRemaining,
}: PreparedBudgetImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [resolutions, setResolutions] = useState<Readonly<Record<string, CandidateResolution>>>({});
  const [selectedSourceKey, setSelectedSourceKey] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const activeSourceKey = candidates.some((candidate) => candidate.sourceKey === selectedSourceKey)
    ? selectedSourceKey
    : (candidates[0]?.sourceKey ?? "");
  const activeCandidate = candidates.find((candidate) => candidate.sourceKey === activeSourceKey);

  const updateResolution = (sourceKey: string, patch: Partial<CandidateResolution>) => {
    const candidate = candidates.find((item) => item.sourceKey === sourceKey);
    if (!candidate) return;
    setResolutions((current) => ({
      ...current,
      [sourceKey]: { ...(current[sourceKey] ?? initialResolution(candidate)), ...patch },
    }));
  };

  async function loadFile(file: File) {
    setLoadError(null);
    setStatus(null);
    if (file.size > MAX_PREPARED_BUDGET_BYTES) {
      setLoadError("This file is larger than 5 MiB. No budget changes were made.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isRecord(parsed)) {
        setLoadError("That budget file is invalid. No budget changes were made.");
        return;
      }
      if (parsed.version !== 1) {
        setLoadError("This budget file version is not supported. No budget changes were made.");
        return;
      }
      if (!Array.isArray(parsed.budgetCandidates) || parsed.budgetCandidates.length === 0) {
        setLoadError("This file contains no budget allocations to load.");
        return;
      }
      const next = parsePreparedBudgetCandidates(parsed.budgetCandidates);
      if (!next.length) {
        setLoadError("This file contains no budget allocations to load.");
        return;
      }
      setResolutions(
        Object.fromEntries(
          next.map((candidate) => [candidate.sourceKey, initialResolution(candidate)]),
        ),
      );
      setSelectedSourceKey(next[0]?.sourceKey ?? "");
      onLoad(next);
      setStatus(
        `${next.length} budget ${next.length === 1 ? "allocation is" : "allocations are"} ready to review.`,
      );
    } catch {
      setLoadError("That budget file is invalid. No budget changes were made.");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div {...stylex.props(styles.root)}>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        aria-label="Load saved budget"
        disabled={disabled || candidates.length > 0}
        {...stylex.props(styles.input)}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void loadFile(file);
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || candidates.length > 0}
        className={stylex.props(styles.action).className}
        aria-label="Import budget"
        onClick={() => inputRef.current?.click()}
      >
        Import budget
      </Button>
      {loadError ? (
        <p role="alert" {...stylex.props(styles.error)}>
          {loadError}
        </p>
      ) : null}
      {status ? (
        <p role="status" {...stylex.props(styles.status)}>
          {status}
        </p>
      ) : null}
      {candidates.length > 0 && activeCandidate ? (
        <Surface
          padding="md"
          aria-label="Imported budget allocations"
          data-imported-budget-allocations
        >
          <div {...stylex.props(styles.panel)}>
            <div {...stylex.props(styles.heading)}>
              <div>
                <h3 {...stylex.props(styles.title)}>Review saved budget</h3>
                <p {...stylex.props(styles.copy)}>
                  Resolve each destination, schedule and start date before adding it to this draft.
                </p>
              </div>
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setResolutions({});
                  setSelectedSourceKey("");
                  onDiscardRemaining();
                }}
              >
                Discard remaining
              </Button>
            </div>
            <SelectField
              label="Imported allocation"
              value={activeCandidate.sourceKey}
              options={candidates.map((candidate) => ({
                id: candidate.sourceKey,
                label: `${candidate.label} · ${amountLabel(candidate)}`,
              }))}
              onChange={setSelectedSourceKey}
            />
            <ol {...stylex.props(styles.list)}>
              {[activeCandidate].map((candidate) => {
                const resolution = resolutions[candidate.sourceKey] ?? initialResolution(candidate);
                const matchingTargets = targetChoices.filter(
                  (choice) =>
                    choice.kind === candidate.targetKind &&
                    !reservedTargetKeys.includes(`${choice.kind}:${choice.id}`),
                );
                const schedule = resolvedSchedule(resolution);
                const fixedCurrencyMismatch =
                  candidate.amount.kind === "fixed" &&
                  candidate.amount.amount.currency !== currency;
                const targetOptions = matchingTargets.map((choice) => ({
                  id: choice.id,
                  label: choice.label,
                }));
                if (candidate.targetKind === "budget-category")
                  targetOptions.push({ id: NEW_CATEGORY_VALUE, label: "New category" });
                const scheduleOptions = [
                  { id: "monthly", label: "Monthly" },
                  { id: "weekly", label: "Weekly" },
                  { id: "fortnightly", label: "Every two weeks" },
                  ...(incomeSourceChoices.length
                    ? [{ id: "per-paycheck", label: "Per paycheck" }]
                    : []),
                ];
                const invalidWithholding =
                  candidate.funding === "payroll-withheld" &&
                  candidate.targetKind !== "investment" &&
                  candidate.targetKind !== "reserve";
                const targetAvailable =
                  resolution.targetId === NEW_CATEGORY_VALUE ||
                  matchingTargets.some((choice) => choice.id === resolution.targetId);
                const addEnabled =
                  canAdd(candidate, resolution, currency, reservedTargetKeys) &&
                  targetAvailable &&
                  !invalidWithholding;
                return (
                  <li key={candidate.sourceKey} {...stylex.props(styles.candidate)}>
                    <div {...stylex.props(styles.candidateHeader)}>
                      <div>
                        <div {...stylex.props(styles.candidateLabel)}>{candidate.label}</div>
                        <p {...stylex.props(styles.detail)}>
                          {`${targetKindLabel(candidate.targetKind)} · ${candidate.cadenceHint === "per-paycheck" ? "Per paycheck suggested" : candidate.cadenceHint === "monthly" ? "Monthly suggested" : "Schedule to choose"}`}
                          {candidate.funding === "payroll-withheld"
                            ? " · Payroll withheld"
                            : " · Available cash"}
                        </p>
                      </div>
                      <span {...stylex.props(styles.amount)}>{amountLabel(candidate)}</span>
                    </div>
                    <div {...stylex.props(styles.fields)}>
                      <SelectField
                        label="Destination"
                        value={resolution.targetId}
                        options={targetOptions}
                        placeholder="Choose a destination"
                        onChange={(targetId) => updateResolution(candidate.sourceKey, { targetId })}
                      />
                      <SelectField
                        label="Schedule"
                        value={resolution.scheduleKind}
                        options={scheduleOptions}
                        placeholder="Choose a schedule"
                        onChange={(value) => {
                          if (
                            value === "monthly" ||
                            value === "weekly" ||
                            value === "fortnightly" ||
                            value === "per-paycheck"
                          )
                            updateResolution(candidate.sourceKey, {
                              scheduleKind: value,
                              monthlyDay: "",
                              anchorOn: "",
                              scheduleIncomeSourceId: "",
                            });
                        }}
                      />
                      {resolution.scheduleKind === "monthly" ? (
                        <Field label="Monthly day" hint="Choose a day from 1 to 28.">
                          <input
                            inputMode="numeric"
                            min={1}
                            max={28}
                            type="number"
                            value={resolution.monthlyDay}
                            onChange={(event) =>
                              updateResolution(candidate.sourceKey, {
                                monthlyDay: event.target.value,
                              })
                            }
                          />
                        </Field>
                      ) : null}
                      {resolution.scheduleKind === "weekly" ||
                      resolution.scheduleKind === "fortnightly" ? (
                        <CalendarDateField
                          label="Schedule anchor"
                          value={resolution.anchorOn}
                          required
                          onChange={(anchorOn) =>
                            updateResolution(candidate.sourceKey, { anchorOn })
                          }
                        />
                      ) : null}
                      {resolution.scheduleKind === "per-paycheck" ? (
                        <SelectField
                          label="Schedule income source"
                          value={resolution.scheduleIncomeSourceId}
                          options={incomeSourceChoices}
                          placeholder="Choose an income source"
                          required
                          onChange={(scheduleIncomeSourceId) =>
                            updateResolution(candidate.sourceKey, { scheduleIncomeSourceId })
                          }
                        />
                      ) : null}
                      {candidate.amount.kind === "percentage" ? (
                        <SelectField
                          label="Percentage income source"
                          value={resolution.percentageIncomeSourceId}
                          options={incomeSourceChoices}
                          placeholder="Choose an income source"
                          required
                          onChange={(percentageIncomeSourceId) =>
                            updateResolution(candidate.sourceKey, { percentageIncomeSourceId })
                          }
                        />
                      ) : null}
                      <CalendarDateField
                        label="Starts"
                        value={resolution.startsOn}
                        required
                        onChange={(startsOn) => updateResolution(candidate.sourceKey, { startsOn })}
                      />
                    </div>
                    {fixedCurrencyMismatch ? (
                      <p role="alert" {...stylex.props(styles.error)}>
                        This amount is in{" "}
                        {candidate.amount.kind === "fixed"
                          ? candidate.amount.amount.currency
                          : "another currency"}
                        ; the budget uses {currency}. This amount cannot be added to this budget. No
                        conversion is applied.
                      </p>
                    ) : null}
                    {candidate.targetKind !== "budget-category" && matchingTargets.length === 0 ? (
                      <p {...stylex.props(styles.detail)}>
                        No unused {targetKindLabel(candidate.targetKind)} destination is available.
                        Add one in its household settings before importing this allocation.
                      </p>
                    ) : null}
                    {invalidWithholding ? (
                      <p role="alert" {...stylex.props(styles.error)}>
                        Payroll withholding is only supported for reserve and investment
                        destinations.
                      </p>
                    ) : null}
                    <div {...stylex.props(styles.actions)}>
                      <Button
                        type="button"
                        disabled={!addEnabled}
                        onClick={() => {
                          const allocation = createAllocation(candidate, resolution, targetChoices);
                          if (!allocation || !addEnabled) return;
                          onAdd(candidate, allocation);
                          onResolve(candidate.sourceKey);
                          setSelectedSourceKey("");
                          setStatus(`${candidate.label} added to this budget draft.`);
                        }}
                      >
                        Add to budget
                      </Button>
                      {schedule === null ? (
                        <Text role="status">Choose the required schedule details.</Text>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            <p {...stylex.props(styles.status)}>
              {candidates.length} imported{" "}
              {candidates.length === 1 ? "allocation remains" : "allocations remain"}. Save stays
              disabled until each is added or discarded.
            </p>
          </div>
        </Surface>
      ) : null}
    </div>
  );
}
