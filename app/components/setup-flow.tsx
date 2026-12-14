"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  createSetupPayPeriodPreview,
  isSupportedHouseholdTimeZone,
  isCalendarDate,
  parseSetupDraft,
  mergePreparedSetup,
  type IncomeSourceDto,
  type PaymentSchedule,
  type SetupDraftDto,
  type SetupObligationDto,
  type SetupValue,
} from "../../packages/domain/src/index.ts";
import {
  parsePreparedIncomeCandidates,
  parsePreparedBudgetImport,
  type PreparedBudgetImportDraft,
} from "../../packages/domain/src/household-draft-preparation.ts";
import {
  parsePreparedReserveReviewDraft,
  type PreparedReserveReviewDraft,
} from "../../packages/domain/src/prepared-reserve-review.ts";
import {
  parsePreparedInvestmentRuleCandidates,
  type PreparedInvestmentRuleCandidate,
} from "../../packages/domain/src/prepared-investment-rule-candidates.ts";
import {
  Button,
  DecisionActions,
  Field,
  FieldGroup,
  SetupProgress,
  Surface,
  type SetupProgressStep,
} from "../../packages/ui";
import { CalendarDateField } from "../../packages/ui/date-picker";
import { SelectField } from "../../packages/ui/select";
import { MoneyField } from "../../packages/ui/money-field";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { formatPlanCalendarDate } from "../../packages/ui/plan-period-header";
import { s } from "./setup-flow.stylex";
import { SetupPlanPreview } from "./setup-plan-preview";

import type { ObservedBalanceCandidate } from "../../packages/domain/src/setup.ts";
import type { PayrollDeductionDto } from "../../packages/domain/src/setup.ts";
import type { CalendarDay } from "../../packages/domain/src/schedules.ts";
import type { MoneyDto } from "../../packages/domain/src/money.ts";

export interface SetupSaveResult {
  readonly revision: number;
  readonly draft?: SetupDraftDto;
}
export class SetupReviewSaveError extends Error {
  constructor(
    message: string,
    readonly savedSetup: SetupSaveResult,
  ) {
    super(message);
  }
}
export interface SetupFlowProps {
  readonly initialDraft: SetupDraftDto;
  readonly revision: number;
  readonly readOnly?: boolean;
  readonly mode?: "setup" | "edit";
  readonly accountCount?: number;
  readonly onSave: (draft: SetupDraftDto, expectedRevision: number) => Promise<SetupSaveResult>;
  readonly observedBalanceCandidates?: readonly ObservedBalanceCandidate[];
  readonly onAdoptObservedBalance?: (
    candidate: ObservedBalanceCandidate,
    expectedRevision: number,
    requestId: string,
  ) => Promise<SetupSaveResult>;
  readonly onComplete?: (persistedDraft: SetupDraftDto, persistedRevision: number) => Promise<void>;
  readonly onContinueToAccounts?: () => void;
  readonly onPreparedBudgetLoad?: (budget: PreparedBudgetImportDraft | null) => void;
  readonly onPreparedReserveLoad?: (reserve: PreparedReserveReviewDraft | null) => void;
  readonly onPreparedInvestmentRulesLoad?: (
    candidates: readonly PreparedInvestmentRuleCandidate[],
  ) => void;
}

type SaveState = "idle" | "saving" | "saved" | "error";
const unknown = { status: "not-entered" } as const;
const MAX_PREPARED_SETUP_BYTES = 256 * 1024;
const MAX_SETUP_INCOME_SOURCES = 100;
const INVALID_PREPARED_SETUP_MESSAGE =
  "That setup file is invalid. Your current draft is unchanged.";

class PreparedSetupImportError extends Error {}
type PreparedIncomeCandidate = ReturnType<typeof parsePreparedIncomeCandidates>[number];
type CandidateScheduleDraft = {
  kind: PaymentSchedule["kind"] | "";
  anchorOn: string;
  expectedOn: string;
  monthlyDay: string;
  firstMonthlyDay: string;
  secondMonthlyDay: string;
};
type PreparedIncomeReview = {
  candidate: PreparedIncomeCandidate;
  schedule: CandidateScheduleDraft;
};

export function SetupFlow({
  initialDraft,
  revision,
  readOnly = false,
  mode = "setup",
  accountCount,
  onSave,
  onComplete,
  onContinueToAccounts,
  onPreparedBudgetLoad,
  onPreparedReserveLoad,
  onPreparedInvestmentRulesLoad,
  observedBalanceCandidates = [],
  onAdoptObservedBalance,
}: SetupFlowProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [savedDraft, setSavedDraft] = useState(initialDraft);
  const [balanceSelection, setBalanceSelection] = useState("");
  const adoptionRequest = useRef<{ key: string; id: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(savedDraft);
  const selectedBalance = observedBalanceCandidates.find(
    (candidate) =>
      `${candidate.accountId}:${candidate.balanceKind}:${candidate.snapshotId}` ===
      balanceSelection,
  );
  const [savedRevision, setSavedRevision] = useState(revision);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [isLoadingPrepared, setIsLoadingPrepared] = useState(false);
  const [hasPreparedImport, setHasPreparedImport] = useState(false);
  const [preparedIncomeReviews, setPreparedIncomeReviews] = useState<
    readonly PreparedIncomeReview[]
  >([]);
  const [message, setMessage] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(() => (mode === "edit" ? 4 : 0));
  const activeHeading = useRef<HTMLHeadingElement>(null);
  const preparedSetupInput = useRef<HTMLInputElement>(null);
  const previousRevision = useRef(revision);
  useEffect(() => {
    activeHeading.current?.focus({ preventScroll: true });
  }, [activeStep]);
  useEffect(() => {
    if (previousRevision.current !== revision) {
      previousRevision.current = revision;
      setSaveState("error");
      setMessage("A newer saved setup is available. Reload and review it before saving.");
    }
  }, [initialDraft, revision]);

  const previewResult = useMemo(() => {
    try {
      return {
        preview: createSetupPayPeriodPreview(draft),
        error: null as string | null,
      };
    } catch (error) {
      return {
        preview: null,
        error: error instanceof Error ? error.message : "Check the information above.",
      };
    }
  }, [draft]);
  const preview = previewResult.preview;
  const incomes = draft.incomeSources.status === "not-entered" ? [] : draft.incomeSources.value;
  const obligations = draft.obligations.status === "not-entered" ? [] : draft.obligations.value;
  const isBusy = saveState === "saving" || isLoadingPrepared;
  const canComplete =
    !readOnly &&
    !isBusy &&
    (mode === "edit" || accountCount !== 0) &&
    preview?.status !== "incomplete" &&
    preview !== null &&
    !previewResult.error;
  const edit = (next: SetupDraftDto) => {
    if (!readOnly && !isBusy) {
      const evidenceChanged =
        JSON.stringify(next.availableFunds) !== JSON.stringify(draft.availableFunds) ||
        JSON.stringify(next.asOfOn) !== JSON.stringify(draft.asOfOn) ||
        JSON.stringify(next.baseCurrency) !== JSON.stringify(draft.baseCurrency) ||
        JSON.stringify(next.householdTimeZone) !== JSON.stringify(draft.householdTimeZone);
      if (evidenceChanged) {
        const { availableFundsEvidence: _source, ...manual } = next;
        setDraft(manual);
      } else setDraft(next);
      setSaveState("idle");
      setMessage(null);
    }
  };
  const adoptBalance = async () => {
    if (readOnly || isBusy || dirty || !selectedBalance || !onAdoptObservedBalance) return;
    const key = `${balanceSelection}:${savedRevision}`;
    if (adoptionRequest.current?.key !== key)
      adoptionRequest.current = { key, id: crypto.randomUUID() };
    setSaveState("saving");
    setMessage(null);
    try {
      const result = await onAdoptObservedBalance(
        selectedBalance,
        savedRevision,
        adoptionRequest.current.id,
      );
      if (!result.draft) throw new Error("Saved balance was not returned.");
      setDraft(result.draft);
      setSavedDraft(result.draft);
      setSavedRevision(result.revision);
      previousRevision.current = result.revision;
      adoptionRequest.current = null;
      setSaveState("saved");
      setMessage(
        mode === "edit"
          ? "Observed balance saved to draft. Review Changes preview and apply it to your plan."
          : "Observed balance saved to setup. Continue to First plan and complete setup to apply it to your plan.",
      );
    } catch {
      setSaveState("error");
      setMessage(
        "The saved balance could not be confirmed. Refresh setup to check the saved amount and latest account observation.",
      );
    }
  };
  const persist = async (): Promise<SetupSaveResult | null> => {
    if (readOnly || previewResult.error) return null;
    setSaveState("saving");
    setMessage(null);
    try {
      const result = await onSave(draft, savedRevision);
      const persisted = result.draft ?? draft;
      setDraft(persisted);
      setSavedDraft(persisted);
      setSavedRevision(result.revision);
      previousRevision.current = result.revision;
      setHasPreparedImport(false);
      setSaveState("saved");
      setMessage(mode === "edit" ? "Draft saved. No plan changes were applied." : "Setup saved.");
      return { ...result, draft: persisted };
    } catch (error) {
      if (error instanceof SetupReviewSaveError) {
        const persisted = error.savedSetup.draft ?? draft;
        setDraft(persisted);
        setSavedDraft(persisted);
        setSavedRevision(error.savedSetup.revision);
        previousRevision.current = error.savedSetup.revision;
      }
      setSaveState("error");
      setMessage(
        error instanceof SetupReviewSaveError
          ? error.message
          : isConflict(error)
            ? "Your saved setup changed elsewhere. Reload and review it before saving."
            : "Setup could not be saved. Your changes are still here to review.",
      );
      return null;
    }
  };
  const complete = async () => {
    if (!onComplete || !canComplete) return;
    const saved = await persist();
    if (!saved?.draft) return;
    setSaveState("saving");
    setMessage(null);
    try {
      await onComplete(saved.draft, saved.revision);
      setSaveState("saved");
      setMessage(mode === "edit" ? "Changes applied to the plan." : "Setup is complete.");
    } catch {
      setSaveState("error");
      setMessage("Setup was saved, but completion did not finish. Review it and try again.");
    }
  };
  const saveAndContinueToAccounts = async () => {
    if (!onContinueToAccounts || readOnly || isBusy || previewResult.error) return;
    const saved = await persist();
    if (saved?.draft) onContinueToAccounts();
  };
  const missing = preview?.missing ?? [];
  const steps: readonly SetupProgressStep[] = [
    "Household",
    "Pay",
    "Money today",
    "Commitments",
    mode === "edit" ? "Changes preview" : "First plan",
  ].map((label, index) => ({
    id: label,
    label,
    state:
      index === activeStep
        ? "current"
        : index < activeStep && !hasStepIssue(label, missing)
          ? "complete"
          : "upcoming",
  }));
  const selectStep = (stepId: string) => {
    const index = steps.findIndex((step) => step.id === stepId);
    if (index >= 0 && !isBusy) setActiveStep(index);
  };
  const loadPreparedSetup = async (file: File | undefined) => {
    if (!file || readOnly || isBusy) return;
    setIsLoadingPrepared(true);
    try {
      if (file.size > MAX_PREPARED_SETUP_BYTES)
        throw new PreparedSetupImportError("That file is larger than the 256 KiB limit.");
      const value: unknown = JSON.parse(await file.text());
      if (!isRecord(value) || value.version !== 1 || !isRecord(value.setupDraft))
        throw new PreparedSetupImportError(
          "Choose a version 1 prepared setup file with a setup draft.",
        );
      if (Object.hasOwn(value.setupDraft, "availableFundsEvidence"))
        throw new PreparedSetupImportError(
          "Prepared setup files cannot establish an observed account balance.",
        );
      const incomeCandidates = Object.hasOwn(value, "incomeCandidates")
        ? parsePreparedIncomeCandidates(value.incomeCandidates)
        : [];
      const preparedDraft = parseSetupDraft(value.setupDraft);
      const budget =
        onPreparedBudgetLoad &&
        (Object.hasOwn(value, "strategyDraft") || Object.hasOwn(value, "budgetCandidates"))
          ? parsePreparedBudgetImport(value)
          : null;
      const hasBudget = Boolean(budget && (budget.allocations.length || budget.candidates.length));
      const reserve =
        value.reserveDraft === undefined || value.reserveDraft === null
          ? null
          : parsePreparedReserveReviewDraft(value.reserveDraft);
      const investmentRules = Object.hasOwn(value, "investmentRuleCandidates")
        ? parsePreparedInvestmentRuleCandidates(value.investmentRuleCandidates)
        : null;
      const reviews = incomeCandidates.map((candidate) => ({
        candidate,
        schedule: blankCandidateSchedule(candidate.scheduleKindHint),
      }));
      // Finish the complete merge before changing any preview or review section.
      edit(mergePreparedSetup(draft, preparedDraft));
      if (Object.hasOwn(value, "strategyDraft") || Object.hasOwn(value, "budgetCandidates"))
        onPreparedBudgetLoad?.(hasBudget ? budget : null);
      if (Object.hasOwn(value, "reserveDraft")) onPreparedReserveLoad?.(reserve);
      if (investmentRules !== null) onPreparedInvestmentRulesLoad?.(investmentRules);
      setPreparedIncomeReviews(reviews);
      setHasPreparedImport(true);
      setActiveStep(reviews.length > 0 ? 1 : 4);
      setMessage(
        investmentRules?.length
          ? "Setup loaded into preview. Save setup to keep your reviews, then review the imported conditions in Investments."
          : reserve
            ? "Setup loaded into preview. Save setup to keep your budget and reserve reviews, then finish them on Plan."
            : reviews.length > 0
              ? hasBudget
                ? accountCount === 0
                  ? "Setup loaded into preview. Continue to accounts to save it, then return to review your budget."
                  : "Setup loaded into preview. Review income schedules, then apply setup to review your budget."
                : "Setup loaded into preview. Review income schedules before adding them. Other prepared items were not imported."
              : hasBudget
                ? accountCount === 0
                  ? "Setup loaded into preview. Continue to accounts to save it, then return to review your budget."
                  : "Setup loaded into preview. Apply setup to review your budget allocations."
                : "Setup loaded into preview. Other prepared items were not imported.",
      );
    } catch (error) {
      setSaveState("error");
      setMessage(
        error instanceof PreparedSetupImportError ? error.message : INVALID_PREPARED_SETUP_MESSAGE,
      );
    } finally {
      if (preparedSetupInput.current) preparedSetupInput.current.value = "";
      setIsLoadingPrepared(false);
    }
  };
  const updatePreparedSchedule = (sourceRow: number, schedule: CandidateScheduleDraft) => {
    setPreparedIncomeReviews((current) =>
      current.map((review) =>
        review.candidate.sourceRow === sourceRow ? { ...review, schedule } : review,
      ),
    );
  };
  const removePreparedIncome = (sourceRow: number) => {
    setPreparedIncomeReviews((current) =>
      current.filter((review) => review.candidate.sourceRow !== sourceRow),
    );
  };
  const addPreparedIncome = (review: PreparedIncomeReview) => {
    const schedule = completeCandidateSchedule(review.schedule);
    if (
      !schedule ||
      readOnly ||
      isBusy ||
      incomes.length >= MAX_SETUP_INCOME_SOURCES ||
      draft.baseCurrency.status === "not-entered" ||
      review.candidate.grossPay.status === "not-entered" ||
      review.candidate.grossPay.value.currency !== draft.baseCurrency.value
    )
      return;
    const income: IncomeSourceDto = {
      id: `income-${crypto.randomUUID()}`,
      label: review.candidate.label,
      schedule,
      pay: {
        mode: "gross",
        grossPay: review.candidate.grossPay,
        payrollDeductions: unknown,
      },
    };
    edit({
      ...draft,
      incomeSources: withArray(draft.incomeSources, [...incomes, income]),
    });
    removePreparedIncome(review.candidate.sourceRow);
    setMessage("Income added to setup. Save setup to keep it.");
  };

  return (
    <div {...stylex.props(s.root)}>
      <header {...stylex.props(s.header)}>
        <div {...stylex.props(s.headerTop)}>
          <h1 {...stylex.props(s.title)}>
            {mode === "edit" ? "Edit plan basics" : "Household setup"}
          </h1>
          {!readOnly ? (
            <>
              <input
                ref={preparedSetupInput}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => void loadPreparedSetup(event.currentTarget.files?.[0])}
              />
              <Button
                type="button"
                variant="quiet"
                size="compact"
                disabled={isBusy}
                onClick={() => preparedSetupInput.current?.click()}
              >
                Load saved setup
              </Button>
            </>
          ) : null}
        </div>
        {mode === "edit" ? (
          <p {...stylex.props(s.lead)}>Changes stay in this preview until you apply them.</p>
        ) : null}
      </header>
      <SetupProgress
        steps={steps}
        label={mode === "edit" ? "Plan basics sections" : undefined}
        onSelectStep={mode === "edit" ? selectStep : undefined}
        disabled={isBusy}
      />
      {readOnly ? (
        <div {...stylex.props(s.notice)}>
          {mode === "edit"
            ? "You can review these plan basics, but an owner or editor can make changes."
            : "You can review this setup, but an owner or editor can make changes."}
        </div>
      ) : null}
      <form
        {...stylex.props(s.form, activeStep === 4 ? s.formPreview : null)}
        onSubmit={(event) => {
          event.preventDefault();
          if (mode === "setup" && !hasPreparedImport) void persist();
        }}
      >
        {activeStep === 0 ? (
          <section {...stylex.props(s.step)}>
            <h2 ref={activeHeading} tabIndex={-1} {...stylex.props(s.stepHeading)}>
              Household
            </h2>
            <FieldGroup
              legend="Your planning basics"
              description="These settings keep dates and money consistent across your household."
            >
              <div {...stylex.props(s.grid)}>
                <TextValueField
                  label="Base currency"
                  value={draft.baseCurrency}
                  disabled={readOnly}
                  onChange={(value) => edit({ ...draft, baseCurrency: textValue(value) })}
                />
                <div>
                  <TextValueField
                    label="Household time zone"
                    value={draft.householdTimeZone}
                    disabled={readOnly}
                    hint="Example: America/Detroit"
                    error={
                      draft.householdTimeZone.status !== "not-entered" &&
                      !isSupportedHouseholdTimeZone(draft.householdTimeZone.value)
                        ? "Enter a valid time zone."
                        : undefined
                    }
                    onChange={(value) => edit({ ...draft, householdTimeZone: textValue(value) })}
                  />
                  <Button
                    type="button"
                    variant="quiet"
                    disabled={readOnly || isBusy}
                    onClick={() =>
                      edit({
                        ...draft,
                        householdTimeZone: textValue(
                          Intl.DateTimeFormat().resolvedOptions().timeZone,
                        ),
                      })
                    }
                  >
                    Use device time zone
                  </Button>
                </div>
              </div>
            </FieldGroup>
          </section>
        ) : null}
        {activeStep === 1 ? (
          <section {...stylex.props(s.step)}>
            <h2 ref={activeHeading} tabIndex={-1} {...stylex.props(s.stepHeading)}>
              Pay
            </h2>
            <FieldGroup legend="Expected paydays">
              <div {...stylex.props(s.single)}>
                {preparedIncomeReviews.map((review) => (
                  <IncomeCandidateReview
                    key={review.candidate.sourceRow}
                    review={review}
                    baseCurrency={draft.baseCurrency}
                    canAdd={incomes.length < MAX_SETUP_INCOME_SOURCES}
                    disabled={readOnly || isBusy}
                    onScheduleChange={(schedule) =>
                      updatePreparedSchedule(review.candidate.sourceRow, schedule)
                    }
                    onRemove={() => removePreparedIncome(review.candidate.sourceRow)}
                    onAdd={() => addPreparedIncome(review)}
                  />
                ))}
                {draft.incomeSources.status === "not-entered" &&
                preparedIncomeReviews.length === 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={readOnly || isBusy}
                    onClick={() =>
                      edit({
                        ...draft,
                        incomeSources: {
                          status: "known",
                          value: [blankIncome()],
                        },
                      })
                    }
                  >
                    Add an income source
                  </Button>
                ) : (
                  incomes.map((income, index) => (
                    <IncomeEditor
                      key={income.id || index}
                      income={income}
                      currency={enteredText(draft.baseCurrency)}
                      disabled={readOnly}
                      onChange={(next) =>
                        edit({
                          ...draft,
                          incomeSources: withArray(
                            draft.incomeSources,
                            replace(incomes, index, next),
                          ),
                        })
                      }
                      onRemove={() =>
                        edit({
                          ...draft,
                          incomeSources: withArray(
                            draft.incomeSources,
                            incomes.filter((_, item) => item !== index),
                          ),
                        })
                      }
                    />
                  ))
                )}
                {draft.incomeSources.status !== "not-entered" &&
                preparedIncomeReviews.length === 0 ? (
                  <Button
                    type="button"
                    variant="quiet"
                    disabled={readOnly || isBusy || incomes.length >= MAX_SETUP_INCOME_SOURCES}
                    onClick={() =>
                      edit({
                        ...draft,
                        incomeSources: withArray(draft.incomeSources, [...incomes, blankIncome()]),
                      })
                    }
                  >
                    {incomes.length > 0 ? "Add another income source" : "Add an income source"}
                  </Button>
                ) : null}
              </div>
            </FieldGroup>
          </section>
        ) : null}
        {activeStep === 2 ? (
          <section {...stylex.props(s.step)}>
            <h2 ref={activeHeading} tabIndex={-1} {...stylex.props(s.stepHeading)}>
              Money today
            </h2>
            {!readOnly && onAdoptObservedBalance && observedBalanceCandidates.length > 0 ? (
              <FieldGroup
                legend="Use a connected account"
                description="Choose the account that funds this plan. This replaces available funds with one observed balance; it does not add accounts together."
              >
                <SelectField
                  label="Observed account balance"
                  value={balanceSelection}
                  disabled={isBusy}
                  options={observedBalanceCandidates.map((candidate) => ({
                    id: `${candidate.accountId}:${candidate.balanceKind}:${candidate.snapshotId}`,
                    label: `${candidate.accountName} · ${candidate.balanceKind === "available-balance" ? "Available balance" : "Account balance"} · ${formatMoneyValue({ currency: candidate.currency, minor: candidate.amountMinor })}`,
                  }))}
                  onChange={setBalanceSelection}
                />
                {selectedBalance ? (
                  <p>
                    Observed{" "}
                    <time dateTime={selectedBalance.observedAt}>
                      {new Date(selectedBalance.observedAt).toLocaleString()}
                    </time>
                  </p>
                ) : null}
                {dirty ? <p>Save your setup changes before using an observed balance.</p> : null}
                <Button
                  variant="secondary"
                  disabled={isBusy || dirty || !selectedBalance}
                  onClick={() => void adoptBalance()}
                >
                  Use observed balance
                </Button>
              </FieldGroup>
            ) : null}
            {draft.availableFundsEvidence ? (
              <p role="status">
                Saved from a connected account ·{" "}
                {draft.availableFundsEvidence.balanceKind === "available-balance"
                  ? "Available balance"
                  : "Account balance"}{" "}
                · observed{" "}
                <time dateTime={draft.availableFundsEvidence.observedAt}>
                  {new Date(draft.availableFundsEvidence.observedAt).toLocaleString()}
                </time>
                . Later syncs do not change this saved amount.
              </p>
            ) : null}
            <FieldGroup
              legend="Available now"
              description="Use a reconciled manual balance or an imported balance. An opening balance is not income."
            >
              <div {...stylex.props(s.grid)}>
                <TextValueField
                  label="As-of date"
                  value={draft.asOfOn}
                  type="date"
                  disabled={readOnly}
                  onChange={(value) => edit({ ...draft, asOfOn: textValue(value) })}
                />
                <MoneyValueField
                  label="Available funds"
                  value={draft.availableFunds}
                  currency={enteredText(draft.baseCurrency)}
                  disabled={readOnly}
                  onChange={(value) => edit({ ...draft, availableFunds: value })}
                />
              </div>
            </FieldGroup>
          </section>
        ) : null}
        {activeStep === 3 ? (
          <section {...stylex.props(s.step)}>
            <h2 ref={activeHeading} tabIndex={-1} {...stylex.props(s.stepHeading)}>
              Commitments
            </h2>
            <FieldGroup
              legend="Protect what is due"
              description="Add bills, debt minimums, and other commitments. If there are none, confirm that explicitly."
              state={
                missing.some((item) => item.startsWith("overdue-obligation"))
                  ? "invalid"
                  : "default"
              }
              message={
                missing.some((item) => item.startsWith("overdue-obligation"))
                  ? "An overdue commitment needs reconciliation before this plan can be trusted."
                  : undefined
              }
            >
              <div {...stylex.props(s.single)}>
                {draft.obligations.status === "not-entered" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={readOnly}
                    onClick={() =>
                      edit({
                        ...draft,
                        obligations: { status: "known", value: [] },
                      })
                    }
                  >
                    Add commitments
                  </Button>
                ) : (
                  obligations.map((obligation, index) => (
                    <ObligationEditor
                      key={obligation.id || index}
                      obligation={obligation}
                      currency={enteredText(draft.baseCurrency)}
                      disabled={readOnly}
                      onChange={(next) =>
                        edit({
                          ...draft,
                          obligations: withArray(
                            draft.obligations,
                            replace(obligations, index, next),
                          ),
                        })
                      }
                      onRemove={() =>
                        edit({
                          ...draft,
                          obligations: withArray(
                            draft.obligations,
                            obligations.filter((_, item) => item !== index),
                          ),
                        })
                      }
                    />
                  ))
                )}
                <div {...stylex.props(s.row)}>
                  <Button
                    type="button"
                    variant="quiet"
                    disabled={readOnly || draft.obligations.status === "not-entered"}
                    onClick={() =>
                      edit({
                        ...draft,
                        obligations: withArray(draft.obligations, [
                          ...obligations,
                          blankObligation(),
                        ]),
                      })
                    }
                  >
                    Add commitment
                  </Button>
                  <label {...stylex.props(s.check)}>
                    <input
                      type="checkbox"
                      checked={draft.emptyObligationsAcknowledged}
                      disabled={readOnly || draft.obligations.status === "not-entered"}
                      onChange={(event) =>
                        edit({
                          ...draft,
                          emptyObligationsAcknowledged: event.target.checked,
                        })
                      }
                    />
                    I have no commitments to add right now
                  </label>
                </div>
              </div>
            </FieldGroup>
          </section>
        ) : null}
        {activeStep === 4 ? (
          <section {...stylex.props(s.step)}>
            <h2 ref={activeHeading} tabIndex={-1} {...stylex.props(s.stepHeading)}>
              {mode === "edit" ? "Changes preview" : "First plan"}
            </h2>
            {preview ? (
              <SetupPlanPreview preview={preview} context={mode} />
            ) : (
              <p {...stylex.props(s.error)}>{previewResult.error}</p>
            )}
            {missing.length > 0 ? (
              <div {...stylex.props(s.notice)}>
                Still needed: {missing.map(missingLabel).join(", ")}.
              </div>
            ) : null}
          </section>
        ) : null}
        {activeStep < 4 ? <SetupPreview preview={preview} /> : null}
        <DecisionActions
          {...stylex.props(s.actions)}
          aria-live="polite"
          state={
            readOnly
              ? "readonly"
              : saveState === "saving"
                ? "loading"
                : previewResult.error
                  ? "invalid"
                  : "ready"
          }
          message={
            message ??
            (previewResult.error
              ? previewResult.error
              : preview?.status === "incomplete"
                ? "Safe to spend stays withheld until the missing information is entered."
                : preview?.status === "estimated"
                  ? "This plan uses an estimate. Review it before relying on it."
                  : mode === "edit" && activeStep === 4
                    ? "Review the plan basics preview. Apply changes when you are ready."
                    : activeStep === 4
                      ? mode === "setup" && accountCount === 0
                        ? "Review the plan, then save setup and add an account."
                        : "Review the plan, then complete setup."
                      : "Review the period preview before continuing.")
          }
          secondary={
            activeStep > 0 ? (
              <div {...stylex.props(s.secondaryActions)}>
                <Button
                  type="button"
                  variant="quiet"
                  disabled={isBusy}
                  onClick={() => setActiveStep(activeStep - 1)}
                >
                  Back
                </Button>
                {activeStep === 4 ? (
                  mode === "edit" ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={
                        readOnly ||
                        isBusy ||
                        (!dirty && !hasPreparedImport) ||
                        Boolean(previewResult.error)
                      }
                      onClick={() => void persist()}
                    >
                      {isBusy ? "Saving…" : "Save draft"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={readOnly || isBusy || Boolean(previewResult.error)}
                      onClick={() => void persist()}
                    >
                      {isBusy ? "Saving…" : "Save setup"}
                    </Button>
                  )
                ) : null}
              </div>
            ) : undefined
          }
          primary={
            activeStep < 4 ? (
              <Button
                type="button"
                disabled={isBusy}
                onClick={async () => {
                  if (mode === "edit" || readOnly || hasPreparedImport || (await persist()))
                    setActiveStep(activeStep + 1);
                }}
              >
                Continue
              </Button>
            ) : mode === "setup" && accountCount === 0 && onContinueToAccounts ? (
              <Button
                type="button"
                disabled={readOnly || isBusy || Boolean(previewResult.error)}
                onClick={() => void saveAndContinueToAccounts()}
              >
                {isBusy ? "Saving…" : "Save & continue to Accounts"}
              </Button>
            ) : onComplete ? (
              <Button type="button" disabled={!canComplete} onClick={() => void complete()}>
                {mode === "edit" ? "Apply changes to plan" : "Complete setup"}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={readOnly || isBusy || Boolean(previewResult.error)}
                onClick={() => void persist()}
              >
                {isBusy ? "Saving…" : mode === "edit" ? "Apply changes to plan" : "Save setup"}
              </Button>
            )
          }
        />
      </form>
    </div>
  );
}

function SetupPreview({
  preview,
}: {
  preview: ReturnType<typeof createSetupPayPeriodPreview> | null;
}) {
  const period = preview?.period;
  const range = period
    ? [formatPlanCalendarDate(period.startsOn), formatPlanCalendarDate(period.endsOn)]
        .filter(Boolean)
        .join(" – ")
    : "Not yet known";
  return (
    <Surface padding="md" tone="subtle" {...stylex.props(s.preview)}>
      <h2 {...stylex.props(s.previewTitle)}>Your next pay period</h2>
      <p {...stylex.props(s.previewDate)}>{range}</p>
      <p {...stylex.props(s.previewMeta)}>
        {preview?.nextExpectedPaydayOn
          ? `Next payday · ${formatPlanCalendarDate(preview.nextExpectedPaydayOn)}`
          : "Add an income schedule to set a planning horizon."}
      </p>
      <dl {...stylex.props(s.previewRows)}>
        <div {...stylex.props(s.previewRow)}>
          <dt {...stylex.props(s.previewLabel)}>Safe to spend</dt>
          <dd
            {...stylex.props(
              s.previewSafeAmount,
              preview?.safeToSpend ? null : s.previewSafeUnknown,
            )}
          >
            {preview?.safeToSpend ? (
              <>
                <span {...stylex.props(s.previewCurrency)}>{preview.safeToSpend.currency}</span>{" "}
                <span>
                  {formatMoneyValue(preview.safeToSpend).replace(
                    `${preview.safeToSpend.currency} `,
                    "",
                  )}
                </span>
              </>
            ) : (
              "Withheld"
            )}
          </dd>
        </div>
        <div {...stylex.props(s.previewReservedRow)}>
          <dt {...stylex.props(s.previewLabel)}>Bills reserved</dt>
          <dd {...stylex.props(s.previewReservedAmount)}>
            {preview?.reserved ? formatMoneyValue(preview.reserved) : "Not yet known"}
          </dd>
        </div>
      </dl>
      {preview?.status === "estimated" ? (
        <p {...stylex.props(s.previewMeta)}>Estimate until missing details are confirmed.</p>
      ) : preview?.status === "incomplete" ? (
        <p {...stylex.props(s.previewMeta)}>
          Safe to spend stays withheld until required details are entered.
        </p>
      ) : null}
    </Surface>
  );
}

function TextValueField({
  label,
  value,
  onChange,
  disabled,
  type = "text",
  hint,
  error,
}: {
  label: string;
  value: SetupValue<string>;
  onChange(value: string): void;
  disabled: boolean;
  type?: "text" | "date";
  hint?: string;
  error?: string;
}) {
  if (type === "date")
    return (
      <CalendarDateField
        label={label}
        value={enteredText(value)}
        disabled={disabled}
        required
        onChange={onChange}
      />
    );
  return (
    <Field label={label} required hint={hint} error={error}>
      <input
        type={type}
        value={enteredText(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
function MoneyValueField({
  label,
  value,
  currency,
  onChange,
  disabled,
}: {
  label: string;
  value: SetupValue<{ currency: string; minor: string }>;
  currency: string;
  onChange(value: SetupValue<{ currency: string; minor: string }>): void;
  disabled: boolean;
}) {
  return (
    <MoneyField
      label={label}
      currency={currency}
      minor={value.status === "not-entered" ? null : value.value.minor}
      disabled={disabled}
      onChange={(minor) =>
        onChange(
          minor === null
            ? unknown
            : {
                status: value.status === "estimated" ? "estimated" : "known",
                value: { currency, minor },
              },
        )
      }
    />
  );
}
function IncomeCandidateReview({
  review,
  baseCurrency,
  canAdd,
  disabled,
  onScheduleChange,
  onRemove,
  onAdd,
}: {
  review: PreparedIncomeReview;
  baseCurrency: SetupValue<string>;
  canAdd: boolean;
  disabled: boolean;
  onScheduleChange(schedule: CandidateScheduleDraft): void;
  onRemove(): void;
  onAdd(): void;
}) {
  const { candidate, schedule } = review;
  const readySchedule = completeCandidateSchedule(schedule);
  const grossText =
    candidate.grossPay.status === "not-entered"
      ? "Gross pay not provided"
      : `${candidate.grossPay.status === "estimated" ? "Estimated" : "Known"} gross per paycheck · ${formatMoneyValue(candidate.grossPay.value)}`;
  const currencyMatches =
    baseCurrency.status !== "not-entered" &&
    candidate.grossPay.status !== "not-entered" &&
    candidate.grossPay.value.currency === baseCurrency.value;
  const changeScheduleKind = (value: string) => {
    const kind = preparedScheduleKind(value);
    if (!kind) return;
    onScheduleChange({
      kind,
      anchorOn: "",
      expectedOn: "",
      monthlyDay: "",
      firstMonthlyDay: "",
      secondMonthlyDay: "",
    });
  };
  return (
    <div {...stylex.props(s.candidateReview)}>
      <div {...stylex.props(s.row)}>
        <div>
          <p {...stylex.props(s.smallTitle)}>{candidate.label || "Income source"}</p>
          <p {...stylex.props(s.candidateGross)}>{grossText}</p>
        </div>
        <Button type="button" variant="quiet" size="compact" disabled={disabled} onClick={onRemove}>
          Remove
        </Button>
      </div>
      <div {...stylex.props(s.grid)}>
        <SelectField
          label="Frequency"
          value={schedule.kind}
          disabled={disabled}
          required
          placeholder="Choose pay frequency"
          onChange={changeScheduleKind}
          options={[
            { id: "weekly", label: "Weekly" },
            { id: "fortnightly", label: "Every two weeks" },
            { id: "semimonthly", label: "Twice monthly" },
            { id: "monthly", label: "Monthly" },
            { id: "irregular", label: "Irregular" },
          ]}
        />
        {schedule.kind === "weekly" || schedule.kind === "fortnightly" ? (
          <CalendarDateField
            label="Next known payday"
            value={schedule.anchorOn}
            disabled={disabled}
            required
            onChange={(anchorOn) => onScheduleChange({ ...schedule, anchorOn })}
          />
        ) : null}
        {schedule.kind === "irregular" ? (
          <CalendarDateField
            label="Next expected payday"
            value={schedule.expectedOn}
            disabled={disabled}
            required
            onChange={(expectedOn) => onScheduleChange({ ...schedule, expectedOn })}
          />
        ) : null}
        {schedule.kind === "monthly" ? (
          <CandidateDayField
            label="Monthly day"
            value={schedule.monthlyDay}
            disabled={disabled}
            onChange={(monthlyDay) => onScheduleChange({ ...schedule, monthlyDay })}
          />
        ) : null}
        {schedule.kind === "semimonthly" ? (
          <>
            <CandidateDayField
              label="First monthly day"
              value={schedule.firstMonthlyDay}
              disabled={disabled}
              onChange={(firstMonthlyDay) => onScheduleChange({ ...schedule, firstMonthlyDay })}
            />
            <CandidateDayField
              label="Second monthly day"
              value={schedule.secondMonthlyDay}
              disabled={disabled}
              onChange={(secondMonthlyDay) => onScheduleChange({ ...schedule, secondMonthlyDay })}
            />
          </>
        ) : null}
      </div>
      <div {...stylex.props(s.row)}>
        <p {...stylex.props(s.candidateHint)}>
          {!canAdd
            ? `This setup already has ${MAX_SETUP_INCOME_SOURCES} income sources. Remove one before adding another.`
            : !currencyMatches
              ? `Set the household currency to ${candidate.grossPay.status === "not-entered" ? "the source currency" : candidate.grossPay.value.currency} before adding; no currency conversion is applied.`
              : "Enter the actual schedule details before adding this income."}
        </p>
        <Button
          type="button"
          variant="secondary"
          disabled={disabled || !canAdd || !readySchedule || !currencyMatches}
          onClick={onAdd}
        >
          Add to setup
        </Button>
      </div>
    </div>
  );
}
function CandidateDayField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  return (
    <SelectField
      label={label}
      value={value}
      disabled={disabled}
      required
      placeholder="Choose a day"
      onChange={onChange}
      options={[
        ...Array.from({ length: 28 }, (_, index) => ({
          id: String(index + 1),
          label: `Day ${index + 1}`,
        })),
        { id: "last", label: "Last calendar day" },
      ]}
    />
  );
}
function IncomeEditor({
  income,
  currency,
  disabled,
  onChange,
  onRemove,
}: {
  income: IncomeSourceDto;
  currency: string;
  disabled: boolean;
  onChange(value: IncomeSourceDto): void;
  onRemove(): void;
}) {
  const grossPay = income.pay.mode === "gross" ? income.pay : null;
  const takeHome = income.pay.mode === "net" ? income.pay.takeHome : income.pay.grossPay;
  const deductionAggregate = grossPay
    ? aggregatePayrollDeductions(grossPay.payrollDeductions, currency)
    : null;
  return (
    <div {...stylex.props(s.income)}>
      <div {...stylex.props(s.row)}>
        <p {...stylex.props(s.smallTitle)}>Income source</p>
        <Button type="button" variant="quiet" size="compact" disabled={disabled} onClick={onRemove}>
          Remove
        </Button>
      </div>
      <div {...stylex.props(s.grid)}>
        <TextValueField
          label="Name"
          value={{ status: "known", value: income.label }}
          disabled={disabled}
          onChange={(label) => onChange({ ...income, label })}
        />
        <MoneyValueField
          label={income.pay.mode === "net" ? "Take-home amount" : "Gross amount"}
          value={takeHome}
          currency={currency}
          disabled={disabled}
          onChange={(amount) =>
            onChange({
              ...income,
              pay:
                income.pay.mode === "net"
                  ? { mode: "net", takeHome: amount }
                  : { ...income.pay, grossPay: amount },
            })
          }
        />
        {income.pay.mode === "gross" && income.pay.grossPay.status === "estimated" ? (
          <p role="status" {...stylex.props(s.candidateHint)}>
            Gross pay remains an estimate.
          </p>
        ) : null}
      </div>
      {grossPay && deductionAggregate ? (
        <div {...stylex.props(s.candidateDeductions)}>
          <MoneyValueField
            label="Payroll deductions per paycheck"
            value={deductionAggregate.value}
            currency={currency}
            disabled={disabled || !deductionAggregate.currencyMatches}
            onChange={(total) =>
              onChange({
                ...income,
                pay: {
                  ...grossPay,
                  payrollDeductions: deductionsFromAggregate(total),
                },
              })
            }
          />
          <p {...stylex.props(s.candidateHint)}>
            {deductionAggregate.currencyMatches
              ? deductionAggregate.hasNegative
                ? "Existing deductions include a negative amount. Entering a nonnegative total replaces those rows."
                : grossPay.payrollDeductions.status !== "not-entered" &&
                    grossPay.payrollDeductions.value.length > 0
                  ? "Enter the total per paycheck. Editing replaces existing deduction rows with one total."
                  : "Enter the total per paycheck. Use zero when there are no payroll deductions."
              : "Existing deduction rows use different currencies and cannot be totalled here."}
          </p>
        </div>
      ) : null}
      <ScheduleEditor
        schedule={income.schedule}
        disabled={disabled}
        onChange={(schedule) => onChange({ ...income, schedule })}
      />
    </div>
  );
}
function aggregatePayrollDeductions(
  deductions: SetupValue<readonly PayrollDeductionDto[]>,
  currency: string,
): { value: SetupValue<MoneyDto>; currencyMatches: boolean; hasNegative: boolean } {
  if (deductions.status === "not-entered")
    return { value: unknown, currencyMatches: true, hasNegative: false };
  if (deductions.value.some((item) => item.amount.currency !== currency))
    return { value: unknown, currencyMatches: false, hasNegative: false };
  const hasNegative = deductions.value.some((item) => BigInt(item.amount.minor) < 0n);
  if (hasNegative) return { value: unknown, currencyMatches: true, hasNegative: true };
  const minor = deductions.value.reduce((total, item) => total + BigInt(item.amount.minor), 0n);
  return {
    value: { status: deductions.status, value: { currency, minor: minor.toString() } },
    currencyMatches: true,
    hasNegative: false,
  };
}
function deductionsFromAggregate(
  total: SetupValue<MoneyDto>,
): SetupValue<readonly PayrollDeductionDto[]> {
  return total.status === "not-entered"
    ? unknown
    : {
        status: total.status,
        value: [{ id: "payroll-deductions-total", amount: total.value }],
      };
}
function ObligationEditor({
  obligation,
  currency,
  disabled,
  onChange,
  onRemove,
}: {
  obligation: SetupObligationDto;
  currency: string;
  disabled: boolean;
  onChange(value: SetupObligationDto): void;
  onRemove(): void;
}) {
  return (
    <div {...stylex.props(s.income)}>
      <div {...stylex.props(s.row)}>
        <p {...stylex.props(s.smallTitle)}>Commitment</p>
        <Button type="button" variant="quiet" size="compact" disabled={disabled} onClick={onRemove}>
          Remove
        </Button>
      </div>
      <div {...stylex.props(s.grid)}>
        <TextValueField
          label="Name"
          value={{ status: "known", value: obligation.label }}
          disabled={disabled}
          onChange={(label) => onChange({ ...obligation, label })}
        />
        <MoneyValueField
          label="Amount"
          value={obligation.amount}
          currency={currency}
          disabled={disabled}
          onChange={(amount) => onChange({ ...obligation, amount })}
        />
        <TextValueField
          label="Next unpaid due date"
          value={{ status: "known", value: obligation.nextDueOn }}
          type="date"
          disabled={disabled}
          onChange={(nextDueOn) => onChange({ ...obligation, nextDueOn })}
        />
        <label {...stylex.props(s.check)}>
          <input
            type="checkbox"
            checked={obligation.essential}
            disabled={disabled}
            onChange={(event) => onChange({ ...obligation, essential: event.target.checked })}
          />
          Essential commitment
        </label>
      </div>
      <ScheduleEditor
        schedule={obligation.schedule}
        disabled={disabled}
        onChange={(schedule) => onChange({ ...obligation, schedule })}
      />
    </div>
  );
}
function ScheduleEditor({
  schedule,
  disabled,
  onChange,
}: {
  schedule: PaymentSchedule;
  disabled: boolean;
  onChange(schedule: PaymentSchedule): void;
}) {
  const kind = schedule.kind;
  const anchor = kind === "weekly" || kind === "fortnightly" ? schedule.anchorOn : "";
  return (
    <div {...stylex.props(s.grid)}>
      <SelectField
        label="Frequency"
        value={kind}
        disabled={disabled}
        onChange={(value) => onChange(newSchedule(value, anchor))}
        options={[
          { id: "weekly", label: "Weekly" },
          { id: "fortnightly", label: "Every two weeks" },
          { id: "semimonthly", label: "Twice monthly" },
          { id: "monthly", label: "Monthly" },
          { id: "irregular", label: "Irregular" },
        ]}
      />

      {kind === "weekly" || kind === "fortnightly" ? (
        <TextValueField
          label="Next known date"
          value={{ status: "known", value: schedule.anchorOn }}
          type="date"
          disabled={disabled}
          onChange={(anchorOn) => onChange({ ...schedule, anchorOn })}
        />
      ) : null}
      {kind === "irregular" ? (
        <TextValueField
          label="Next expected date"
          value={{ status: "known", value: schedule.expectedOn[0] ?? "" }}
          type="date"
          disabled={disabled}
          onChange={(date) => onChange({ kind: "irregular", expectedOn: date ? [date] : [] })}
        />
      ) : null}
      {kind === "monthly" ? (
        <CalendarDayField
          label="Monthly day"
          day={schedule.day}
          disabled={disabled}
          onChange={(day) => onChange({ kind: "monthly", day })}
        />
      ) : null}
      {kind === "semimonthly" ? (
        <>
          <CalendarDayField
            label="First monthly day"
            day={schedule.firstDay}
            disabled={disabled}
            onChange={(firstDay) => onChange({ ...schedule, firstDay })}
          />
          <CalendarDayField
            label="Second monthly day"
            day={schedule.secondDay}
            disabled={disabled}
            onChange={(secondDay) => onChange({ ...schedule, secondDay })}
          />
        </>
      ) : null}
    </div>
  );
}
function CalendarDayField({
  label,
  day,
  disabled,
  onChange,
}: {
  label: string;
  day: { policy: "exact-day"; day: number } | { policy: "last-day" };
  disabled: boolean;
  onChange(day: { policy: "exact-day"; day: number } | { policy: "last-day" }): void;
}) {
  const value = day.policy === "last-day" ? "last" : String(day.day);
  return (
    <SelectField
      label={label}
      value={value}
      disabled={disabled}
      onChange={(next) =>
        onChange(
          next === "last" ? { policy: "last-day" } : { policy: "exact-day", day: Number(next) },
        )
      }
      options={[
        ...Array.from({ length: 28 }, (_, index) => ({
          id: String(index + 1),
          label: `Day ${index + 1}`,
        })),
        { id: "last", label: "Last calendar day" },
      ]}
    />
  );
}
function blankCandidateSchedule(kindHint: PaymentSchedule["kind"] | null): CandidateScheduleDraft {
  return {
    kind: kindHint ?? "",
    anchorOn: "",
    expectedOn: "",
    monthlyDay: "",
    firstMonthlyDay: "",
    secondMonthlyDay: "",
  };
}
function completeCandidateSchedule(draft: CandidateScheduleDraft): PaymentSchedule | null {
  if (draft.kind === "weekly" || draft.kind === "fortnightly")
    return isCalendarDate(draft.anchorOn) ? { kind: draft.kind, anchorOn: draft.anchorOn } : null;
  if (draft.kind === "irregular")
    return isCalendarDate(draft.expectedOn)
      ? { kind: "irregular", expectedOn: [draft.expectedOn] }
      : null;
  if (draft.kind === "monthly") {
    const day = parseCalendarDayChoice(draft.monthlyDay);
    return day ? { kind: "monthly", day } : null;
  }
  if (draft.kind === "semimonthly") {
    const firstDay = parseCalendarDayChoice(draft.firstMonthlyDay);
    const secondDay = parseCalendarDayChoice(draft.secondMonthlyDay);
    if (!firstDay || !secondDay || calendarDayKey(firstDay) === calendarDayKey(secondDay))
      return null;
    return { kind: "semimonthly", firstDay, secondDay };
  }
  return null;
}
function parseCalendarDayChoice(value: string): CalendarDay | null {
  if (value === "last") return { policy: "last-day" };
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= 28 ? { policy: "exact-day", day } : null;
}
function calendarDayKey(day: CalendarDay): string {
  return day.policy === "last-day" ? "last" : String(day.day);
}
function preparedScheduleKind(value: string): PaymentSchedule["kind"] | null {
  switch (value) {
    case "weekly":
    case "fortnightly":
    case "semimonthly":
    case "monthly":
    case "irregular":
      return value;
    default:
      return null;
  }
}
function newSchedule(kind: string, anchor: string): PaymentSchedule {
  if (kind === "weekly" || kind === "fortnightly") return { kind, anchorOn: anchor };
  if (kind === "semimonthly")
    return {
      kind,
      firstDay: { policy: "exact-day", day: 1 },
      secondDay: { policy: "exact-day", day: 15 },
    };
  if (kind === "monthly") return { kind, day: { policy: "last-day" } };
  return { kind: "irregular", expectedOn: [] };
}
function blankIncome(): IncomeSourceDto {
  return {
    id: `income-${crypto.randomUUID()}`,
    label: "",
    schedule: { kind: "irregular", expectedOn: [] },
    pay: { mode: "net", takeHome: unknown },
  };
}
function blankObligation(): SetupObligationDto {
  return {
    id: `obligation-${crypto.randomUUID()}`,
    label: "",
    amount: unknown,
    schedule: { kind: "irregular", expectedOn: [] },
    nextDueOn: "",
    essential: false,
  };
}
function textValue(value: string): SetupValue<string> {
  return value.trim() === "" ? unknown : { status: "known", value };
}
function enteredText(value: SetupValue<string>): string {
  return value.status === "not-entered" ? "" : value.value;
}
function replace<T>(values: readonly T[], index: number, value: T): readonly T[] {
  return values.map((item, itemIndex) => (itemIndex === index ? value : item));
}
function withArray<T>(
  current: SetupValue<readonly T[]>,
  value: readonly T[],
): SetupValue<readonly T[]> {
  return current.status === "not-entered"
    ? { status: "known", value }
    : { status: current.status, value };
}
function hasStepIssue(label: string, missing: readonly string[]): boolean {
  const keys: Record<string, readonly string[]> = {
    Household: ["base-currency", "household-time-zone"],
    Pay: ["income", "next-expected"],
    "Money today": ["as-of", "available"],
    Commitments: ["obligation", "overdue"],
  };
  return (keys[label] ?? []).some((key) => missing.some((item) => item.includes(key)));
}
function missingLabel(code: string): string {
  if (code === "base-currency") return "a base currency";
  if (code === "household-time-zone") return "a household time zone";
  if (code === "income") return "an income source";
  if (code === "available-funds") return "available funds";
  if (code === "as-of-date") return "an as-of date";
  if (code === "obligations") return "a commitments decision";
  if (code === "empty-obligations-acknowledgement")
    return "confirmation that there are no commitments";
  if (code.startsWith("overdue-obligation")) return "an overdue commitment to reconcile";
  return "information for this plan";
}
function isConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const detail = error as { status?: unknown; issues?: { kind?: unknown } };
  return detail.status === 409 || detail.issues?.kind === "stale-revision";
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
