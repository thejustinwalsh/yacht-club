"use client";

import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { FixedQuantityDto } from "../../packages/domain/src/investment-rules";
import type { GeneratedSaleComparisonDto } from "../../packages/domain/src/generated-sale-comparison";
import { Button, Field, SaleOutcome, Surface } from "../../packages/ui";
import { CalendarDateField } from "../../packages/ui/date-picker";
import { MoneyField } from "../../packages/ui/money-field";
import { parseQuantity } from "../../packages/ui/investment-fields";
import { formatQuantity, formatUnitPrice } from "../../packages/ui/investment-decision";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { Reveal } from "../../packages/ui/page-reveal";
import { SaleGoalComparison } from "../../packages/ui/sale-goal-comparison";
import { SaleMortgageCoverage } from "../../packages/ui/sale-mortgage-coverage";
import { styles as estimateStyles } from "./sale-estimate-panel.stylex";
import { AdvisoryOrderPanel } from "./advisory-order-panel";

type ComparisonResponse =
  | Readonly<{
      comparison: GeneratedSaleComparisonDto | null;
      evidence: GeneratedSaleComparisonDto["evidence"] | null;
      result: GeneratedSaleComparisonDto["result"] | null;
      replayed?: boolean;
    }>
  | Readonly<{ status: "blocked"; reason: string }>;
type DisplayComparison = Readonly<{
  comparison: GeneratedSaleComparisonDto | null;
  evidence: GeneratedSaleComparisonDto["evidence"] | null;
  result: GeneratedSaleComparisonDto["result"] | null;
}>;

type SaleEstimatePanelProps = Readonly<{
  ruleId: string | null;
  expectedRuleRevision: number | null;
  ruleProposalQuantity: FixedQuantityDto | null;
  lotQuantity: FixedQuantityDto;
  quoteId: string | null;
  lotId: string;
  canCalculate: boolean;
  canCalculateReason: string;
  canRetain: boolean;
  currency: string;
  onReviewAssumptions: () => void;
  onConfigureGoals: () => void;
}>;

export function SaleEstimatePanel(props: SaleEstimatePanelProps) {
  const sourceKey = JSON.stringify([
    props.ruleId,
    props.expectedRuleRevision,
    props.ruleProposalQuantity,
    props.lotQuantity,
    props.quoteId,
    props.lotId,
    props.currency,
    props.canRetain,
  ]);
  return <SaleEstimatePanelContent key={sourceKey} {...props} />;
}

function SaleEstimatePanelContent({
  ruleId,
  expectedRuleRevision,
  ruleProposalQuantity,
  lotQuantity,
  quoteId,
  lotId,
  canCalculate,
  canCalculateReason,
  canRetain,
  currency,
  onReviewAssumptions,
  onConfigureGoals,
}: SaleEstimatePanelProps) {
  const [saleQuantityText, setSaleQuantityText] = useState("");
  const [quantitySource, setQuantitySource] = useState<"explicit" | "rule">("explicit");
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [saleOn, setSaleOn] = useState("");
  const [fees, setFees] = useState<string | null>(null);
  const [result, setResult] = useState<DisplayComparison | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [history, setHistory] = useState<readonly GeneratedSaleComparisonDto[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const requestIdentity = useRef<{ signature: string; requestId: string } | null>(null);

  useEffect(() => () => active.current?.abort(), []);
  const visibleHistory = history.filter((item) => item.input.lotId === lotId);
  const orderComparison = result?.comparison ?? visibleHistory[0];
  const completed = result?.result ?? null;
  const estimate = completed?.estimate ?? null;
  const economics = completed?.economics ?? null;

  useEffect(() => {
    const abort = new AbortController();
    void fetch("/api/investments/comparisons", { cache: "no-store", signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Recorded comparisons are temporarily unavailable.");
        const body = (await response.json()) as {
          comparisons?: readonly GeneratedSaleComparisonDto[];
        };
        if (!abort.signal.aborted)
          setHistory((previous) => {
            const merged = [...previous, ...(body.comparisons ?? [])];
            return merged.filter(
              (item, index) => merged.findIndex((candidate) => candidate.id === item.id) === index,
            );
          });
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          setHistoryError(
            reason instanceof Error
              ? reason.message
              : "Recorded comparisons are temporarily unavailable.",
          );
      });
    return () => abort.abort();
  }, [quoteId, lotId, historyAttempt]);

  const invalidate = () => {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setResult(null);
    setBlockedReason(null);
    setError(null);
  };

  const parsedQuantity = () => {
    const errors: Record<string, string> = {};
    const quantity = parseQuantity(saleQuantityText, errors);
    if (!quantity) return { quantity: null, error: errors.quantity ?? "Enter a sale quantity." };
    if (BigInt(quantity.atoms) <= 0n)
      return { quantity: null, error: "Sale quantity must be greater than zero." };
    if (!quantityAtMost(quantity, lotQuantity))
      return {
        quantity: null,
        error: "Sale quantity cannot exceed this lot’s recorded quantity.",
      };
    return { quantity, error: null };
  };

  const parsed = parsedQuantity();
  const quantityIsValid = parsed.quantity !== null;

  return (
    <Surface
      as="section"
      padding="md"
      role="group"
      aria-label="After-tax sale estimate"
      {...stylex.props(estimateStyles.root)}
    >
      <h2 {...stylex.props(estimateStyles.heading)}>After-tax sale estimate</h2>
      {completed ? (
        <Reveal shine>
          <div role="status" aria-label="Sale comparison result">
            <SaleOutcome
              economics={economics}
              estimate={estimate}
              provenance={
                result?.evidence
                  ? {
                      assumptionsRevision: result.evidence.assumptionsRevision,
                      metadataRevision: result.evidence.metadataRevision,
                      evaluatedAt: result.evidence.evaluatedAt,
                      saleOn: result.comparison?.input.saleOn ?? saleOn,
                    }
                  : null
              }
              taxSetupAction={
                <Button variant="secondary" onClick={onReviewAssumptions}>
                  Review tax assumptions
                </Button>
              }
              title={null}
            />
          </div>
        </Reveal>
      ) : blockedReason ? (
        <div role="status" aria-label="Sale comparison result">
          <SaleOutcome
            economics={null}
            estimate={null}
            blockedReasons={[blockedReason]}
            taxSetupAction={
              <Button variant="secondary" onClick={onReviewAssumptions}>
                Review tax assumptions
              </Button>
            }
            title={null}
          />
        </div>
      ) : null}
      {completed ? (
        <Reveal stage={1} shine>
          <div {...stylex.props(estimateStyles.consequences)}>
            {result?.evidence ? (
              <SaleMortgageCoverage evidence={result.evidence} result={completed} />
            ) : null}
            <SaleGoalComparison
              comparison={completed.goalComparison}
              preferredGoalId={result?.evidence?.savedMortgageCoverage?.policy?.goalId}
              onConfigure={onConfigureGoals}
            />
          </div>
        </Reveal>
      ) : null}
      {result?.comparison ? <OrderWorksheet comparison={result.comparison} /> : null}

      {!canCalculate ? (
        <p role="status" {...stylex.props(estimateStyles.availability)}>
          {canCalculateReason}
        </p>
      ) : null}

      {canCalculate ? (
        <form
          {...stylex.props(estimateStyles.form)}
          onSubmit={async (event) => {
            event.preventDefault();
            const validated = parsedQuantity();
            if (!validated.quantity) {
              setQuantityError(validated.error);
              return;
            }
            if (pending || fees === null || !quoteId || !canCalculate || !saleOn) return;
            const abort = new AbortController();
            active.current?.abort();
            active.current = abort;
            setPending(true);
            setError(null);
            setResult(null);
            setBlockedReason(null);
            try {
              const useRulePreset = quantitySource === "rule" && ruleId !== null;
              const inputSignature = JSON.stringify({
                ruleId: useRulePreset ? ruleId : null,
                expectedRuleRevision: useRulePreset ? expectedRuleRevision : null,
                saleQuantity: useRulePreset ? null : validated.quantity,
                quoteId,
                lotId,
                saleOn,
                fees: { minor: fees, currency },
              });
              if (requestIdentity.current?.signature !== inputSignature)
                requestIdentity.current = {
                  signature: inputSignature,
                  requestId: crypto.randomUUID(),
                };
              const response = await fetch("/api/investments/comparisons", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                cache: "no-store",
                signal: abort.signal,
                body: JSON.stringify({
                  requestId: requestIdentity.current.requestId,
                  ruleId: useRulePreset ? ruleId : null,
                  expectedRuleRevision: useRulePreset ? expectedRuleRevision : null,
                  ...(useRulePreset ? {} : { saleQuantity: validated.quantity }),
                  quoteId,
                  lotId,
                  saleOn,
                  fees: { minor: fees, currency },
                }),
              });
              const body = await response.json();
              if (!response.ok) throw Error(body.error ?? "Comparison unavailable.");
              const typed = body as ComparisonResponse;
              if ("status" in typed && typed.status === "blocked") {
                if (!abort.signal.aborted) setBlockedReason(typed.reason);
                return;
              }
              const comparison = "comparison" in typed ? typed.comparison : null;
              if (!abort.signal.aborted) {
                setResult({
                  comparison,
                  evidence: "evidence" in typed ? typed.evidence : null,
                  result: "result" in typed ? typed.result : null,
                });
                if (comparison)
                  setHistory((previous) => [
                    comparison,
                    ...previous.filter((item) => item.id !== comparison.id),
                  ]);
              }
            } catch (reason) {
              if (!abort.signal.aborted)
                setError(reason instanceof Error ? reason.message : "Comparison unavailable.");
            } finally {
              if (!abort.signal.aborted) setPending(false);
            }
          }}
        >
          <div {...stylex.props(estimateStyles.editorBody)}>
            <div {...stylex.props(estimateStyles.quantityRow)}>
              <Field
                label="Sale quantity"
                error={
                  quantityError ?? (saleQuantityText ? (parsed.error ?? undefined) : undefined)
                }
                required
              >
                <input
                  autoComplete="off"
                  inputMode="decimal"
                  aria-label="Sale quantity"
                  disabled={pending || !canCalculate}
                  value={saleQuantityText}
                  onChange={(event) => {
                    setSaleQuantityText(event.target.value);
                    setQuantitySource("explicit");
                    setQuantityError(null);
                    requestIdentity.current = null;
                    invalidate();
                  }}
                />
              </Field>
              <div {...stylex.props(estimateStyles.quantityActions)}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending || !canCalculate}
                  onClick={() => {
                    setSaleQuantityText(formatQuantity(lotQuantity).replaceAll(",", ""));
                    setQuantitySource("explicit");
                    setQuantityError(null);
                    requestIdentity.current = null;
                    invalidate();
                  }}
                >
                  Whole lot
                </Button>
                {ruleProposalQuantity && ruleId ? (
                  <Button
                    type="button"
                    variant="quiet"
                    disabled={pending || !canCalculate}
                    onClick={() => {
                      setSaleQuantityText(formatQuantity(ruleProposalQuantity).replaceAll(",", ""));
                      setQuantitySource("rule");
                      setQuantityError(null);
                      requestIdentity.current = null;
                      invalidate();
                    }}
                  >
                    Use rule quantity · {formatQuantity(ruleProposalQuantity)}
                  </Button>
                ) : null}
              </div>
            </div>
            <p {...stylex.props(estimateStyles.note)}>Up to {formatQuantity(lotQuantity)} units.</p>
            <div {...stylex.props(estimateStyles.fields)}>
              <CalendarDateField
                label="Planned sale date"
                value={saleOn}
                onChange={(value) => {
                  setSaleOn(value);
                  requestIdentity.current = null;
                  invalidate();
                }}
                required
                disabled={pending || !canCalculate}
              />
              <MoneyField
                label="Estimated fees"
                currency={currency}
                minor={fees}
                onChange={(value) => {
                  setFees(value);
                  requestIdentity.current = null;
                  invalidate();
                }}
                disabled={pending || !canCalculate}
              />
            </div>
            <p {...stylex.props(estimateStyles.note)}>
              {quantitySource === "rule" ? "Saved rule quantity selected. " : null}
              Fees are required; enter zero if none apply.
              {!canRetain ? " This result will not be added to recorded history." : null}
            </p>
            <Button
              type="submit"
              disabled={pending || !canCalculate || !saleOn || fees === null || !quantityIsValid}
            >
              {pending ? "Calculating…" : "Estimate after tax"}
            </Button>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" {...stylex.props(estimateStyles.availability)}>
          {error}
        </p>
      ) : null}
      {orderComparison ? (
        <AdvisoryOrderPanel
          key={orderComparison.id}
          comparison={orderComparison}
          canSave={canRetain}
        />
      ) : null}
      {visibleHistory.length > 0 ? (
        <details {...stylex.props(estimateStyles.history)}>
          <summary {...stylex.props(estimateStyles.summary)}>Recorded comparison history</summary>
          <p {...stylex.props(estimateStyles.note)}>
            Saved inputs and assumptions are preserved with each result.
          </p>
          {visibleHistory.map((item) => (
            <details key={item.id}>
              <summary {...stylex.props(estimateStyles.summary)}>
                Recorded comparison · {new Date(item.recordedAt).toLocaleString()} ·{" "}
                {item.input.saleOn}
              </summary>
              <SaleOutcome
                economics={item.result.economics}
                estimate={item.result.estimate}
                provenance={{
                  assumptionsRevision: item.evidence.assumptionsRevision,
                  metadataRevision: item.evidence.metadataRevision,
                  evaluatedAt: item.evidence.evaluatedAt,
                  saleOn: item.input.saleOn,
                }}
              />
              <SaleGoalComparison
                comparison={item.result.goalComparison}
                preferredGoalId={item.evidence.savedMortgageCoverage?.policy?.goalId}
                onConfigure={onConfigureGoals}
              />
              <SaleMortgageCoverage evidence={item.evidence} result={item.result} />
              <OrderWorksheet comparison={item} />
            </details>
          ))}
        </details>
      ) : null}
      {historyError ? (
        <p role="alert" {...stylex.props(estimateStyles.note)}>
          {historyError}{" "}
          <Button
            type="button"
            variant="quiet"
            onClick={() => {
              setHistoryError(null);
              setHistoryAttempt((value) => value + 1);
            }}
          >
            Retry history
          </Button>
        </p>
      ) : null}
    </Surface>
  );
}

function OrderWorksheet({ comparison }: Readonly<{ comparison: GeneratedSaleComparisonDto }>) {
  const [copyStatus, setCopyStatus] = useState("");
  const { input, evidence, result, id, recordedAt } = comparison;
  const tax =
    result.estimate.kind === "estimated"
      ? formatMoneyValue(result.estimate.totalTax)
      : "Unknown · tax estimate unavailable";
  const net =
    result.estimate.kind === "estimated"
      ? formatMoneyValue(result.estimate.afterTaxProceeds)
      : "Unknown";
  const worksheet = [
    "Yacht Club · External sale worksheet · Human review only",
    "Broker support: unverified",
    `Instrument ID: ${evidence.lot.assetId}`,
    `Lot: ${evidence.lot.id}`,
    `Quantity: ${formatQuantity(result.economics.quantity)}`,
    `Observed price (not executable): ${formatUnitPrice(evidence.quote.unitPrice)} per unit`,
    `Observed at: ${evidence.quote.observedAt} · ${JSON.stringify(evidence.quote.source)} · delayed flag: ${evidence.quote.delayed ? "yes" : "no"}`,
    `Quote ID: ${input.quoteId}`,
    `Planned date: ${input.saleOn}`,
    `Fees: ${formatMoneyValue(input.fees)}`,
    `Gross proceeds: ${formatMoneyValue(result.economics.grossProceeds)}`,
    `Estimated tax: ${tax}`,
    `After-tax proceeds: ${net}`,
    `Evidence evaluated: ${evidence.evaluatedAt}`,
    "Open orders / reserved quantity: unknown",
    "Confirm uncommitted quantity before any external action.",
    `Tax assumptions revision: ${evidence.assumptionsRevision}`,
    `Lot metadata revision: ${evidence.metadataRevision}`,
    `Comparison: ${id} · recorded ${recordedAt}`,
    "Confirm with broker: order type, price, time in force, session and lot selection.",
  ].join("\n");

  return (
    <details aria-label="Order worksheet" {...stylex.props(estimateStyles.worksheet)}>
      <summary {...stylex.props(estimateStyles.summary)}>Order worksheet</summary>
      <p {...stylex.props(estimateStyles.note)}>Broker support unverified.</p>
      <dl {...stylex.props(estimateStyles.worksheetFacts)}>
        <WorksheetFact label="Instrument ID" value={evidence.lot.assetId} />
        <WorksheetFact label="Lot" value={evidence.lot.id} />
        <WorksheetFact label="Quantity" value={formatQuantity(result.economics.quantity)} />
        <WorksheetFact
          label="Observed price · not executable"
          value={`${formatUnitPrice(evidence.quote.unitPrice)} / unit${evidence.quote.delayed ? " · delayed" : ""}`}
        />
        <WorksheetFact
          label="Quote evidence"
          value={`${evidence.quote.source} · ${evidence.quote.observedAt} · ${evidence.quote.delayed ? "delayed" : "delay not flagged"}`}
        />
        <WorksheetFact label="Planned date" value={input.saleOn} />
        <WorksheetFact label="Fees" value={formatMoneyValue(input.fees)} />
        <WorksheetFact
          label="Gross proceeds"
          value={formatMoneyValue(result.economics.grossProceeds)}
        />
        <WorksheetFact label="Estimated tax" value={tax} />
        <WorksheetFact label="After-tax proceeds" value={net} />
        <WorksheetFact label="Evidence as of" value={evidence.evaluatedAt} />
        <WorksheetFact label="Open orders / reserved quantity" value="Unknown" />
      </dl>
      <p {...stylex.props(estimateStyles.note)}>
        Confirm order type, price, duration, session and lot selection with your broker. Check open
        orders and uncommitted quantity; recheck the captured price.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          try {
            if (!navigator.clipboard) throw new Error("Clipboard unavailable.");
            await navigator.clipboard.writeText(worksheet);
            setCopyStatus("Worksheet copied.");
          } catch {
            setCopyStatus("Could not copy. Select and copy the worksheet details manually.");
          }
        }}
      >
        Copy worksheet
      </Button>
      {copyStatus ? (
        <p role="status" {...stylex.props(estimateStyles.note)}>
          {copyStatus}
        </p>
      ) : null}
    </details>
  );
}

function WorksheetFact({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt {...stylex.props(estimateStyles.factLabel)}>{label}</dt>
      <dd {...stylex.props(estimateStyles.factValue)}>{value}</dd>
    </div>
  );
}

function quantityAtMost(quantity: FixedQuantityDto, available: FixedQuantityDto): boolean {
  const scale = Math.max(quantity.scale, available.scale);
  return (
    BigInt(quantity.atoms) * 10n ** BigInt(scale - quantity.scale) <=
    BigInt(available.atoms) * 10n ** BigInt(scale - available.scale)
  );
}
