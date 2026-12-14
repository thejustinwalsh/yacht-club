"use client";
import { PendingSignal } from "../../packages/ui/pending-feedback";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";

import {
  createMortgageHouseholdClient,
  householdLedgerAccountsView,
  householdPlanView,
  mortgagesView,
  type HouseholdLedgerRecord,
  type HouseholdPlanRecord,
  type HouseholdMortgagesRecord,
} from "../../packages/data/src/mortgage-household-client";
import type { MortgageTermsDto } from "../../packages/domain/src/mortgage-terms";
import { MortgageTermsEditor } from "../../packages/ui/mortgage-terms-fields";
import { MortgageEligibility } from "../../packages/ui/mortgage-eligibility";
import { MortgageStatementSummary } from "../../packages/ui/mortgage-statement-summary";
import { MortgageBalanceComparison } from "../../packages/ui/mortgage-balance-comparison";
import { MortgageAssetScenarios } from "./mortgage-asset-scenarios";
import { MortgagePayoffExplorer } from "./mortgage-payoff";
import { PlanInvestmentCoverage } from "./plan-investment-coverage";
import type { MoneyDto } from "../../packages/domain/src/money";
import type { MortgageStatementDto } from "../../packages/domain/src/mortgage-statement";
import {
  MortgageStatementEditor,
  type MortgageStatementEditorValue,
} from "../../packages/ui/mortgage-fields";
import {
  Button,
  Cluster,
  FieldGroup,
  ReviewRow,
  SourceStamp,
  Status,
  Surface,
} from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { formatPlanCalendarDate } from "../../packages/ui/plan-period-header";
import { Icon } from "./icons";
import { HouseholdShell } from "./household-shell";
import { RouteAssistant } from "./route-assistant";
import { styles } from "./mortgages-page.stylex";
import { useMortgageHouseholdSession } from "./mortgage-household-session";

type HouseholdLedgerAccountsRecord = Pick<
  HouseholdLedgerRecord,
  "__typename" | "id" | "householdId" | "role" | "accounts"
>;

type EditorState = Readonly<{
  mode: "first" | "observation" | "edit";
  statementId: string;
  expectedRevision: number;
  currency: string;
}>;

// Keep the default mortgage and account menu in the same deterministic order.
function compareStatements(
  left: HouseholdMortgagesRecord["statements"][number],
  right: HouseholdMortgagesRecord["statements"][number],
) {
  return (
    right.statement.asOfOn.localeCompare(left.statement.asOfOn) ||
    right.createdAt.localeCompare(left.createdAt) ||
    left.statement.id.localeCompare(right.statement.id)
  );
}

const emptyEditorValue: MortgageStatementEditorValue = {
  accountId: "",
  obligationId: "",
  principalMinor: null,
  asOfOn: "",
  nextPaymentOn: "",
  annualInterestRatePercent: "",
  monthlyPrincipalAndInterestMinor: null,
  monthlyEscrowMinor: null,
  monthlyMortgageInsuranceMinor: null,
  monthlyOtherChargesMinor: null,
  totalMonthlyPaymentMinor: null,
  source: "",
};

const mortgagesHelp = {
  description:
    "Educational context for recorded mortgage statements, loan terms, and payoff comparisons. Values come from your saved records.",
  suggestions: [
    { label: "What is a statement?", prompt: "What is a statement?" },
    { label: "What is a payoff view?", prompt: "What is a payoff view?" },
  ],
  answer(input: string) {
    return /payoff|comparison/.test(input)
      ? "A payoff view compares recorded loan facts with the saved terms and assumptions. It is a planning aid and does not send a payment."
      : "A statement records the balance and payment facts you provide for a date. Keeping its source and date visible helps you review changes over time.";
  },
};

function valueFromStatement(statement: MortgageStatementDto): MortgageStatementEditorValue {
  return {
    accountId: statement.accountId,
    obligationId: statement.obligationId,
    principalMinor: statement.principal.minor,
    asOfOn: statement.asOfOn,
    nextPaymentOn: statement.nextPaymentOn,
    annualInterestRatePercent: statement.annualInterestRatePercent,
    monthlyPrincipalAndInterestMinor: statement.monthlyPrincipalAndInterest?.minor ?? null,
    monthlyEscrowMinor: statement.monthlyEscrow?.minor ?? null,
    monthlyMortgageInsuranceMinor: statement.monthlyMortgageInsurance?.minor ?? null,
    monthlyOtherChargesMinor: statement.monthlyOtherCharges?.minor ?? null,
    totalMonthlyPaymentMinor: statement.totalMonthlyPayment?.minor ?? null,
    source: statement.source,
  };
}

function moneyOrUnknown(value: MoneyDto | null): string {
  return value === null ? "Unknown" : formatMoneyValue(value);
}

function budgetStatus(
  status: HouseholdMortgagesRecord["budgetLinks"][number]["status"] | undefined,
): { tone: "success" | "warning" | "neutral"; label: string } {
  if (status === "matched") return { tone: "success", label: "Matches budget bill" };
  if (status === "amount-mismatch")
    return {
      tone: "warning",
      label: "Statement total differs from budget bill",
    };
  if (status === "stale-plan")
    return { tone: "warning", label: "Statement links to an earlier plan" };
  return { tone: "neutral", label: "Budget link is unknown" };
}

function MortgageContent() {
  const mortgageSession = useMortgageHouseholdSession();
  const [fallbackClient] = useState(createMortgageHouseholdClient);
  const client = mortgageSession?.client ?? fallbackClient;
  const [record, setRecord] = useState<HouseholdMortgagesRecord | null>(null);
  const [accounts, setAccounts] = useState<HouseholdLedgerRecord["accounts"]>([]);
  const [planRecord, setPlanRecord] = useState<HouseholdPlanRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [requestedStatementId, setSelectedStatementId] = useState<string | null>(null);
  const selectedStatementId = record?.statements.some(
    (item) => item.statement.id === requestedStatementId,
  )
    ? requestedStatementId
    : ([...(record?.statements ?? [])].sort(compareStatements)[0]?.statement.id ?? null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [value, setValue] = useState<MortgageStatementEditorValue>(emptyEditorValue);
  const requestId = useRef<string | null>(null);
  const [termsValue, setTermsValue] = useState<MortgageTermsDto | null>(null);
  const [termsRevision, setTermsRevision] = useState(0);
  const termsRequestId = useRef<string | null>(null);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      setLoadError(null);
      let householdId = mortgageSession?.householdId;
      if (!householdId) {
        if (mortgageSession?.loading) return;
        const response = await fetch("/api/session", {
          cache: "no-store",
          signal,
        });
        if (signal?.aborted) return;
        if (!response.ok) throw new Error("Sign in with household access to continue.");
        const session = (await response.json()) as { householdId?: unknown };
        if (typeof session.householdId !== "string")
          throw new Error("The household session is incomplete.");
        householdId = session.householdId;
      }

      const refs = await client.request(
        {
          mortgages: { args: { householdId }, view: mortgagesView },
          ledger: { args: { householdId }, view: householdLedgerAccountsView },
          householdPlan: { args: { householdId }, view: householdPlanView },
        },
        {
          mode:
            mortgageSession?.prefetchedAt && Date.now() - mortgageSession.prefetchedAt < 15_000
              ? "cache-first"
              : "network-only",
        },
      );
      const [mortgages, ledger, plan] = await Promise.all([
        client.readView<
          HouseholdMortgagesRecord,
          ViewSelection<typeof mortgagesView>,
          typeof mortgagesView
        >(mortgagesView, refs.mortgages),
        client.readView<
          HouseholdLedgerAccountsRecord,
          ViewSelection<typeof householdLedgerAccountsView>,
          typeof householdLedgerAccountsView
        >(householdLedgerAccountsView, refs.ledger),
        client.readView<
          HouseholdPlanRecord,
          ViewSelection<typeof householdPlanView>,
          typeof householdPlanView
        >(householdPlanView, refs.householdPlan),
      ]);
      if (signal?.aborted) return;
      setRecord(mortgages.data);
      setAccounts(ledger.data.accounts);
      setPlanRecord(plan.data);
    },
    [client, mortgageSession?.householdId, mortgageSession?.loading, mortgageSession?.prefetchedAt],
  );

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal).catch((reason) => {
      if (controller.signal.aborted) return;
      setRecord(null);
      setLoadError(messageFrom(reason, "Mortgage statements could not be loaded."));
    });
    return () => controller.abort();
  }, [reload]);

  const plan = planRecord?.plan ?? null;
  const planCurrency =
    plan?.sourceDraft.baseCurrency.status === "not-entered"
      ? null
      : (plan?.sourceDraft.baseCurrency.value ?? null);
  const obligations =
    plan?.sourceDraft.obligations.status === "not-entered"
      ? []
      : (plan?.sourceDraft.obligations.value ?? []).filter(
          (obligation) => obligation.schedule.kind === "monthly",
        );
  const mortgageAccounts = accounts.filter(
    (account) => account.kind === "credit" || account.kind === "liability",
  );
  const hasPlanCurrencyAccount =
    planCurrency !== null && mortgageAccounts.some((account) => account.currency === planCurrency);
  const readOnly = record?.role === "read-only";

  const closeEditor = () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setEditor(null);
    setActionError(null);
    requestId.current = null;
  };
  const startNew = (stored?: HouseholdMortgagesRecord["statements"][number]) => {
    if (!plan || !planCurrency) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    if (stored) setSelectedStatementId(stored.statement.id);
    setValue(
      stored
        ? {
            ...emptyEditorValue,
            accountId: stored.statement.accountId,
            obligationId: stored.statement.obligationId,
          }
        : emptyEditorValue,
    );
    requestId.current = null;
    setActionError(null);
    setEditor({
      mode: stored ? "observation" : "first",
      statementId: stored?.statement.id ?? crypto.randomUUID(),
      expectedRevision: stored?.revision ?? 0,
      currency: stored?.statement.principal.currency ?? planCurrency,
    });
  };
  const startEdit = (stored: HouseholdMortgagesRecord["statements"][number]) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setSelectedStatementId(stored.statement.id);
    setValue(valueFromStatement(stored.statement));
    requestId.current = null;
    setActionError(null);
    setEditor({
      mode: "edit",
      statementId: stored.statement.id,
      expectedRevision: stored.revision,
      currency: stored.statement.principal.currency,
    });
  };
  const changeValue = (next: MortgageStatementEditorValue) => {
    requestId.current = null;
    setActionError(null);
    setValue(next);
  };
  const save = async (statement: MortgageStatementDto) => {
    if (!record || !editor || !plan)
      throw new Error("Mortgage setup is no longer available. Reload and try again.");
    requestId.current ??= crypto.randomUUID();
    setPending(true);
    setActionError(null);
    try {
      const result = await client.mutations.mortgage.saveStatement({
        input: {
          householdId: record.householdId,
          requestId: requestId.current,
          expectedRevision: editor.expectedRevision,
          statement,
        },
        view: mortgagesView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("Mortgage statement save was not confirmed.");
      mortgageSession?.invalidate?.();
      setRecord(result.result);
      setSelectedStatementId(statement.id);
      closeEditor();
    } catch (reason) {
      const message = messageFrom(reason, "Mortgage statement could not be saved.");
      setActionError(message);
      const code =
        typeof reason === "object" && reason !== null && "code" in reason
          ? (reason as { code?: unknown }).code
          : undefined;
      if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
        setRecord(null);
        setLoadError("Your household session needs to be checked. Reload to sign in again.");
      }
      throw reason;
    } finally {
      setPending(false);
    }
  };

  const startTerms = (stored: HouseholdMortgagesRecord["statements"][number]) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setSelectedStatementId(stored.statement.id);
    const prior = record?.terms.find((entry) => entry.terms.mortgageId === stored.statement.id);
    const defaults: MortgageTermsDto = {
      mortgageId: stored.statement.id,
      statementRevision: stored.revision,
      accountId: stored.statement.accountId,
      currency: stored.statement.principal.currency,
      rateType: "unknown",
      amortization: "unknown",
      paymentFrequency: "unknown",
      interestConvention: "unknown",
      servicingStatus: "unknown",
      originalPrincipal: null,
      originalTermMonths: null,
      firstContractualPaymentOn: null,
      annualInterestRatePercent: null,
      monthlyPrincipalAndInterest: null,
      extraPrincipalApplication: "unknown",
      prepaymentPenalty: "unknown",
      effectiveOn: "",
      source: "",
    };
    setTermsValue(prior ? prior.terms : defaults);
    setTermsRevision(prior?.revision ?? 0);
    termsRequestId.current = null;
    setActionError(null);
  };
  const closeTerms = () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setTermsValue(null);
    setActionError(null);
    termsRequestId.current = null;
  };
  const saveTerms = async (terms: MortgageTermsDto) => {
    if (!record) throw new Error("Reload household access before saving.");
    const latest = record.statements.find((entry) => entry.statement.id === terms.mortgageId);
    if (!latest || latest.revision !== terms.statementRevision)
      throw new Error("Review and link the current statement before saving terms.");
    termsRequestId.current ??= crypto.randomUUID();
    setPending(true);
    setActionError(null);
    try {
      const response = await client.mutations.mortgage.saveTerms({
        input: {
          householdId: record.householdId,
          requestId: termsRequestId.current,
          expectedRevision: termsRevision,
          terms,
        },
        view: mortgagesView,
      });
      if (response.error) throw response.error;
      if (!response.result) throw new Error("Loan terms save was not confirmed.");
      mortgageSession?.invalidate?.();
      setRecord(response.result);
      closeTerms();
    } catch (reason) {
      setActionError(messageFrom(reason, "Loan terms could not be saved."));
      const code =
        typeof reason === "object" && reason !== null && "code" in reason
          ? (reason as { code?: unknown }).code
          : undefined;
      if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
        setRecord(null);
        setLoadError("Your household session needs to be checked. Reload to sign in again.");
      }
      throw reason;
    } finally {
      setPending(false);
    }
  };

  const termsStatement = record?.statements.find(
    (entry) => entry.statement.id === termsValue?.mortgageId,
  );
  const termsLinkStale =
    termsValue !== null && termsStatement?.revision !== termsValue.statementRevision;
  const selectedStatement = record?.statements.find(
    (item) => item.statement.id === selectedStatementId,
  );
  const selectedAccount = accounts.find(
    (account) => account.id === selectedStatement?.statement.accountId,
  );
  const statementOptions = (record?.statements ?? [])
    .slice()
    .sort(compareStatements)
    .map((item) => {
      const accountName =
        accounts.find((account) => account.id === item.statement.accountId)?.name ?? "Loan account";
      const hasSameName = (record?.statements ?? []).some(
        (other) =>
          other.statement.id !== item.statement.id &&
          (accounts.find((account) => account.id === other.statement.accountId)?.name ??
            "Loan account") === accountName,
      );
      return {
        id: item.statement.id,
        label: hasSameName
          ? `${accountName} · ${formatPlanCalendarDate(item.statement.asOfOn)}`
          : accountName,
      };
    });
  const isAddingStatement = editor?.mode === "first" || editor?.mode === "observation";
  return (
    <HouseholdShell
      title={termsValue ? "Loan terms" : isAddingStatement ? "Add statement" : "Mortgage"}
      beforeTitle={
        termsValue || isAddingStatement ? (
          <Button
            aria-label="Back to Mortgage"
            className={stylex.props(styles.back).className}
            disabled={pending}
            onClick={termsValue ? closeTerms : closeEditor}
            variant="quiet"
          >
            <Icon name="arrow" size={18} style={{ transform: "rotate(180deg)" }} />
            Mortgage
          </Button>
        ) : undefined
      }
    >
      {loadError ? (
        <FieldGroup legend="Let’s reconnect" description={loadError}>
          <Button onClick={() => location.reload()}>Try again</Button>
        </FieldGroup>
      ) : !record || !planRecord ? (
        <PendingSignal />
      ) : !plan || !planCurrency ? (
        <FieldGroup
          legend="Complete your plan first"
          description="Mortgage statements need the saved plan’s currency and a monthly budget bill."
        >
          <Link href="/setup">Open setup</Link>
        </FieldGroup>
      ) : (
        <section {...stylex.props(styles.section)}>
          {!editor && !termsValue && !selectedStatement ? (
            <Cluster {...stylex.props(styles.toolbar)}>
              <Button
                disabled={readOnly || !hasPlanCurrencyAccount || obligations.length === 0}
                onClick={() => startNew()}
              >
                Add statement
              </Button>
            </Cluster>
          ) : null}
          {readOnly ? (
            <p {...stylex.props(styles.notice)}>
              You can review statements. An owner or editor can save changes.
            </p>
          ) : null}
          {!hasPlanCurrencyAccount || obligations.length === 0 ? (
            <FieldGroup
              legend="One link is still needed"
              description={
                !hasPlanCurrencyAccount
                  ? `Add a credit or liability account in ${planCurrency} in Accounts.`
                  : "Add a monthly budget bill in setup before recording a statement."
              }
            >
              <p {...stylex.props(styles.notice)}>
                No statement fields are available until both links are saved.
              </p>
            </FieldGroup>
          ) : null}
          {termsValue && termsLinkStale ? (
            <FieldGroup
              legend="Review statement link"
              description="These terms reference an earlier statement. Review the loan facts before linking to the current statement."
            >
              {!readOnly && termsStatement ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    setTermsValue({
                      ...termsValue,
                      statementRevision: termsStatement.revision,
                      accountId: termsStatement.statement.accountId,
                      currency: termsStatement.statement.principal.currency,
                    });
                    termsRequestId.current = null;
                    setActionError(null);
                  }}
                >
                  Use current statement after review
                </Button>
              ) : null}
            </FieldGroup>
          ) : null}
          {termsValue ? (
            <div {...stylex.props(styles.editorWorkspace)}>
              <div {...stylex.props(styles.termsForm)}>
                <MortgageTermsEditor
                  value={termsValue}
                  canSave={!termsLinkStale}
                  onChange={(next) => {
                    setTermsValue(next);
                    termsRequestId.current = null;
                    setActionError(null);
                  }}
                  onSubmit={saveTerms}
                  onCancel={closeTerms}
                  pending={pending}
                  readOnly={readOnly}
                  error={actionError ?? undefined}
                />
              </div>
              <Surface as="aside" aria-label="Statement provenance" padding="md" tone="subtle">
                <div {...stylex.props(styles.savedReference)}>
                  <h2 {...stylex.props(styles.savedReferenceHeading)}>Statement used</h2>
                  {termsStatement ? (
                    <>
                      <MortgageStatementSummary
                        compact
                        showDetails
                        statement={termsStatement.statement}
                        revision={termsStatement.revision}
                      />
                      <p {...stylex.props(styles.savedReferenceMeta)}>
                        <span>
                          {accounts.find(
                            (account) => account.id === termsStatement.statement.accountId,
                          )?.name ?? "Loan account"}
                        </span>
                        <span>
                          Statement · {formatPlanCalendarDate(termsStatement.statement.asOfOn)}
                        </span>
                        <span>Source · {termsStatement.statement.source}</span>
                        <span>Revision · {termsStatement.revision}</span>
                      </p>
                    </>
                  ) : (
                    <p {...stylex.props(styles.notice)}>
                      The linked statement is unavailable. Review the statement link before saving.
                    </p>
                  )}
                </div>
              </Surface>
            </div>
          ) : null}
          {editor ? (
            <div {...stylex.props(styles.editorWorkspace)}>
              <div {...stylex.props(styles.editorForm)}>
                <MortgageStatementEditor
                  accounts={mortgageAccounts.map((account) => ({
                    id: account.id,
                    name: account.name,
                    currency: account.currency,
                  }))}
                  currency={editor.currency}
                  error={actionError ?? undefined}
                  obligations={obligations.map((obligation) => ({
                    id: obligation.id,
                    label: obligation.label,
                  }))}
                  onCancel={closeEditor}
                  onChange={changeValue}
                  onSubmit={save}
                  pending={pending}
                  planSetupRevision={plan.setupRevision}
                  lockLinks={editor.mode === "observation"}
                  readOnly={readOnly}
                  statementId={editor.statementId}
                  value={value}
                />
              </div>
              {selectedStatement ? (
                <Surface as="aside" aria-label="Saved statement" padding="md" tone="subtle">
                  <div {...stylex.props(styles.savedReference)}>
                    <h2 {...stylex.props(styles.savedReferenceHeading)}>Saved statement</h2>
                    <MortgageStatementSummary
                      compact
                      showDetails
                      statement={selectedStatement.statement}
                      revision={selectedStatement.revision}
                    />
                    <p {...stylex.props(styles.savedReferenceMeta)}>
                      <span>{selectedAccount?.name ?? "Loan account"}</span>
                      <span>Statement · {selectedStatement.statement.asOfOn}</span>
                      <span>Source · {selectedStatement.statement.source}</span>
                    </p>
                  </div>
                </Surface>
              ) : null}
            </div>
          ) : null}
          {editor || termsValue ? null : record.statements.length === 0 ? (
            <Surface padding="md" tone="subtle">
              <p {...stylex.props(styles.notice)}>
                No mortgage statement has been recorded for this household.
              </p>
            </Surface>
          ) : (
            <div {...stylex.props(styles.statements)}>
              {record.statements
                .filter((stored) => stored.statement.id === selectedStatementId)
                .map((stored) => {
                  const link = record.budgetLinks.find(
                    (candidate) => candidate.mortgageId === stored.statement.id,
                  );
                  const terms = record.terms.find(
                    (entry) => entry.terms.mortgageId === stored.statement.id,
                  );
                  const evaluation = record.eligibility.find(
                    (entry) => entry.mortgageId === stored.statement.id,
                  );
                  const canShowPayoff =
                    evaluation?.balanceComparison?.status === "matches-contractual-schedule" &&
                    Boolean(terms);
                  return (
                    <Surface
                      as="article"
                      key={stored.statement.id}
                      padding="md"
                      {...stylex.props(styles.focusStatement)}
                    >
                      <div {...stylex.props(styles.statement)}>
                        <div {...stylex.props(styles.contextHeader)}>
                          <div {...stylex.props(styles.context)}>
                            <span {...stylex.props(styles.contextValue)}>
                              {selectedAccount?.name ?? "Loan account"}
                            </span>
                            <span {...stylex.props(styles.contextMeta)}>
                              Statement · {stored.statement.asOfOn}
                            </span>
                          </div>
                          <div {...stylex.props(styles.contextActions)}>
                            {record.statements.length > 1 ? (
                              <SelectField
                                label="Mortgage"
                                value={stored.statement.id}
                                options={statementOptions}
                                onChange={setSelectedStatementId}
                                disabled={pending || Boolean(editor || termsValue)}
                              />
                            ) : null}
                            {!editor && !termsValue ? (
                              <Button
                                disabled={
                                  readOnly || !hasPlanCurrencyAccount || obligations.length === 0
                                }
                                onClick={() => startNew(stored)}
                                variant="secondary"
                              >
                                Add statement
                              </Button>
                            ) : null}
                          </div>
                        </div>
                        <MortgageStatementSummary
                          compact
                          statement={stored.statement}
                          revision={stored.revision}
                          status={
                            <Status tone={budgetStatus(link?.status).tone}>
                              {budgetStatus(link?.status).label}
                            </Status>
                          }
                        />
                        {canShowPayoff && terms ? (
                          <div {...stylex.props(styles.payoffLead)}>
                            <MortgagePayoffExplorer
                              key={`${stored.statement.id}:${stored.revision}:${terms.revision}:${record.strategyRevision}`}
                              savedStrategyRevision={record.strategyRevision}
                              request={{
                                householdId: record.householdId,
                                mortgageId: stored.statement.id,
                                statementRevision: stored.revision,
                                termsRevision: terms.revision,
                                currency: stored.statement.principal.currency,
                              }}
                            />
                          </div>
                        ) : null}
                        {evaluation?.balanceComparison?.status ===
                        "matches-contractual-schedule" ? null : evaluation?.assessment?.status ===
                            "requires-reconciliation" && evaluation.balanceComparison ? (
                          <MortgageBalanceComparison comparison={evaluation.balanceComparison} />
                        ) : (
                          <MortgageEligibility assessment={evaluation?.assessment ?? null} />
                        )}
                        {canShowPayoff && terms ? (
                          <PlanInvestmentCoverage
                            key={`${record.householdId}:${stored.statement.id}:${record.strategyRevision}`}
                            householdId={record.householdId}
                            strategyRevision={record.strategyRevision}
                            mortgageId={stored.statement.id}
                            onSnapshot={() => {
                              void reload();
                            }}
                          />
                        ) : null}
                        {canShowPayoff ? (
                          <MortgageBalanceComparison comparison={evaluation.balanceComparison} />
                        ) : null}
                        <details>
                          <summary {...stylex.props(styles.summary)}>Statement details</summary>
                          <SourceStamp
                            source={stored.statement.source}
                            asOf={stored.statement.asOfOn}
                            detail={`Revision ${stored.revision}`}
                          />
                          <ul {...stylex.props(styles.rows)}>
                            <ReviewRow
                              title="Note interest rate"
                              amount={`${stored.statement.annualInterestRatePercent}%`}
                            />
                            <ReviewRow
                              title="Next payment"
                              amount={stored.statement.nextPaymentOn}
                            />
                            <ReviewRow
                              title="Principal & interest"
                              amount={moneyOrUnknown(stored.statement.monthlyPrincipalAndInterest)}
                            />
                            <ReviewRow
                              title="Escrow"
                              amount={moneyOrUnknown(stored.statement.monthlyEscrow)}
                            />
                            <ReviewRow
                              title="Mortgage insurance"
                              amount={moneyOrUnknown(stored.statement.monthlyMortgageInsurance)}
                            />
                            <ReviewRow
                              title="Other charges"
                              amount={moneyOrUnknown(stored.statement.monthlyOtherCharges)}
                            />
                            <ReviewRow
                              title="Total payment"
                              amount={moneyOrUnknown(stored.statement.totalMonthlyPayment)}
                            />
                            {link ? (
                              <ReviewRow
                                title="Monthly budget bill"
                                amount={
                                  link.plannedAmount === null
                                    ? "Unknown"
                                    : formatMoneyValue(link.plannedAmount)
                                }
                              />
                            ) : null}
                          </ul>
                        </details>
                        {terms ? (
                          <details>
                            <summary {...stylex.props(styles.summary)}>Loan terms</summary>
                            <SourceStamp
                              source={terms.terms.source}
                              asOf={terms.terms.effectiveOn}
                              detail="Loan terms"
                            />
                            {terms.terms.statementRevision !== stored.revision ? (
                              <Status tone="warning">Review terms against this statement</Status>
                            ) : null}
                          </details>
                        ) : null}
                        {!editor &&
                        !termsValue &&
                        record.terms.some(
                          (entry) => entry.terms.mortgageId === stored.statement.id,
                        ) ? (
                          <details>
                            <summary {...stylex.props(styles.summary)}>
                              Investment coverage experiments
                            </summary>
                            <MortgageAssetScenarios
                              key={`${record.householdId}:${stored.statement.id}:${stored.revision}`}
                              householdId={record.householdId}
                              statement={stored}
                              terms={terms!}
                              readOnly={readOnly}
                            />
                          </details>
                        ) : null}
                        <Cluster className={stylex.props(styles.detailActions).className}>
                          <Button
                            disabled={readOnly || pending}
                            onClick={() => startEdit(stored)}
                            variant="secondary"
                          >
                            Edit statement
                          </Button>
                          <Button
                            disabled={pending || (readOnly && !terms)}
                            onClick={() => startTerms(stored)}
                            variant="secondary"
                          >
                            {terms
                              ? readOnly
                                ? "View loan terms"
                                : "Edit loan terms"
                              : "Add loan terms"}
                          </Button>
                        </Cluster>
                      </div>
                    </Surface>
                  );
                })}
            </div>
          )}
        </section>
      )}
      <RouteAssistant
        help={mortgagesHelp}
        available={Boolean(record && planRecord && !loadError)}
      />
    </HouseholdShell>
  );
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}

export default function MortgagesPage() {
  return <MortgageContent />;
}
