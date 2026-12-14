"use client";

import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { GeneratedSaleComparisonDto } from "../../packages/domain/src/generated-sale-comparison";
import type { AdvisoryOrderPlanRecord } from "../../packages/storage/advisory-order-plans";
import { Button, MoneyField } from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { formatQuantity, formatUnitPrice } from "../../packages/ui/investment-decision";
import { styles } from "./sale-estimate-panel.stylex";

export function AdvisoryOrderPanel({
  comparison,
  canSave,
}: Readonly<{
  comparison: GeneratedSaleComparisonDto;
  canSave: boolean;
}>) {
  const [opened, setOpened] = useState(false);
  const [plans, setPlans] = useState<readonly AdvisoryOrderPlanRecord[]>([]);
  const [limit, setLimit] = useState<string | null>(null);
  const [lotChoice, setLotChoice] = useState<"specific-lots" | "broker-default" | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const request = useRef<{ signature: string; id: string } | null>(null);
  useEffect(() => {
    if (!opened) return;
    const abort = new AbortController();
    void fetch("/api/investments/orders", { cache: "no-store", signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load saved instructions.");
        const body: { plans?: readonly AdvisoryOrderPlanRecord[] } = await response.json();
        if (!abort.signal.aborted)
          setPlans((prior) => {
            const merged = new Map(prior.map((plan) => [plan.id, plan]));
            for (const plan of body.plans ?? []) merged.set(plan.id, plan);
            return [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          });
      })
      .catch((reason: unknown) => {
        if (!abort.signal.aborted)
          setError(reason instanceof Error ? reason.message : "Could not load saved instructions.");
      });
    return () => abort.abort();
  }, [opened, attempt]);
  const visible = plans.filter((plan) => plan.snapshot.position.lotId === comparison.input.lotId);
  return (
    <details
      {...stylex.props(styles.history)}
      onToggle={(event) => setOpened(event.currentTarget.open)}
    >
      <summary {...stylex.props(styles.summary)}>Broker instructions</summary>
      <div {...stylex.props(styles.editorBody)}>
        {canSave ? (
          <form
            {...stylex.props(styles.form)}
            onSubmit={async (event) => {
              event.preventDefault();
              setError("");
              setNotice("");
              if (!limit || BigInt(limit) <= 0n || !lotChoice) {
                setError("Enter a positive limit price and choose the lot method.");
                return;
              }
              setBusy(true);
              try {
                const signature = JSON.stringify([comparison.id, limit, lotChoice]);
                if (request.current?.signature !== signature)
                  request.current = { signature, id: crypto.randomUUID() };
                const response = await fetch("/api/investments/orders", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    requestId: request.current.id,
                    comparisonId: comparison.id,
                    order: {
                      quantity: comparison.result.economics.quantity,
                      limitPrice: {
                        currency: comparison.evidence.quote.unitPrice.currency,
                        minorAtoms: limit,
                        scale: 0,
                      },
                      lotInstruction: lotChoice,
                    },
                  }),
                });
                const body: { plan?: AdvisoryOrderPlanRecord; error?: string } =
                  await response.json();
                const plan = body.plan;
                if (!response.ok || !plan)
                  throw new Error(body.error ?? "Could not save the order draft.");
                setPlans((prior) => [plan, ...prior.filter((item) => item.id !== plan.id)]);
                setNotice("Draft saved. Verification is incomplete.");
              } catch (reason) {
                setError(
                  reason instanceof Error ? reason.message : "Could not save the order draft.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <p {...stylex.props(styles.factValue)}>
              Robinhood · Sell {formatQuantity(comparison.result.economics.quantity)}
            </p>
            <p {...stylex.props(styles.note)}>Limit · Day · Regular session</p>
            <div {...stylex.props(styles.fields)}>
              <MoneyField
                label="Limit price per unit"
                currency={comparison.evidence.quote.unitPrice.currency}
                minor={limit}
                onChange={setLimit}
                disabled={busy}
              />
              <SelectField
                label="Tax lot method"
                value={lotChoice}
                disabled={busy}
                onChange={(value) => {
                  if (value === "specific-lots" || value === "broker-default" || value === "")
                    setLotChoice(value);
                }}
                required
                placeholder="Choose a method"
                options={[
                  { id: "specific-lots", label: "Selected comparison lot" },
                  { id: "broker-default", label: "Broker default · estimate may differ" },
                ]}
              />
            </div>
            <p {...stylex.props(styles.note)}>
              US taxable cash account required. Account, price tick and open orders are unverified.
            </p>
            <div>
              <Button type="submit" disabled={busy} aria-busy={busy}>
                {busy ? "Saving…" : "Save order draft"}
              </Button>
            </div>
          </form>
        ) : null}
        {notice ? (
          <p role="status" {...stylex.props(styles.note)}>
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" {...stylex.props(styles.availability)}>
            {error}{" "}
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                setError("");
                setAttempt((value) => value + 1);
              }}
            >
              Retry
            </Button>
          </p>
        ) : null}
        {visible.map((plan) => (
          <SavedOrder key={plan.id} plan={plan} canSave={canSave} />
        ))}
        {!canSave && !visible.length ? (
          <p {...stylex.props(styles.note)}>No saved instructions for this holding.</p>
        ) : null}
      </div>
    </details>
  );
}

function SavedOrder({
  plan,
  canSave,
}: Readonly<{ plan: AdvisoryOrderPlanRecord; canSave: boolean }>) {
  const [copyStatus, setCopyStatus] = useState("");
  const { snapshot } = plan;
  const [expired, setExpired] = useState(() => Date.parse(snapshot.reviewDeadline) <= Date.now());
  useEffect(() => {
    const remaining = Date.parse(snapshot.reviewDeadline) - Date.now();
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, remaining));
    return () => window.clearTimeout(timeout);
  }, [snapshot.reviewDeadline]);
  return (
    <section aria-label="Saved order draft" {...stylex.props(styles.worksheet)}>
      <h3 {...stylex.props(styles.heading)}>
        Sell {formatQuantity(snapshot.order.quantity)} · Limit{" "}
        {formatUnitPrice(snapshot.order.limitPrice)}
      </h3>
      <p {...stylex.props(styles.note)}>
        Draft · {expired ? "Review expired" : "Verification incomplete"} ·{" "}
        {new Date(plan.createdAt).toLocaleString()}
      </p>
      <dl {...stylex.props(styles.worksheetFacts)}>
        <Fact label="Instrument" value={snapshot.position.assetId} />
        <Fact label="Broker account" value="Unverified" />
        <Fact label="Duration / session" value="Day / Regular" />
        <Fact
          label="Tax lot"
          value={
            snapshot.order.lotInstruction === "specific-lots"
              ? "Selected comparison lot"
              : "Broker default · tax estimate may differ"
          }
        />
        <Fact label="Open orders / available units" value="Unknown" />
        <Fact
          label="Review deadline · not broker expiry"
          value={new Date(snapshot.reviewDeadline).toLocaleString()}
        />
      </dl>
      <details>
        <summary {...stylex.props(styles.summary)}>Verification details</summary>
        <dl {...stylex.props(styles.worksheetFacts)}>
          <Fact label="Yacht Club account ID" value={snapshot.position.accountId} />
          <Fact label="Comparison lot ID" value={snapshot.position.lotId} />
        </dl>
        <ul {...stylex.props(styles.note)}>
          {verificationLabels(snapshot.blockers).map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      </details>
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(orderDraftText(plan));
            if (canSave) {
              const response = await fetch("/api/investments/orders", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  operation: "copy",
                  requestId: crypto.randomUUID(),
                  planId: plan.id,
                }),
              });
              if (!response.ok) {
                setCopyStatus("Draft copied. Copy record could not be saved.");
                return;
              }
            }
            setCopyStatus("Draft copied. Not submitted to broker.");
          } catch {
            setCopyStatus("Could not copy. Select the saved details manually.");
          }
        }}
      >
        Copy draft
      </Button>
      {copyStatus ? (
        <p role="status" {...stylex.props(styles.note)}>
          {copyStatus}
        </p>
      ) : null}
    </section>
  );
}
function Fact({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt {...stylex.props(styles.factLabel)}>{label}</dt>
      <dd {...stylex.props(styles.factValue)}>{value}</dd>
    </div>
  );
}
function verificationLabels(blockers: readonly string[]) {
  const labels = blockers.map((reason) =>
    reason.startsWith("quote-")
      ? "Refresh and verify quote evidence."
      : reason.startsWith("coverage-") || reason === "quantity-unavailable"
        ? "Import broker open orders and reconcile available units."
        : reason.includes("scope")
          ? "Verify the broker account and instrument scope."
          : reason.includes("tick") || reason.includes("increment")
            ? "Verify this instrument’s price and quantity increments."
            : reason.includes("lot")
              ? "Verify the broker’s tax lot method."
              : reason.includes("expiry") || reason.includes("deadline")
                ? "Confirm the review window and broker expiry."
                : "Verify broker capabilities before using these instructions.",
  );
  return [...new Set(labels)];
}
function orderDraftText(plan: AdvisoryOrderPlanRecord) {
  const s = plan.snapshot;
  return [
    "Yacht Club · Order draft · NOT BROKER-READY",
    "Broker: " + s.capability.brokerId + " · account scope unverified",
    "Instrument: " + JSON.stringify(s.position.assetId),
    "Account: " + JSON.stringify(s.position.accountId),
    "Sell quantity: " + formatQuantity(s.order.quantity),
    "Limit price: " + formatUnitPrice(s.order.limitPrice) + " per unit",
    "Time in force: Day · Session: Regular",
    "Lot method: " + s.order.lotInstruction,
    "Comparison lot: " + JSON.stringify(s.position.lotId),
    "Open orders / available quantity: UNKNOWN",
    "Observed quote: " +
      formatUnitPrice(s.comparison.evidence.quote.unitPrice) +
      " · " +
      JSON.stringify(s.marketEvidence.source) +
      " · " +
      s.marketEvidence.observedAt,
    "Evidence checked: " + s.marketEvidence.asOf,
    "Review deadline (not broker expiry): " + s.reviewDeadline,
    "Broker expiry: " + (s.brokerExpiryRule ?? "Unverified") + " · exact timestamp unverified",
    "Comparison: " + s.comparisonId,
    "Plan: " + plan.id,
    ...verificationLabels(s.blockers),
    "This draft has not been submitted to a broker.",
  ].join("\n");
}
