"use client";
import { planHelp } from "./plan-help";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { flushSync } from "react-dom";
import { useSearchParams } from "next/navigation";
import { SignInAction } from "./sign-in-action";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { InvestmentDecisionChoice } from "../../packages/domain/src/investment-decisions";
import type { PreparedInvestmentRuleCandidate } from "../../packages/domain/src/prepared-investment-rule-candidates";
import {
  evaluateSellRule,
  summarizeInvestmentLot,
} from "../../packages/domain/src/investment-rules";
import {
  InvestmentDecisionRecorder,
  InvestmentDecisionHistory,
} from "../../packages/ui/investment-decision-record";
import { view, type ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";

import {
  createInvestmentClient,
  investmentsView,
  type HouseholdInvestmentsRecord,
} from "../../packages/data/src/investment-client";
import {
  createLedgerClient,
  type HouseholdLedgerRecord,
} from "../../packages/data/src/ledger-client";
import {
  createTaxAssumptionsClient,
  taxAssumptionsView,
  type HouseholdTaxAssumptionsRecord,
} from "../../packages/data/src/tax-assumptions-client";
import { InvestmentDecision } from "../../packages/ui/investment-decision";
import { formatQuantity } from "../../packages/ui/investment-decision";
import {
  ManualLotEditor,
  ManualObservedQuoteEditor,
  InvestmentRuleEditor,
  type InvestmentRuleEditorValue,
  type ManualLotEditorValue,
  type ManualObservedQuoteEditorValue,
} from "../../packages/ui/investment-fields";
import { type TaxLotMetadataEditorValue } from "../../packages/ui/tax-lot-fields";
import { TaxLotDetails } from "./tax-lot-details";
import { Button, Cluster, FieldGroup, ReviewRow, Surface } from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { HouseholdShell } from "./household-shell";
import { RouteAssistant } from "./route-assistant";
import { InvestmentPriceLadder } from "./investment-price-ladder";
import { PortfolioHoldingMix } from "./portfolio-holding-mix";
import { InvestmentMarketSource } from "./investment-market-source";
import { MarketPanel } from "./market-panel";
import { styles } from "./investments-page.stylex";
import { GoalPolicyPanel } from "./goal-policy-panel";
import { SaleEstimatePanel } from "./sale-estimate-panel";
import { TaxAssumptionsPanel } from "./tax-assumptions-panel";
import { Reveal } from "../../packages/ui/page-reveal";
import { RobinhoodActivityReview } from "./robinhood-activity-review";
import { PreparedInvestmentRules } from "./prepared-investment-rules";

const emptyLot: ManualLotEditorValue = {
  assetId: "",
  acquiredOn: "",
  currency: "",
  quantity: "",
  costBasisMinor: null,
};

const emptyQuote = (assetId: string): ManualObservedQuoteEditorValue => ({
  assetId,
  unitPrice: "",
  observedAt: "",
  source: "",
  delayed: false,
});

const investmentsHelp = {
  ...planHelp,
  description: "I can explain your saved investment conditions and mortgage coverage.",
  suggestions: [
    { label: "Investment signals", prompt: "Explain my investment signals" },
    {
      label: "Mortgage coverage",
      prompt: "How do my investments cover my mortgage?",
    },
  ],
};

const emptyRule: InvestmentRuleEditorValue = {
  kind: "",
  threshold: "",
  multiple: "",
  reviewFractionPercent: "",
};

const emptyTaxMetadata: TaxLotMetadataEditorValue = {
  accountId: "",
  assetTaxProfile: "unknown",
  adjustedCostBasisMinor: null,
  source: "",
  holdingPeriodEvidence: null,
};

type Editor = "lot" | "quote" | "rule" | "tax" | null;
type RequestIdentity = Readonly<{ requestId: string; id: string }>;
type HouseholdLedgerAccountsRecord = Pick<
  HouseholdLedgerRecord,
  "__typename" | "id" | "householdId" | "role" | "accounts"
>;

const ledgerAccountsView = view<HouseholdLedgerAccountsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  accounts: true,
});

function InvestmentsContent({ lotId, ruleId }: { lotId: string | null; ruleId: string | null }) {
  const [assumptionsVersion, setAssumptionsVersion] = useState(0);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [showGoals, setShowGoals] = useState(false);
  const [showRobinhoodReview, setShowRobinhoodReview] = useState(false);
  const robinhoodReviewTrigger = useRef<HTMLButtonElement>(null);
  const holdingDecisionRef = useRef<HTMLDivElement>(null);
  const quoteEditorRef = useRef<HTMLDivElement>(null);
  const ruleEditorRef = useRef<HTMLDivElement>(null);
  const ruleEditorFocusPending = useRef(false);
  const handoffFocusPending = useRef(false);
  const [handoffFocusVersion, setHandoffFocusVersion] = useState(0);
  const marketSourceDetailsId = "investment-market-source-details";
  const [marketSourceDisclosure, setMarketSourceDisclosure] = useState<Readonly<{
    lotId: string;
    open: boolean;
  }> | null>(null);
  const [robinhoodHandoffStatus, setRobinhoodHandoffStatus] = useState<string | null>(null);
  const [goalsVersion, setGoalsVersion] = useState(0);
  const [client] = useState(createInvestmentClient);
  const [ledgerClient] = useState(createLedgerClient);
  const [taxAssumptionsClient] = useState(createTaxAssumptionsClient);
  const [record, setRecord] = useState<HouseholdInvestmentsRecord | null>(null);
  const [freshnessNow, setFreshnessNow] = useState(() => Date.now());
  const evaluatedDisplayTime = record
    ? Math.max(freshnessNow, Date.parse(record.evaluatedAt))
    : freshnessNow;
  const [ledgerAccounts, setLedgerAccounts] = useState<HouseholdLedgerRecord["accounts"]>([]);
  const [taxAssumptions, setTaxAssumptions] = useState<
    HouseholdTaxAssumptionsRecord["assumptions"]
  >([]);
  const [ledgerLoadError, setLedgerLoadError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestedLotId, setSelectedLotId] = useState<string | null>(null);
  const selectedLotId = record?.book.lots.some(({ lot }) => lot.id === requestedLotId)
    ? requestedLotId
    : (record?.book.lots[0]?.lot.id ?? null);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [pending, setPending] = useState(false);
  const [lotValue, setLotValue] = useState(emptyLot);
  const [quoteValue, setQuoteValue] = useState<ManualObservedQuoteEditorValue>(emptyQuote(""));
  const [ruleValue, setRuleValue] = useState<InvestmentRuleEditorValue>(emptyRule);
  const [taxMetadataValue, setTaxMetadataValue] =
    useState<TaxLotMetadataEditorValue>(emptyTaxMetadata);
  const lotRequest = useRef<RequestIdentity | null>(null);
  const quoteRequest = useRef<RequestIdentity | null>(null);
  const ruleRequest = useRef<RequestIdentity | null>(null);
  const decisionRequest = useRef<RequestIdentity | null>(null);
  const taxMetadataRequest = useRef<RequestIdentity | null>(null);
  const stageRuleReviewRequest = useRef<Readonly<{
    expectedStageId: string | null;
    requestId: string;
  }> | null>(null);
  const investmentRefreshSerial = useRef(0);
  const [decisionValue, setDecisionValue] = useState<{
    choice: InvestmentDecisionChoice | "";
    note: string;
  }>({ choice: "", note: "" });
  const resetDecision = () => {
    setDecisionValue({ choice: "", note: "" });
    decisionRequest.current = null;
  };

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      setLoadError(null);
      const response = await fetch("/api/session", {
        cache: "no-store",
        signal,
      });
      if (signal?.aborted) return;
      setNeedsSignIn(response.status === 401);
      if (!response.ok)
        throw new Error(
          response.status === 401
            ? "Sign in to open investments."
            : response.status === 403
              ? "Your account needs household access."
              : "Investments are temporarily unavailable.",
        );
      const session = (await response.json()) as { householdId?: unknown };
      if (signal?.aborted) return;
      if (typeof session.householdId !== "string") {
        throw new Error("The household session is incomplete.");
      }
      const refs = await client.request(
        {
          investments: {
            args: { householdId: session.householdId },
            view: investmentsView,
          },
        },
        { mode: "network-only" },
      );
      const snapshot = await client.readView<
        HouseholdInvestmentsRecord,
        ViewSelection<typeof investmentsView>,
        typeof investmentsView
      >(investmentsView, refs.investments);
      if (signal?.aborted) return;
      setRecord(snapshot.data);
      try {
        const ledgerRefs = await ledgerClient.request(
          {
            ledger: {
              args: { householdId: session.householdId },
              view: ledgerAccountsView,
            },
          },
          { mode: "network-only" },
        );
        const ledgerSnapshot = await ledgerClient.readView<
          HouseholdLedgerAccountsRecord,
          ViewSelection<typeof ledgerAccountsView>,
          typeof ledgerAccountsView
        >(ledgerAccountsView, ledgerRefs.ledger);
        if (signal?.aborted) return;
        setLedgerAccounts(ledgerSnapshot.data.accounts);
        setLedgerLoadError(null);
      } catch (reason) {
        if (signal?.aborted) return;
        setLedgerAccounts([]);
        setLedgerLoadError(messageFrom(reason, "Accounts could not be loaded for tax details."));
      }
      try {
        const assumptionsRefs = await taxAssumptionsClient.request(
          {
            taxAssumptions: {
              args: { householdId: session.householdId },
              view: taxAssumptionsView,
            },
          },
          { mode: "network-only" },
        );
        const assumptionsSnapshot = await taxAssumptionsClient.readView<
          HouseholdTaxAssumptionsRecord,
          ViewSelection<typeof taxAssumptionsView>,
          typeof taxAssumptionsView
        >(taxAssumptionsView, assumptionsRefs.taxAssumptions);
        if (!signal?.aborted) setTaxAssumptions(assumptionsSnapshot.data.assumptions);
      } catch {
        if (!signal?.aborted) setTaxAssumptions([]);
      }
      return snapshot.data;
    },
    [client, ledgerClient, taxAssumptionsClient],
  );

  const reloadWithError = useCallback(
    (signal?: AbortSignal) => {
      void reload(signal).catch((reason) => {
        if (signal?.aborted) return;
        setRecord(null);
        setLoadError(messageFrom(reason, "Investments could not be loaded."));
      });
    },
    [reload],
  );

  const reviewImportedHoldings = useCallback(
    async (reportId: string, accountId: string, sourceLotCount: number) => {
      setShowRobinhoodReview(false);
      setRobinhoodHandoffStatus(null);
      try {
        const refreshed = await reload();
        if (!refreshed) throw new Error("The holdings refresh was interrupted.");
        const reportPrefix = `${reportId}:row:`;
        const reportLots = refreshed.book.lots.filter(({ lot }) => lot.id.startsWith(reportPrefix));
        const accountLots = refreshed.book.lots.filter(({ lot }) => {
          const metadata = refreshed.book.taxLotMetadata.find(
            ({ metadata: saved }) => saved.lotId === lot.id,
          )?.metadata;
          return metadata?.accountId === accountId;
        });
        const chosen = reportLots[0] ?? accountLots[0];
        if (!chosen) {
          setRobinhoodHandoffStatus(
            sourceLotCount > 0
              ? "No holdings remain active in this brokerage account. The report’s holdings may have been fully sold."
              : "This report added no active holdings to review.",
          );
          return;
        }

        handoffFocusPending.current = true;
        setHandoffFocusVersion((version) => version + 1);
        setMarketSourceDisclosure(null);
        setSelectedLotId(chosen.lot.id);
        setSelectedRuleId(null);
        resetDecision();
        taxMetadataRequest.current = null;
        setEditor(null);
        setActionError(null);
        const isReportLot = chosen.lot.id.startsWith(reportPrefix);
        const taxMetadata = refreshed.book.taxLotMetadata.find(
          ({ metadata }) => metadata.lotId === chosen.lot.id,
        )?.metadata;
        const summary = refreshed.lotSummaries.find(
          ({ lot }) => lot.lot.id === chosen.lot.id,
        )?.summary;
        const nextSteps = [
          !taxMetadata || taxMetadata.assetTaxProfile === "unknown"
            ? "Review tax details before using it for after-tax mortgage coverage."
            : null,
          !summary?.quote ? "Add a current market price before comparing its value." : null,
        ].filter((message): message is string => message !== null);
        setRobinhoodHandoffStatus(
          [
            isReportLot
              ? null
              : "This report has no remaining active lots; showing a holding from the same brokerage account.",
            ...nextSteps,
          ]
            .filter((message): message is string => message !== null)
            .join(" ") || "Imported holding selected.",
        );
      } catch {
        setRobinhoodHandoffStatus(
          "Holdings could not be refreshed. Reload investments to review the imported lot.",
        );
      }
    },
    [reload],
  );

  useEffect(() => {
    const controller = new AbortController();
    reloadWithError(controller.signal);
    return () => {
      controller.abort();
    };
  }, [reloadWithError]);

  // Saved evaluations are snapshots. Re-evaluate their display freshness as
  // time passes without refetching or changing any editor draft.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") setFreshnessNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVisibility);
    const expiries = [
      ...(record?.lotSummaries ?? []).flatMap(({ summary, quoteMaxAgeSeconds }) =>
        summary.quote?.observedAt
          ? [Date.parse(summary.quote.observedAt) + quoteMaxAgeSeconds * 1000 + 1]
          : [],
      ),
      ...(record?.ruleEvaluations ?? []).flatMap(({ evaluation, quoteMaxAgeSeconds }) =>
        evaluation.operands.quote?.observedAt
          ? [Date.parse(evaluation.operands.quote.observedAt) + quoteMaxAgeSeconds * 1000 + 1]
          : [],
      ),
    ];
    const nextExpiry = Math.min(...expiries.filter((instant) => instant > evaluatedDisplayTime));
    const timer =
      Number.isFinite(nextExpiry) && document.visibilityState === "visible"
        ? window.setTimeout(
            () => setFreshnessNow(Date.now()),
            Math.max(0, nextExpiry - evaluatedDisplayTime),
          )
        : undefined;
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [record, evaluatedDisplayTime]);

  useEffect(() => {
    const householdId = record?.householdId;
    if (!householdId || editor !== null || pending) return;
    let active = true;
    let running = false;
    let timer: number | undefined;
    const refresh = async () => {
      if (!active || running || document.visibilityState !== "visible") return;
      running = true;
      const serial = ++investmentRefreshSerial.current;
      try {
        const refs = await client.request(
          { investments: { args: { householdId }, view: investmentsView } },
          { mode: "network-only" },
        );
        const result = await client.readView<
          HouseholdInvestmentsRecord,
          ViewSelection<typeof investmentsView>,
          typeof investmentsView
        >(investmentsView, refs.investments);
        if (!active || serial !== investmentRefreshSerial.current) return;
        if (result.data.householdId !== householdId) {
          setRecord(null);
          setLoadError("Household access changed. Reload investments to continue.");
          return;
        }
        setRecord(result.data);
      } catch {
        // Keep the last authorized snapshot; quote expiry still applies locally.
      } finally {
        running = false;
      }
    };
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (!active || document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        void refresh().finally(schedule);
      }, 60_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh().finally(schedule);
      } else if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    void refresh().finally(schedule);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      investmentRefreshSerial.current += 1;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [client, record?.householdId, editor, pending]);

  const closeEditor = () => {
    setEditor(null);
    setActionError(null);
  };
  const selectLot = (id: string) => {
    if (pending) return;
    setMarketSourceDisclosure(null);
    setSelectedLotId(id);
    setSelectedRuleId(record?.book.rules.find(({ rule }) => rule.lotId === id)?.rule.id ?? null);
    resetDecision();
    taxMetadataRequest.current = null;
    closeEditor();
  };
  const fail = (reason: unknown) => {
    const message = messageFrom(reason, "Investment changes could not be saved.");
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
  };

  const discardImportedRuleReview = async () => {
    if (!record?.pendingRuleReview || !owner || pending) return;
    const expectedStageId = record.pendingRuleReview.id;
    if (stageRuleReviewRequest.current?.expectedStageId !== expectedStageId) {
      stageRuleReviewRequest.current = { expectedStageId, requestId: crypto.randomUUID() };
    }
    setPending(true);
    setActionError(null);
    try {
      const result = await client.mutations.investment.stageRuleReview({
        input: {
          householdId: record.householdId,
          requestId: stageRuleReviewRequest.current.requestId,
          expectedStageId,
          candidates: null,
        },
        view: investmentsView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("Imported conditions were not discarded.");
      setRecord(result.result);
      stageRuleReviewRequest.current = null;
    } catch (reason) {
      try {
        fail(reason);
      } catch {
        // The disclosure renders the action error; the saved stage remains available for retry.
      }
    } finally {
      setPending(false);
    }
  };

  const useImportedRuleThreshold = (
    candidate: PreparedInvestmentRuleCandidate,
    trigger: Extract<
      PreparedInvestmentRuleCandidate["triggers"][number],
      { kind: "cost-basis-multiple" }
    >,
    lotId: string,
  ) => {
    if (pending || readOnly || trigger.multipleBasisPoints <= 0 || trigger.saleBasisPoints <= 0)
      return;
    const currentCandidate = record?.pendingRuleReview?.candidates.find(
      (current) => current.sourceKey === candidate.sourceKey,
    );
    if (
      !currentCandidate ||
      currentCandidate !== candidate ||
      !currentCandidate.triggers.some((currentTrigger) => currentTrigger === trigger) ||
      requestedLotId !== lotId ||
      !record?.book.lots.some(({ lot }) => lot.id === lotId)
    )
      return;
    setSelectedLotId(lotId);
    setSelectedRuleId(null);
    resetDecision();
    taxMetadataRequest.current = null;
    setEditor("rule");
    setRuleValue({
      kind: "cost-basis-multiple",
      threshold: "",
      multiple: formatScaledInteger(trigger.multipleBasisPoints, 4),
      reviewFractionPercent: formatScaledInteger(trigger.saleBasisPoints, 2),
    });
    ruleRequest.current = newRequest("rule");
    ruleEditorFocusPending.current = true;
    setActionError(null);
  };

  const selectedLot = record?.book.lots.find((item) => item.lot.id === selectedLotId)?.lot;
  const savedSummary = record?.lotSummaries.find((item) => item.lot.lot.id === selectedLotId);
  const selectedTaxMetadata = record?.book.taxLotMetadata.find(
    (item) => item.metadata.lotId === selectedLotId,
  );
  const selectedRules =
    record?.book.rules.filter((item) => item.rule.lotId === selectedLotId) ?? [];
  const selectedRule = selectedRules.find((item) => item.rule.id === selectedRuleId);
  const selectedEvaluationRecord = record?.ruleEvaluations.find(
    (item) => item.rule.rule.id === selectedRuleId,
  );
  const selectedEvaluation = selectedEvaluationRecord?.evaluation;
  const selectedSummary =
    record && selectedLot && savedSummary
      ? summarizeInvestmentLot({
          lot: selectedLot,
          quote: savedSummary.summary.quote ?? undefined,
          evaluatedAt: new Date(evaluatedDisplayTime).toISOString(),
          maxAgeSeconds: savedSummary.quoteMaxAgeSeconds,
        })
      : savedSummary?.summary;
  const displayedEvaluation =
    record && selectedLot && selectedEvaluationRecord
      ? evaluateSellRule({
          rule: selectedEvaluationRecord.rule.rule,
          lot: selectedLot,
          quote: selectedEvaluation?.operands.quote ?? undefined,
          evaluatedAt: new Date(evaluatedDisplayTime).toISOString(),
          maxAgeSeconds: selectedEvaluationRecord.quoteMaxAgeSeconds,
        })
      : selectedEvaluation;
  const holdingOptions = record ? optionsForLots(record.book.lots) : [];
  const readOnly = record?.role === "read-only";
  const owner = record?.role === "owner";
  const marketSourceOpen =
    marketSourceDisclosure?.lotId === selectedLotId && marketSourceDisclosure.open;

  useEffect(() => {
    if (editor !== "quote") return;
    const frame = window.requestAnimationFrame(() => {
      const target = quoteEditorRef.current;
      target?.scrollIntoView({ block: "nearest", behavior: "auto" });
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editor]);

  useLayoutEffect(() => {
    if (editor !== "rule" || !ruleEditorFocusPending.current || !selectedLotId) return;
    const target = ruleEditorRef.current;
    if (!target) return;
    ruleEditorFocusPending.current = false;
    target.scrollIntoView({ block: "nearest", behavior: "auto" });
    target.focus({ preventScroll: true });
  }, [editor, selectedLotId, selectedRuleId]);

  useEffect(() => {
    if (!marketSourceOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const details = document.getElementById(marketSourceDetailsId);
      const summary = details?.querySelector("summary");
      details?.scrollIntoView({ block: "nearest", behavior: "auto" });
      summary?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [marketSourceOpen, selectedLotId]);

  const beginLot = () => {
    setLotValue(emptyLot);
    lotRequest.current = null;
    setActionError(null);
    setEditor("lot");
  };
  const beginQuote = () => {
    if (!selectedLot) return;
    setQuoteValue(emptyQuote(selectedLot.assetId));
    quoteRequest.current = null;
    setActionError(null);
    setEditor("quote");
    resetDecision();
  };
  const openMarketSource = () => {
    if (!selectedLot) return;
    setMarketSourceDisclosure({ lotId: selectedLot.id, open: true });
  };
  const beginRule = () => {
    if (!selectedLot) return;
    setRuleValue(emptyRule);
    ruleRequest.current = newRequest("rule");
    setActionError(null);
    setSelectedRuleId(null);
    ruleEditorFocusPending.current = true;
    setEditor("rule");
    resetDecision();
  };
  const beginTaxDetails = () => {
    if (!selectedLot || pending) return;
    setTaxMetadataValue(
      selectedTaxMetadata ? taxMetadataValueFrom(selectedTaxMetadata.metadata) : emptyTaxMetadata,
    );
    taxMetadataRequest.current = null;
    setActionError(null);
    setEditor("tax");
    resetDecision();
  };
  const editRule = () => {
    if (pending || !selectedRule) return;
    setRuleValue(ruleValueFrom(selectedRule.rule));
    ruleRequest.current = null;
    ruleEditorFocusPending.current = true;
    setActionError(null);
    setEditor("rule");
    resetDecision();
  };
  const clearSelection = () => {
    if (pending) return;
    setSelectedLotId(null);
    setSelectedRuleId(null);
    setMarketSourceDisclosure(null);
    taxMetadataRequest.current = null;
    closeEditor();
  };

  useEffect(() => {
    const lots = record?.book.lots ?? [];
    if (requestedLotId === null) {
      const initialLot = lots.find(({ lot }) => lot.id === lotId) ?? lots[0];
      if (initialLot) {
        setSelectedLotId(initialLot.lot.id);
        const rules =
          record?.book.rules.filter(({ rule }) => rule.lotId === initialLot.lot.id) ?? [];
        setSelectedRuleId(
          (rules.find(({ rule }) => rule.id === ruleId) ?? rules[0])?.rule.id ?? null,
        );
      }
      return;
    }
    if (lots.some(({ lot }) => lot.id === requestedLotId)) return;

    // A refreshed record can remove the selected lot. Recover to a stable
    // remaining holding instead of leaving the route on an empty review state.
    setSelectedRuleId(null);
    setEditor(null);
    setActionError(null);
    setDecisionValue({ choice: "", note: "" });
    decisionRequest.current = null;
    taxMetadataRequest.current = null;
    setSelectedLotId(lots[0]?.lot.id ?? null);
  }, [record, requestedLotId, lotId, ruleId]);

  useLayoutEffect(() => {
    if (!handoffFocusPending.current || !selectedLotId) return;
    const target = holdingDecisionRef.current;
    if (!target) return;
    handoffFocusPending.current = false;
    target.scrollIntoView({ block: "start", behavior: "auto" });
    target.focus({ preventScroll: true });
  }, [record, selectedLotId, handoffFocusVersion]);

  return (
    <HouseholdShell
      title="Investment decisions"
      header={
        record && !loadError ? (
          <Cluster>
            <Button disabled={readOnly || pending} onClick={beginLot}>
              Add lot
            </Button>
            {!readOnly ? (
              <Button
                ref={robinhoodReviewTrigger}
                variant="secondary"
                disabled={pending}
                aria-expanded={showRobinhoodReview}
                onClick={() => setShowRobinhoodReview((value) => !value)}
              >
                Review Robinhood CSV
              </Button>
            ) : null}
            <Button
              variant="secondary"
              aria-expanded={showAssumptions}
              onClick={() => setShowAssumptions(!showAssumptions)}
            >
              Tax assumptions
            </Button>
            <Button
              variant="secondary"
              aria-expanded={showGoals}
              onClick={() => setShowGoals(!showGoals)}
            >
              Goals
            </Button>
          </Cluster>
        ) : undefined
      }
    >
      {loadError ? (
        <FieldGroup legend="Let’s reconnect" description={loadError}>
          {needsSignIn ? (
            <SignInAction />
          ) : (
            <Button onClick={() => reloadWithError()}>Reload investments</Button>
          )}
        </FieldGroup>
      ) : !record ? (
        <PendingSignal />
      ) : (
        <>
          <section id="bitcoin-market" aria-label="Bitcoin market">
            <MarketPanel />
          </section>
          {showRobinhoodReview && !readOnly ? (
            <Reveal shine>
              <RobinhoodActivityReview
                householdId={record.householdId}
                onActivated={reloadWithError}
                onReviewImportedHoldings={(reportId, accountId, sourceLotCount) => {
                  void reviewImportedHoldings(reportId, accountId, sourceLotCount);
                }}
                accounts={ledgerAccounts.filter(
                  (account) => account.kind === "investment" && account.currency === "USD",
                )}
                onClose={() => {
                  setShowRobinhoodReview(false);
                  robinhoodReviewTrigger.current?.focus();
                }}
              />
            </Reveal>
          ) : null}
          {robinhoodHandoffStatus ? (
            <p role="status" {...stylex.props(styles.notice)}>
              {robinhoodHandoffStatus}
            </p>
          ) : null}
          {showGoals ? (
            <Reveal shine>
              <GoalPolicyPanel
                householdId={record.householdId}
                currencies={[...new Set(ledgerAccounts.map((account) => account.currency))]}
                onSaved={() => setGoalsVersion((version) => version + 1)}
              />
            </Reveal>
          ) : null}
          {showAssumptions ? (
            <Reveal shine>
              <TaxAssumptionsPanel
                onSaved={() => {
                  setAssumptionsVersion((version) => version + 1);
                  reloadWithError();
                }}
                householdId={record.householdId}
                accounts={ledgerAccounts}
              />
            </Reveal>
          ) : null}
          {readOnly ? (
            <p {...stylex.props(styles.notice)}>
              You can review these investment records. An owner or editor can add lots,
              observations, and rules.
            </p>
          ) : null}
          {owner && record.pendingRuleReview ? (
            <PreparedInvestmentRules
              key={record.pendingRuleReview.id}
              candidates={record.pendingRuleReview.candidates}
              holdings={holdingOptions}
              disabled={pending}
              discardPending={pending}
              error={actionError}
              onSelectHolding={selectLot}
              onUseThreshold={useImportedRuleThreshold}
              onDiscard={() => void discardImportedRuleReview()}
            />
          ) : null}
          {editor === "lot" ? (
            <ManualLotEditor
              lotId={lotRequest.current?.id ?? "lot:pending"}
              pending={pending}
              readOnly={readOnly}
              value={lotValue}
              onChange={(value) => {
                setLotValue(value);
                lotRequest.current = null;
              }}
              onSubmit={async (lot) => {
                setPending(true);
                try {
                  lotRequest.current ??= newRequest("lot");
                  const result = await client.mutations.investment.saveLot({
                    input: {
                      householdId: record.householdId,
                      requestId: lotRequest.current.requestId,
                      lot: { ...lot, id: lotRequest.current.id },
                    },
                    view: investmentsView,
                  });
                  if (result.error) fail(result.error);
                  if (!result.result) throw new Error("Lot save was not confirmed.");
                  setRecord(result.result);
                  setSelectedLotId(lotRequest.current.id);
                  setSelectedRuleId(null);
                  setLotValue(emptyLot);
                  lotRequest.current = null;
                  closeEditor();
                } finally {
                  setPending(false);
                }
              }}
            />
          ) : null}

          {record.book.lots.length === 0 ? (
            <Surface padding="md">
              <div {...stylex.props(styles.section)}>
                <h2 {...stylex.props(styles.heading)}>First holding</h2>
                <p {...stylex.props(styles.notice)}>
                  Add one acquired lot with its exact quantity and total cost basis. Observed prices
                  and review conditions come after the lot is saved.
                </p>
                <Button disabled={readOnly || pending} onClick={beginLot}>
                  Add first lot
                </Button>
              </div>
            </Surface>
          ) : (
            <div {...stylex.props(styles.workspace)}>
              <div {...stylex.props(styles.holdingContext)}>
                <SelectField
                  disabled={pending}
                  label="Holding"
                  onChange={selectLot}
                  options={holdingOptions}
                  placeholder="Choose a holding"
                  value={selectedLotId ?? ""}
                />
              </div>

              {selectedLot && selectedSummary ? (
                <div
                  ref={holdingDecisionRef}
                  tabIndex={-1}
                  aria-label="Selected holding decision"
                  {...stylex.props(styles.section, styles.focusArea)}
                >
                  {editor === "tax" ? (
                    <>
                      {ledgerLoadError ? (
                        <p {...stylex.props(styles.alert)} role="alert">
                          {ledgerLoadError}
                        </p>
                      ) : null}
                      <Surface padding="lg" aria-label="Holding tax editor">
                        <div {...stylex.props(styles.taxWorkspace)}>
                          <div {...stylex.props(styles.section)}>
                            <header {...stylex.props(styles.taxHolding)}>
                              <h2 {...stylex.props(styles.heading)}>{selectedLot.assetId}</h2>
                              <p {...stylex.props(styles.taxQuantity)}>
                                {formatQuantity(selectedLot.quantity)} units
                              </p>
                            </header>
                            <TaxLotDetails
                              assumptions={taxAssumptions}
                              accounts={ledgerAccounts.map(({ id, name, currency }) => ({
                                id,
                                name,
                                currency,
                              }))}
                              error={actionError ?? undefined}
                              lot={selectedLot}
                              pending={pending}
                              readOnly={readOnly}
                              value={taxMetadataValue}
                              onCancel={closeEditor}
                              onChange={(value) => {
                                setTaxMetadataValue(value);
                                taxMetadataRequest.current = null;
                                setActionError(null);
                              }}
                              onSubmit={async (metadata) => {
                                setPending(true);
                                try {
                                  taxMetadataRequest.current ??= newRequest("tax-lot-metadata");
                                  const saved =
                                    await client.mutations.investment.saveTaxLotMetadata({
                                      input: {
                                        householdId: record.householdId,
                                        requestId: taxMetadataRequest.current.requestId,
                                        expectedRevision: selectedTaxMetadata?.revision ?? 0,
                                        metadata,
                                      },
                                      view: investmentsView,
                                    });
                                  if (saved.error) fail(saved.error);
                                  if (!saved.result)
                                    throw new Error("Tax details were not confirmed.");
                                  setRecord(saved.result);
                                  setTaxMetadataValue(emptyTaxMetadata);
                                  taxMetadataRequest.current = null;
                                  closeEditor();
                                } finally {
                                  setPending(false);
                                }
                              }}
                            />
                          </div>
                          <aside {...stylex.props(styles.taxSaved)} aria-label="Saved lot details">
                            <h3 {...stylex.props(styles.heading)}>Saved tax details</h3>
                            {selectedTaxMetadata ? (
                              <dl {...stylex.props(styles.taxFacts)}>
                                <dt {...stylex.props(styles.taxTerm)}>Account</dt>
                                <dd {...stylex.props(styles.taxDefinition)}>
                                  {accountLabel(
                                    ledgerAccounts,
                                    selectedTaxMetadata.metadata.accountId,
                                  )}
                                </dd>
                                <dt {...stylex.props(styles.taxTerm)}>Adjusted basis</dt>
                                <dd {...stylex.props(styles.taxDefinition)}>
                                  {formatMoneyValue(selectedTaxMetadata.metadata.adjustedCostBasis)}
                                </dd>
                                <dt {...stylex.props(styles.taxTerm)}>Source</dt>
                                <dd {...stylex.props(styles.taxDefinition)}>
                                  {selectedTaxMetadata.metadata.source}
                                </dd>
                                <dt {...stylex.props(styles.taxTerm)}>Revision</dt>
                                <dd {...stylex.props(styles.taxDefinition)}>
                                  {selectedTaxMetadata.revision}
                                </dd>
                              </dl>
                            ) : (
                              <p {...stylex.props(styles.notice)}>
                                No tax details recorded for this lot.
                              </p>
                            )}
                          </aside>
                        </div>
                      </Surface>
                    </>
                  ) : null}

                  {editor !== "tax" ? (
                    <>
                      <div {...stylex.props(styles.firstScan)}>
                        <div {...stylex.props(styles.decisionLead)}>
                          {selectedRules.length > 1 ? (
                            <div {...stylex.props(styles.selection)}>
                              <SelectField
                                label="Review condition"
                                onChange={(id) => {
                                  setSelectedRuleId(id);
                                  resetDecision();
                                }}
                                options={selectedRules.map(({ rule }) => ({
                                  id: rule.id,
                                  label: ruleLabel(rule),
                                }))}
                                placeholder="Choose a saved condition"
                                disabled={pending}
                                value={selectedRuleId ?? ""}
                              />
                            </div>
                          ) : null}

                          {selectedRule && displayedEvaluation ? (
                            <InvestmentDecision
                              chart={
                                <InvestmentPriceLadder
                                  lot={selectedLot}
                                  quote={selectedSummary.quote}
                                  rule={selectedRule.rule}
                                />
                              }
                              saleBasis={
                                selectedEvaluationRecord?.saleEconomics
                                  ? {
                                      lotId: selectedEvaluationRecord.saleEconomics.lotId,
                                      allocatedBasis:
                                        selectedEvaluationRecord.saleEconomics.allocatedBasis,
                                      remainingBasis:
                                        selectedEvaluationRecord.saleEconomics.remainingBasis,
                                      revision:
                                        selectedEvaluationRecord.basisEvidence?.revision ?? null,
                                      source:
                                        selectedEvaluationRecord.basisEvidence?.source ?? null,
                                    }
                                  : undefined
                              }
                              evaluation={displayedEvaluation}
                              instrumentLabel={selectedLot.assetId}
                              lot={selectedLot}
                              onEditRule={readOnly ? undefined : editRule}
                              onManageMarketSource={openMarketSource}
                              onReviewLots={clearSelection}
                              onAddQuote={
                                readOnly || pending || editor === "quote" ? undefined : beginQuote
                              }
                              rule={selectedRule.rule}
                              summary={selectedSummary}
                            />
                          ) : (
                            <InvestmentDecision
                              chart={
                                <InvestmentPriceLadder
                                  lot={selectedLot}
                                  quote={selectedSummary.quote}
                                />
                              }
                              instrumentLabel={selectedLot.assetId}
                              lot={selectedLot}
                              hasReviewCondition={selectedRules.length > 0}
                              onAddReviewCondition={
                                readOnly || pending || editor === "rule" ? undefined : beginRule
                              }
                              onManageMarketSource={openMarketSource}
                              onAddQuote={
                                readOnly || pending || editor === "quote" ? undefined : beginQuote
                              }
                              onReviewLots={clearSelection}
                              summary={selectedSummary}
                            />
                          )}
                        </div>

                        <aside {...stylex.props(styles.portfolioSupport)}>
                          <PortfolioHoldingMix
                            record={record}
                            selectedLotId={selectedLot.id}
                            currency={selectedLot.costBasis.currency}
                            evaluatedAt={new Date(evaluatedDisplayTime).toISOString()}
                            disabled={pending}
                            onSelectLot={selectLot}
                          />
                        </aside>
                      </div>

                      {selectedLot ? (
                        <InvestmentMarketSource
                          key={`${selectedLot.id}:${selectedLot.costBasis.currency}`}
                          id={marketSourceDetailsId}
                          open={marketSourceOpen}
                          onOpenChange={(open) =>
                            setMarketSourceDisclosure(open ? { lotId: selectedLot.id, open } : null)
                          }
                          assetId={selectedLot.assetId}
                          currency={selectedLot.costBasis.currency}
                        />
                      ) : null}

                      {selectedLot && !editor ? (
                        <SaleEstimatePanel
                          key={`${selectedLot.id}:${selectedRule?.rule.id ?? "no-rule"}:${selectedRule?.revision ?? "no-revision"}:${savedSummary?.quoteId ?? "no-quote"}:${selectedTaxMetadata?.revision ?? "no-tax-metadata"}:${assumptionsVersion}:${goalsVersion}`}
                          onConfigureGoals={() => {
                            flushSync(() => setShowGoals(true));
                            document.getElementById("goal-policy")?.focus();
                          }}
                          onReviewAssumptions={() => {
                            flushSync(() => setShowAssumptions(true));
                            document.getElementById("tax-assumptions")?.focus();
                          }}
                          ruleId={selectedRule?.rule.id ?? null}
                          expectedRuleRevision={selectedRule?.revision ?? null}
                          ruleProposalQuantity={
                            displayedEvaluation?.status === "met"
                              ? (displayedEvaluation.proposal?.quantity ?? null)
                              : null
                          }
                          lotQuantity={selectedLot.quantity}
                          quoteId={savedSummary?.quoteId ?? null}
                          canCalculate={Boolean(
                            savedSummary?.quoteId && selectedSummary.freshness === "fresh",
                          )}
                          canCalculateReason={
                            selectedSummary.freshness === "stale"
                              ? "Fresh price needed."
                              : !savedSummary?.quoteId
                                ? "Price needed."
                                : "Eligible price needed."
                          }
                          canRetain={!readOnly}
                          lotId={selectedLot.id}
                          currency={selectedLot.costBasis.currency}
                        />
                      ) : null}

                      {editor === "rule" ? (
                        <div
                          ref={ruleEditorRef}
                          tabIndex={-1}
                          aria-label="Review condition editor"
                          {...stylex.props(styles.section)}
                        >
                          <InvestmentRuleEditor
                            currency={selectedLot.costBasis.currency}
                            lotId={selectedLot.id}
                            pending={pending}
                            readOnly={readOnly}
                            ruleId={
                              selectedRule?.rule.id ?? ruleRequest.current?.id ?? "rule:pending"
                            }
                            submitLabel={
                              selectedRule ? "Save review condition" : "Add review condition"
                            }
                            value={ruleValue}
                            onChange={(value) => {
                              setRuleValue(value);
                              ruleRequest.current = null;
                            }}
                            onSubmit={async (rule) => {
                              setPending(true);
                              try {
                                ruleRequest.current ??= selectedRule
                                  ? {
                                      requestId: crypto.randomUUID(),
                                      id: selectedRule.rule.id,
                                    }
                                  : newRequest("rule");
                                const result = await client.mutations.investment.saveRule({
                                  input: {
                                    householdId: record.householdId,
                                    requestId: ruleRequest.current.requestId,
                                    expectedRevision: selectedRule?.revision ?? 0,
                                    rule: {
                                      ...rule,
                                      id: ruleRequest.current.id,
                                    },
                                  },
                                  view: investmentsView,
                                });
                                if (result.error) fail(result.error);
                                if (!result.result)
                                  throw new Error("Review condition save was not confirmed.");
                                setRecord(result.result);
                                setSelectedRuleId(ruleRequest.current.id);
                                setRuleValue(emptyRule);
                                ruleRequest.current = null;
                                closeEditor();
                              } finally {
                                setPending(false);
                              }
                            }}
                          />
                          <Button disabled={pending} onClick={closeEditor} variant="quiet">
                            Close form
                          </Button>
                          {actionError ? (
                            <p {...stylex.props(styles.alert)} role="alert">
                              {actionError} Reload investments before trying again.
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {editor === "quote" ? (
                        <div
                          ref={quoteEditorRef}
                          tabIndex={-1}
                          aria-label="Observed price editor"
                          {...stylex.props(styles.section)}
                        >
                          <ManualObservedQuoteEditor
                            currency={selectedLot.costBasis.currency}
                            pending={pending}
                            readOnly={readOnly}
                            value={quoteValue}
                            onChange={(value) => {
                              setQuoteValue(value);
                              quoteRequest.current = null;
                            }}
                            onSubmit={async (quote) => {
                              setPending(true);
                              try {
                                quoteRequest.current ??= newRequest("quote");
                                const result = await client.mutations.investment.appendQuote({
                                  input: {
                                    householdId: record.householdId,
                                    requestId: quoteRequest.current.requestId,
                                    id: quoteRequest.current.id,
                                    quote,
                                  },
                                  view: investmentsView,
                                });
                                if (result.error) fail(result.error);
                                if (!result.result)
                                  throw new Error("Observed price save was not confirmed.");
                                setRecord(result.result);
                                setQuoteValue(emptyQuote(selectedLot.assetId));
                                quoteRequest.current = null;
                                closeEditor();
                              } finally {
                                setPending(false);
                              }
                            }}
                          />
                          {actionError ? (
                            <p {...stylex.props(styles.alert)} role="alert">
                              {actionError} Reload investments before trying again.
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {!editor ? (
                        <details>
                          <summary>Optional decision journal</summary>
                          {selectedRule && selectedEvaluationRecord ? (
                            <details>
                              <summary>Record a decision</summary>
                              <InvestmentDecisionRecorder
                                {...decisionValue}
                                pending={pending}
                                readOnly={readOnly}
                                canConsiderSale={
                                  displayedEvaluation?.status === "met" &&
                                  displayedEvaluation.proposal !== null
                                }
                                onChange={(value) => {
                                  setDecisionValue(value);
                                  decisionRequest.current = null;
                                  setActionError(null);
                                }}
                                error={actionError ?? undefined}
                                onSubmit={async () => {
                                  if (!decisionValue.choice || pending || readOnly) return;
                                  setPending(true);
                                  try {
                                    decisionRequest.current ??= newRequest("decision");
                                    const saved = await client.mutations.investment.recordDecision({
                                      input: {
                                        householdId: record.householdId,
                                        requestId: decisionRequest.current.requestId,
                                        id: decisionRequest.current.id,
                                        ruleId: selectedRule.rule.id,
                                        expectedRuleRevision: selectedRule.revision,
                                        quoteId: selectedEvaluationRecord.quoteId,
                                        choice: decisionValue.choice,
                                        note: decisionValue.note,
                                      },
                                      view: investmentsView,
                                    });
                                    if (saved.error) fail(saved.error);
                                    if (!saved.result)
                                      throw new Error("The decision save was not confirmed.");
                                    setRecord(saved.result);
                                    resetDecision();
                                    setActionError(null);
                                  } finally {
                                    setPending(false);
                                  }
                                }}
                              />
                            </details>
                          ) : null}
                          <InvestmentDecisionHistory
                            decisions={record.decisions
                              .filter((item) => item.decision.lot.id === selectedLot.id)
                              .map((item) => item.decision)}
                          />
                        </details>
                      ) : null}
                    </>
                  ) : null}
                  {editor !== "tax" ? (
                    <div {...stylex.props(styles.actions)}>
                      {selectedRules.length && editor !== "rule" ? (
                        <Button
                          disabled={readOnly || pending}
                          variant="secondary"
                          onClick={beginRule}
                        >
                          Add review condition
                        </Button>
                      ) : null}
                      <Button
                        disabled={readOnly || pending}
                        variant="secondary"
                        onClick={beginTaxDetails}
                      >
                        Tax details
                      </Button>
                    </div>
                  ) : null}
                  {editor !== "tax" ? (
                    <Surface {...stylex.props(styles.evidenceSurface)} padding="md">
                      <ul {...stylex.props(styles.rows)}>
                        <ReviewRow
                          title="Tax details"
                          description={
                            selectedTaxMetadata ? (
                              <>
                                Account:{" "}
                                {accountLabel(
                                  ledgerAccounts,
                                  selectedTaxMetadata.metadata.accountId,
                                )}
                                {selectedTaxMetadata.metadata.holdingPeriodEvidence ? (
                                  <>
                                    <br />
                                    Declared eligible long-term on:{" "}
                                    {
                                      selectedTaxMetadata.metadata.holdingPeriodEvidence
                                        .eligibleLongTermOn
                                    }
                                  </>
                                ) : null}
                              </>
                            ) : (
                              "No tax details recorded for this lot."
                            )
                          }
                          amount={
                            selectedTaxMetadata
                              ? formatMoneyValue(selectedTaxMetadata.metadata.adjustedCostBasis)
                              : undefined
                          }
                          source={
                            selectedTaxMetadata ? (
                              <>
                                Source: <span>{selectedTaxMetadata.metadata.source}</span> ·
                                Revision {selectedTaxMetadata.revision}
                              </>
                            ) : undefined
                          }
                        />
                      </ul>
                    </Surface>
                  ) : null}
                  {editor && editor !== "tax" && editor !== "rule" ? (
                    <Button disabled={pending} onClick={closeEditor} variant="quiet">
                      Close form
                    </Button>
                  ) : null}
                  {actionError && editor !== "quote" && editor !== "rule" ? (
                    <p {...stylex.props(styles.alert)} role="alert">
                      {actionError} Reload investments before trying again.
                    </p>
                  ) : null}
                </div>
              ) : (
                <Surface padding="md">
                  <p {...stylex.props(styles.notice)}>
                    Choose a holding to review its observed price and condition.
                  </p>
                </Surface>
              )}
            </div>
          )}
        </>
      )}
      <RouteAssistant help={investmentsHelp} available={Boolean(record && !loadError)} />
    </HouseholdShell>
  );
}

function newRequest(prefix: string): RequestIdentity {
  const requestId = crypto.randomUUID();
  return { requestId, id: `${prefix}:${requestId}` };
}

function optionsForLots(lots: readonly HouseholdInvestmentsRecord["book"]["lots"][number][]) {
  const labels = lots.map(({ lot }) => holdingLabel(lot));
  const countByLabel = new Map<string, number>();
  for (const label of labels) {
    countByLabel.set(label, (countByLabel.get(label) ?? 0) + 1);
  }
  return lots.map(({ lot }, index) => {
    const label = labels[index]!;
    return {
      id: lot.id,
      label: countByLabel.get(label) === 1 ? label : `${label} · ${shortLotId(lot.id)}`,
    };
  });
}

function holdingLabel(lot: HouseholdInvestmentsRecord["book"]["lots"][number]["lot"]): string {
  return `${lot.assetId} · ${lot.acquiredOn} · ${formatQuantity(lot.quantity)} units`;
}

function taxMetadataValueFrom(
  metadata: HouseholdInvestmentsRecord["book"]["taxLotMetadata"][number]["metadata"],
): TaxLotMetadataEditorValue {
  return {
    accountId: metadata.accountId,
    assetTaxProfile: metadata.assetTaxProfile,
    adjustedCostBasisMinor: metadata.adjustedCostBasis.minor,
    source: metadata.source,
    holdingPeriodEvidence: metadata.holdingPeriodEvidence,
  };
}

function accountLabel(
  accounts: readonly HouseholdLedgerRecord["accounts"][number][],
  accountId: string,
): string {
  return accounts.find((account) => account.id === accountId)?.name ?? accountId;
}

function shortLotId(id: string): string {
  return id.length > 12 ? id.slice(-8) : id;
}

function ruleValueFrom(
  rule: HouseholdInvestmentsRecord["book"]["rules"][number]["rule"],
): InvestmentRuleEditorValue {
  if (rule.kind === "cost-basis-multiple") {
    return {
      kind: rule.kind,
      threshold: "",
      multiple: formatBps(rule.multipleBps, 4),
      reviewFractionPercent: formatBps(rule.sellFractionBps, 2),
    };
  }
  return {
    kind: rule.kind,
    threshold: formatPrice(rule.threshold),
    multiple: "",
    reviewFractionPercent: formatBps(rule.sellFractionBps, 2),
  };
}

function ruleLabel(rule: HouseholdInvestmentsRecord["book"]["rules"][number]["rule"]): string {
  const fraction = `${formatBps(rule.sellFractionBps, 2)}% review`;
  if (rule.kind === "price-above") {
    return `At or above ${formatPrice(rule.threshold)} · ${fraction}`;
  }
  if (rule.kind === "price-below") {
    return `At or below ${formatPrice(rule.threshold)} · ${fraction}`;
  }
  if (rule.kind === "cost-basis-multiple") {
    return `${formatBps(rule.multipleBps, 4)}× basis · ${fraction}`;
  }
  return `Saved condition · ${fraction}`;
}

function formatBps(value: number, scale: number): string {
  return formatScaledInteger(value, scale);
}

function formatScaledInteger(value: number, scale: number): string {
  const padded = String(value).padStart(scale + 1, "0");
  const whole = padded.slice(0, -scale) || "0";
  const fraction = padded.slice(-scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function formatPrice(price: { minorAtoms: string; scale: number; currency: string }): string {
  const digits =
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: price.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const scale = price.scale + digits;
  const absolute = BigInt(price.minorAtoms);
  const divisor = 10n ** BigInt(scale);
  const whole = absolute / divisor;
  const fraction = String(absolute % divisor)
    .padStart(scale, "0")
    .replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""}`;
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}

export default function InvestmentsPage() {
  const search = useSearchParams();
  const lotId = search.get("lot");
  const ruleId = search.get("rule");
  return <InvestmentsContent key={JSON.stringify([lotId, ruleId])} lotId={lotId} ruleId={ruleId} />;
}
