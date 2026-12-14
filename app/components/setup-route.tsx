"use client";
import { HouseholdSharingSettings } from "./household-sharing-settings";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RouteAssistant } from "./route-assistant";
import { planBasicsHelp, setupHelp } from "./setup-help";
import type { ViewSelection } from "@nkzw/fate";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  createSetupFateClient,
  setupView,
  type SetupDraftRecord,
} from "../../packages/data/src/setup-client.ts";
import {
  createLedgerClient,
  ledgerAccountCountView,
  type HouseholdLedgerAccountCountRecord,
} from "../../packages/data/src/ledger-client.ts";
import {
  createSetupPayPeriodPreview,
  type ObservedBalanceCandidate,
  type SetupDraftDto,
} from "../../packages/domain/src/setup.ts";
import type {
  PreparedBudgetImportDraft,
  PreparedBudgetReview,
  PreparedBudgetStageUpdate,
} from "../../packages/domain/src/household-draft-preparation.ts";
import type { BudgetPeriodContext } from "../../packages/charts/budget-breakdown-geometry.ts";
import {
  createGoalPolicyClient,
  goalPolicyView,
  type HouseholdGoalPolicyRecord,
} from "../../packages/data/src/goal-policy-client.ts";
import type { PreparedReserveReviewDraft } from "../../packages/domain/src/prepared-reserve-review.ts";
import type { PreparedInvestmentRuleCandidate } from "../../packages/domain/src/prepared-investment-rule-candidates.ts";
import {
  createInvestmentClient,
  investmentRuleReviewView,
  type HouseholdInvestmentRuleReviewRecord,
} from "../../packages/data/src/investment-client.ts";
import { HouseholdBudget } from "./household-budget";
import { useAppTheme } from "./app-state";
import { SetupFlow, SetupReviewSaveError } from "./setup-flow";
import { lightTheme } from "../../packages/ui/tokens.stylex";
import { Button, FieldGroup, Stack } from "../../packages/ui";
import { PushDeviceControls } from "./push-device-controls";
import { OfflineDeviceControls } from "./offline-device-controls";
import { PwaUpdateControls } from "./pwa-update-controls";
import { AgentGrantsSettings } from "./agent-grants-settings";
import { PatchModelSettings } from "./patch-model-settings";
import { s } from "./setup-route.stylex";

const emptyDraft: SetupDraftDto = {
  baseCurrency: { status: "not-entered" },
  householdTimeZone: { status: "not-entered" },
  asOfOn: { status: "not-entered" },
  availableFunds: { status: "not-entered" },
  incomeSources: { status: "not-entered" },
  obligations: { status: "not-entered" },
  emptyObligationsAcknowledged: false,
};
function SetupContent() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const [client] = useState(() => createSetupFateClient());
  const [ledgerClient] = useState(() => createLedgerClient());
  const [goalClient] = useState(createGoalPolicyClient);
  const [investmentClient] = useState(createInvestmentClient);
  const [preparedRules, setPreparedRules] = useState<readonly PreparedInvestmentRuleCandidate[]>(
    [],
  );
  const [ruleStageId, setRuleStageId] = useState<string | null>(null);
  const [rulesTouched, setRulesTouched] = useState(false);
  const ruleStageRequest = useRef<{ key: string; id: string } | null>(null);
  const [preparedReserve, setPreparedReserve] = useState<PreparedReserveReviewDraft | null>(null);
  const [reserveStageId, setReserveStageId] = useState<string | null>(null);
  const [reserveTouched, setReserveTouched] = useState(false);
  const reserveRequest = useRef<{ key: string; id: string } | null>(null);
  const saveRequest = useRef<{ key: string; id: string } | null>(null);
  const discardRequest = useRef<{ stageId: string; id: string } | null>(null);
  const [record, setRecord] = useState<SetupDraftRecord | null>(null);
  const [accountCount, setAccountCount] = useState<number | null>(null);
  const [balanceCandidates, setBalanceCandidates] = useState<readonly ObservedBalanceCandidate[]>(
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [preparedBudget, setPreparedBudget] = useState<PreparedBudgetImportDraft | null>(null);
  const [stagedBudget, setStagedBudget] = useState<PreparedBudgetReview | null>(null);
  const [preparedBudgetTouched, setPreparedBudgetTouched] = useState(false);
  const [budgetReview, setBudgetReview] = useState<Readonly<{
    draft: SetupDraftDto;
    revision: number;
  }> | null>(null);
  function clearUnauthorizedSetup(reason: unknown) {
    if (
      typeof reason === "object" &&
      reason !== null &&
      "code" in reason &&
      (reason.code === "UNAUTHORIZED" || reason.code === "FORBIDDEN")
    ) {
      setRecord(null);
      setAccountCount(null);
      setBalanceCandidates([]);
      setPreparedBudget(null);
      setStagedBudget(null);
      setPreparedBudgetTouched(false);
      setPreparedReserve(null);
      setReserveStageId(null);
      setReserveTouched(false);
      reserveRequest.current = null;
      setPreparedRules([]);
      setRuleStageId(null);
      setRulesTouched(false);
      ruleStageRequest.current = null;
      setBudgetReview(null);
      saveRequest.current = null;
      discardRequest.current = null;
      setError(
        "Your household session needs to be checked. Sign in again to continue from your saved setup.",
      );
    }
  }
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch("/api/session", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(
          response.status === 401
            ? "Sign in through your household’s access page to continue."
            : response.status === 403
              ? "Your account needs household access."
              : "Your household is not ready yet. Ask the server owner to finish configuration.",
        );
      const session: unknown = await response.json();
      if (
        typeof session !== "object" ||
        session === null ||
        !("householdId" in session) ||
        typeof session.householdId !== "string" ||
        !session.householdId.trim()
      )
        throw new Error("Your household session could not be confirmed. Sign in again.");

      const [setupRefs, ledgerRefs] = await Promise.all([
        client.request(
          {
            setup: {
              args: { householdId: session.householdId },
              view: setupView,
            },
          },
          { mode: "network-only" },
        ),
        ledgerClient.request(
          {
            ledgerAccountStatus: {
              args: { householdId: session.householdId },
              view: ledgerAccountCountView,
            },
          },
          { mode: "network-only" },
        ),
      ]);
      if (!setupRefs.setup || !ledgerRefs.ledgerAccountStatus)
        throw new Error("Setup and account status could not be loaded.");
      const [snapshot, accountSnapshot] = await Promise.all([
        client.readView<SetupDraftRecord, ViewSelection<typeof setupView>, typeof setupView>(
          setupView,
          setupRefs.setup,
        ),
        ledgerClient.readView<
          HouseholdLedgerAccountCountRecord,
          ViewSelection<typeof ledgerAccountCountView>,
          typeof ledgerAccountCountView
        >(ledgerAccountCountView, ledgerRefs.ledgerAccountStatus),
      ]);
      if (
        snapshot.data.householdId !== session.householdId ||
        accountSnapshot.data.householdId !== session.householdId
      )
        throw new Error("Setup returned a different household. Sign in again.");
      if (active) {
        setAccountCount(accountSnapshot.data.accountCount);
        setBalanceCandidates(snapshot.data.observedBalanceCandidates ?? []);
        const pending =
          snapshot.data.role === "owner" ? (snapshot.data.preparedBudgetReview ?? null) : null;
        setStagedBudget(pending);
        setPreparedBudget(pending?.budget ?? null);
        setPreparedBudgetTouched(false);
        if (snapshot.data.role === "owner") {
          const goalRefs = await goalClient.request(
            { goalPolicy: { args: { householdId: session.householdId }, view: goalPolicyView } },
            { mode: "network-only" },
          );
          const goals = await goalClient.readView<
            HouseholdGoalPolicyRecord,
            ViewSelection<typeof goalPolicyView>,
            typeof goalPolicyView
          >(goalPolicyView, goalRefs.goalPolicy);
          if (!active) return;
          if (goals.data.householdId !== session.householdId)
            throw new Error("Reserve review returned a different household. Sign in again.");
          setPreparedReserve(goals.data.pendingReserveReview?.draft ?? null);
          setReserveStageId(goals.data.pendingReserveReview?.id ?? null);
          setReserveTouched(false);
          const investmentRefs = await investmentClient.request(
            {
              investments: {
                args: { householdId: session.householdId },
                view: investmentRuleReviewView,
              },
            },
            { mode: "network-only" },
          );
          const investments = await investmentClient.readView<
            HouseholdInvestmentRuleReviewRecord,
            ViewSelection<typeof investmentRuleReviewView>,
            typeof investmentRuleReviewView
          >(investmentRuleReviewView, investmentRefs.investments);
          if (!active) return;
          if (investments.data.householdId !== session.householdId)
            throw new Error("Investment review returned a different household. Sign in again.");
          setPreparedRules(investments.data.pendingRuleReview?.candidates ?? []);
          setRuleStageId(investments.data.pendingRuleReview?.id ?? null);
          setRulesTouched(false);
        }
        // Publish the editor only after its staged reviews are loaded. A late
        // review response must not overwrite a preparation file just selected.
        setRecord(snapshot.data);
        if (
          pending &&
          snapshot.data.draft &&
          pending.setupRevision === snapshot.data.revision &&
          snapshot.data.completion?.setupRevision === snapshot.data.revision
        ) {
          setBudgetReview({ draft: snapshot.data.draft, revision: pending.setupRevision });
        }
      }
    })().catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : "Setup could not be loaded.");
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, ledgerClient, goalClient, investmentClient]);
  const budgetPreview = budgetReview ? createSetupPayPeriodPreview(budgetReview.draft) : null;
  const budgetContext: BudgetPeriodContext | undefined =
    budgetPreview?.period && budgetReview
      ? {
          period: budgetPreview.period,
          confirmedBases: [],
          incomeSchedules:
            budgetReview.draft.incomeSources.status === "not-entered"
              ? []
              : budgetReview.draft.incomeSources.value.map((source) => ({
                  incomeSourceId: source.id,
                  schedule: source.schedule,
                })),
          ...(budgetReview.draft.availableFunds.status === "not-entered"
            ? {}
            : {
                reservationInput: {
                  availableFunds: budgetReview.draft.availableFunds.value,
                  alreadyReserved: budgetPreview.reservations,
                },
              }),
        }
      : undefined;
  return (
    <main {...stylex.props(s.page, theme === "light" && lightTheme)} data-theme={theme}>
      <div {...stylex.props(s.content)}>
        <header {...stylex.props(s.topbar)}>
          <div {...stylex.props(s.brand)}>Yacht Club.</div>
          {record?.completion || budgetReview ? (
            <Link href="/plan" {...stylex.props(s.returnLink)}>
              Back to plan
            </Link>
          ) : null}
        </header>
        {error ? (
          <FieldGroup legend="Let’s get you connected" description={error}>
            <Button onClick={() => location.reload()}>Try again</Button>
          </FieldGroup>
        ) : record && accountCount !== null ? (
          <Stack gap="xl">
            {budgetReview && preparedBudget ? (
              <section aria-label="Review imported budget">
                <HouseholdBudget
                  key={`${record.householdId}:${budgetReview.revision}`}
                  householdId={record.householdId}
                  initialImport={preparedBudget}
                  preparedBudgetId={stagedBudget?.id}
                  onPreparedBudgetApplied={() => setStagedBudget(null)}
                  onCancelImport={() => router.push("/plan")}
                  onDiscardImport={
                    stagedBudget
                      ? async () => {
                          if (discardRequest.current?.stageId !== stagedBudget.id)
                            discardRequest.current = {
                              stageId: stagedBudget.id,
                              id: crypto.randomUUID(),
                            };
                          const { error: discardError } = await client.mutations.setup[
                            "discard-prepared-budget"
                          ]({
                            input: {
                              householdId: record.householdId,
                              expectedStageId: stagedBudget.id,
                              requestId: discardRequest.current.id,
                            },
                            view: setupView,
                          });
                          if (discardError) {
                            clearUnauthorizedSetup(discardError);
                            throw discardError;
                          }
                          discardRequest.current = null;
                          setStagedBudget(null);
                          router.push("/plan");
                        }
                      : undefined
                  }
                  heading={<h1 {...stylex.props(s.budgetHeading)}>Review your budget</h1>}
                  periodContext={budgetContext}
                />
              </section>
            ) : (
              <SetupFlow
                mode={record.completion ? "edit" : "setup"}
                accountCount={accountCount}
                initialDraft={record.draft ?? emptyDraft}
                revision={record.revision ?? 0}
                readOnly={record.role === "read-only"}
                observedBalanceCandidates={balanceCandidates}
                onPreparedBudgetLoad={
                  record.role === "owner"
                    ? (budget) => {
                        setPreparedBudget(budget);
                        setPreparedBudgetTouched(true);
                      }
                    : undefined
                }
                onPreparedReserveLoad={
                  record.role === "owner"
                    ? (reserve) => {
                        setPreparedReserve(reserve);
                        setReserveTouched(true);
                      }
                    : undefined
                }
                onPreparedInvestmentRulesLoad={
                  record.role === "owner"
                    ? (rules) => {
                        setPreparedRules(rules);
                        setRulesTouched(true);
                      }
                    : undefined
                }
                onAdoptObservedBalance={async (candidate, expectedRevision, requestId) => {
                  const { result, error } = await client.mutations.setup["adopt-observed-balance"]({
                    input: {
                      householdId: record.householdId,
                      accountId: candidate.accountId,
                      balanceKind: candidate.balanceKind,
                      expectedSnapshotId: candidate.snapshotId,
                      expectedRevision,
                      requestId,
                    },
                    view: setupView,
                  });
                  if (error) {
                    clearUnauthorizedSetup(error);
                    throw error;
                  }
                  if (result.revision === null || result.draft === null)
                    throw new Error("Balance adoption was not confirmed.");
                  setBalanceCandidates(result.observedBalanceCandidates ?? []);
                  return { revision: result.revision, draft: result.draft };
                }}
                onComplete={async (persistedDraft, expectedRevision) => {
                  const { result, error } = await client.mutations.setup.complete({
                    input: {
                      householdId: record.householdId,
                      expectedRevision,
                    },
                    view: setupView,
                  });
                  if (error) {
                    clearUnauthorizedSetup(error);
                    throw error;
                  }
                  if (!result.completion) throw new Error("Completion was not confirmed.");
                  const pending = result.preparedBudgetReview ?? null;
                  if (pending && record.role === "owner") {
                    setStagedBudget(pending);
                    setPreparedBudget(pending.budget);
                    setPreparedBudgetTouched(false);
                    setBudgetReview({
                      draft: result.draft ?? persistedDraft,
                      revision: expectedRevision,
                    });
                  } else router.push("/plan");
                }}
                onContinueToAccounts={() => {
                  router.push("/accounts?setup=continue#connections");
                }}
                onSave={async (draft, expectedRevision) => {
                  const preparedBudgetUpdate: PreparedBudgetStageUpdate | undefined =
                    record.role === "owner" && (preparedBudgetTouched || preparedBudget)
                      ? { expectedStageId: stagedBudget?.id ?? null, budget: preparedBudget }
                      : undefined;
                  const key = JSON.stringify([
                    record.householdId,
                    expectedRevision,
                    draft,
                    preparedBudgetUpdate,
                  ]);
                  if (saveRequest.current?.key !== key)
                    saveRequest.current = { key, id: crypto.randomUUID() };
                  const { result, error } = await client.mutations.setup.save({
                    input: {
                      householdId: record.householdId,
                      draft,
                      expectedRevision,
                      requestId: saveRequest.current.id,
                      ...(preparedBudgetUpdate ? { preparedBudgetUpdate } : {}),
                    },
                    view: setupView,
                  });
                  if (error) {
                    clearUnauthorizedSetup(error);
                    throw error;
                  }
                  if (result.revision === null || result.draft === null)
                    throw new Error("The save did not return a persisted draft.");
                  setBalanceCandidates(result.observedBalanceCandidates ?? []);
                  setStagedBudget(result.preparedBudgetReview ?? null);
                  setPreparedBudget(result.preparedBudgetReview?.budget ?? null);
                  setPreparedBudgetTouched(false);
                  if (record.role === "owner" && reserveTouched) {
                    const reserveKey = JSON.stringify([
                      record.householdId,
                      reserveStageId,
                      preparedReserve,
                    ]);
                    if (reserveRequest.current?.key !== reserveKey)
                      reserveRequest.current = { key: reserveKey, id: crypto.randomUUID() };
                    const staged = await goalClient.mutations.goalPolicy.stageReserve({
                      input: {
                        householdId: record.householdId,
                        expectedStageId: reserveStageId,
                        draft: preparedReserve,
                        requestId: reserveRequest.current.id,
                      },
                      view: goalPolicyView,
                    });
                    if (staged.error || !staged.result) {
                      throw new SetupReviewSaveError(
                        "Setup saved, but the reserve review was not confirmed. Your preview is still here; save setup again to retry.",
                        { revision: result.revision, draft: result.draft },
                      );
                    }
                    setPreparedReserve(staged.result.pendingReserveReview?.draft ?? null);
                    setReserveStageId(staged.result.pendingReserveReview?.id ?? null);
                    setReserveTouched(false);
                    reserveRequest.current = null;
                  }
                  if (record.role === "owner" && rulesTouched) {
                    const candidates = preparedRules.length ? preparedRules : null;
                    const key = JSON.stringify([record.householdId, ruleStageId, candidates]);
                    if (ruleStageRequest.current?.key !== key)
                      ruleStageRequest.current = { key, id: crypto.randomUUID() };
                    const staged = await investmentClient.mutations.investment.stageRuleReview({
                      input: {
                        householdId: record.householdId,
                        expectedStageId: ruleStageId,
                        candidates,
                        requestId: ruleStageRequest.current.id,
                      },
                      view: investmentRuleReviewView,
                    });
                    if (staged.error || !staged.result) {
                      clearUnauthorizedSetup(staged.error);
                      throw new SetupReviewSaveError(
                        "Setup saved, but the investment review was not confirmed. Your preview is still here; save setup again to retry.",
                        { revision: result.revision, draft: result.draft },
                      );
                    }
                    setPreparedRules(staged.result.pendingRuleReview?.candidates ?? []);
                    setRuleStageId(staged.result.pendingRuleReview?.id ?? null);
                    setRulesTouched(false);
                    ruleStageRequest.current = null;
                  }
                  return { revision: result.revision, draft: result.draft };
                }}
              />
            )}
            {record.role === "owner" ? (
              <details {...stylex.props(s.utilitiesDisclosure)}>
                <summary {...stylex.props(s.utilitiesSummary, s.utilitiesSummaryFocus)}>
                  Account connections
                </summary>
                <section {...stylex.props(s.utility)} aria-label="Account connections">
                  <p {...stylex.props(s.utilityDescription)}>
                    Link a read-only SimpleFIN connection to import account activity and reconcile
                    it in Accounts.
                  </p>
                  <div>
                    <Link href="/accounts#connections" {...stylex.props(s.quietLink)}>
                      Open account connections
                    </Link>
                  </div>
                </section>
              </details>
            ) : null}
            <details {...stylex.props(s.utilitiesDisclosure)}>
              <summary {...stylex.props(s.utilitiesSummary, s.utilitiesSummaryFocus)}>
                Patch model
              </summary>
              <div {...stylex.props(s.utilities)}>
                <PatchModelSettings embedded />
              </div>
            </details>
            <details {...stylex.props(s.utilitiesDisclosure)}>
              <summary {...stylex.props(s.utilitiesSummary, s.utilitiesSummaryFocus)}>
                Device & access settings
              </summary>
              <div {...stylex.props(s.utilities)}>
                {record.role === "owner" ? (
                  <HouseholdSharingSettings householdId={record.householdId} owner />
                ) : null}
                <section {...stylex.props(s.utility)} aria-label="Reminders and updates">
                  <PushDeviceControls />
                  <PwaUpdateControls />
                </section>
                <section {...stylex.props(s.utility)} aria-label="Offline plan">
                  <OfflineDeviceControls />
                </section>
                <div {...stylex.props(s.utility, s.agents)}>
                  <AgentGrantsSettings
                    headingContext="embedded"
                    key={`${record.householdId}:${record.role}`}
                    owner={record.role === "owner"}
                  />
                </div>
              </div>
            </details>
          </Stack>
        ) : error ? null : (
          <p role="status">Opening your household…</p>
        )}
      </div>
      <RouteAssistant
        help={record?.completion ? planBasicsHelp : setupHelp}
        available={Boolean(record && !error)}
      />
    </main>
  );
}
export default function SetupRoute() {
  return <SetupContent />;
}
