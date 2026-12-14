"use client";

import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  createPaycheckReviewClient,
  paycheckReviewsView,
  type HouseholdPaycheckReviewsRecord,
} from "../../packages/data/src/paycheck-review-client";
import type { PaycheckReviewDto } from "../../packages/domain/src/paycheck-review";
import type { SavePaycheckAttributionRequestInput } from "../../packages/domain/src/paycheck-review-validation";
import { Button, ReviewRow, Surface, Stack } from "../../packages/ui";
import { PaymentAssignment } from "../../packages/ui/payment-assignment";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { Timestamp } from "../../packages/ui/timestamp";
import { tokens } from "../../packages/ui/tokens.stylex";

const styles = stylex.create({
  title: { fontFamily: tokens.fontHeading, fontSize: "1rem", margin: 0 },
  rows: { listStyle: "none", padding: 0, margin: 0, display: "grid", gap: tokens.space3 },
  corrected: { display: "grid", gap: tokens.space3 },
  correctedEntry: {
    display: "grid",
    gap: tokens.space2,
    paddingBlock: tokens.space3,
    borderBlockEnd: `1px solid ${tokens.colorBorder}`,
  },
  correctedAmounts: {
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  },
  amountGroup: { display: "grid", gap: tokens.space1, minWidth: 0 },
  amountLabel: { color: tokens.colorTextMuted, fontSize: "0.78rem" },
  amount: {
    fontFamily: tokens.fontMono,
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  explanation: { color: tokens.colorTextMuted, lineHeight: 1.5, margin: 0 },
  error: { color: tokens.colorDanger, margin: 0 },
});

export function PaycheckActivityPanel({
  record,
  review,
  onChange,
}: Readonly<{
  record: HouseholdPaycheckReviewsRecord;
  review: PaycheckReviewDto;
  onChange(record: HouseholdPaycheckReviewsRecord): void;
}>) {
  const [client] = useState(createPaycheckReviewClient);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = useRef<{ serialized: string; id: string } | null>(null);
  const activity = record.activities.find((item) => item.reviewId === review.id)?.activity;
  const unavailableReason = record.activities.find(
    (item) => item.reviewId === review.id,
  )?.unavailableReason;
  if (!activity && unavailableReason === "corrected-attribution") {
    const sourcesById = new Map(record.activitySources.map((source) => [source.sourceId, source]));
    const successorBySource = new Map<string, string>();
    for (const source of record.activitySources) {
      if (source.status === "posted" && source.supersedesSourceId)
        successorBySource.set(source.supersedesSourceId, source.sourceId);
    }
    const corrections = record.attributions
      .filter((item) => item.reviewId === review.id && item.splits.length > 0)
      .flatMap((attribution) => {
        const prior = sourcesById.get(attribution.sourceId);
        if (!prior) return [];
        let latest = prior;
        const visited = new Set<string>([prior.sourceId]);
        while (successorBySource.has(latest.sourceId)) {
          const successorId = successorBySource.get(latest.sourceId);
          if (!successorId || visited.has(successorId)) break;
          visited.add(successorId);
          const successor = sourcesById.get(successorId);
          if (!successor) break;
          latest = successor;
        }
        return latest.sourceId === prior.sourceId ? [] : [{ attribution, prior, latest }];
      });

    async function clearPreviousAssignment(sourceId: string, expectedRevision: number) {
      if (busy) return;
      const payload = {
        householdId: record.householdId,
        reviewId: review.id,
        sourceId,
        expectedRevision,
        splits: [],
      };
      const serialized = JSON.stringify(payload);
      if (retry.current?.serialized !== serialized)
        retry.current = { serialized, id: crypto.randomUUID() };
      setBusy(true);
      setError(null);
      try {
        const result = await client.mutations.paycheckReview.assignPayment({
          input: { ...payload, requestId: retry.current.id },
          view: paycheckReviewsView,
        });
        if (result.error) throw result.error;
        if (!result.result)
          throw new Error("The previous payment assignment could not be cleared.");
        onChange(result.result);
        retry.current = null;
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "The previous payment assignment could not be cleared.",
        );
      } finally {
        setBusy(false);
      }
    }

    return (
      <Surface padding="md">
        <Stack gap="md">
          <h2 {...stylex.props(styles.title)}>Review corrected payments</h2>
          <p {...stylex.props(styles.explanation)}>
            A payment assigned to a bill changed. Clear the previous assignment, then assign the
            corrected amount.
          </p>
          {corrections.length > 0 ? (
            corrections.map(({ attribution, prior, latest }) => (
              <div key={prior.sourceId} {...stylex.props(styles.correctedEntry)}>
                <div {...stylex.props(styles.correctedAmounts)}>
                  <div {...stylex.props(styles.amountGroup)}>
                    <span {...stylex.props(styles.amountLabel)}>Prior payment</span>
                    <strong {...stylex.props(styles.amount)}>
                      {formatMoneyValue(prior.amount)}
                    </strong>
                    <Timestamp value={prior.postedAt} />
                  </div>
                  <div {...stylex.props(styles.amountGroup)}>
                    <span {...stylex.props(styles.amountLabel)}>Corrected payment</span>
                    <strong {...stylex.props(styles.amount)}>
                      {formatMoneyValue(latest.amount)}
                    </strong>
                    <Timestamp value={latest.postedAt} />
                  </div>
                </div>
                {record.role !== "read-only" ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void clearPreviousAssignment(attribution.sourceId, attribution.revision)
                    }
                  >
                    Clear previous assignment
                  </Button>
                ) : null}
              </div>
            ))
          ) : (
            <p {...stylex.props(styles.explanation)}>
              The correction is recorded, but the prior payment details are unavailable in this
              view.
            </p>
          )}
          {error ? (
            <p role="alert" {...stylex.props(styles.error)}>
              {error}
            </p>
          ) : null}
        </Stack>
      </Surface>
    );
  }
  if (!activity) return null;
  const sources = record.activitySources.filter((source) =>
    activity.sourceIds.includes(source.sourceId),
  );
  const source = sources.find((item) => item.sourceId === editing);
  const assignment = record.attributions.find(
    (item) => item.reviewId === review.id && item.sourceId === editing,
  );
  const obligations = record.currentPlan?.sourceDraft.obligations;
  const occurrences = review.reservations.map((item) => ({
    obligationId: item.obligationId,
    dueOn: item.dueOn,
    label:
      obligations && obligations.status !== "not-entered"
        ? (obligations.value.find((value) => value.id === item.obligationId)?.label ?? "Commitment")
        : "Commitment",
  }));
  async function save(splits: SavePaycheckAttributionRequestInput["splits"]) {
    if (!source || busy) return;
    const payload = {
      householdId: record.householdId,
      reviewId: review.id,
      sourceId: source.sourceId,
      expectedRevision: assignment?.revision ?? 0,
      splits,
    };
    const serialized = JSON.stringify(payload);
    if (retry.current?.serialized !== serialized)
      retry.current = { serialized, id: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const result = await client.mutations.paycheckReview.assignPayment({
        input: { ...payload, requestId: retry.current.id },
        view: paycheckReviewsView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("Payment assignments could not be saved.");
      onChange(result.result);
      setEditing(null);
      retry.current = null;
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Payment assignments could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Surface padding="md">
      <Stack gap="md">
        <h2 {...stylex.props(styles.title)}>Spending this period</h2>
        <ul {...stylex.props(styles.rows)}>
          <ReviewRow title="Remaining" amount={formatMoneyValue(activity.availableSpending)} />
          <ReviewRow title="Recorded spending" amount={formatMoneyValue(activity.netSpending)} />
          <ReviewRow
            title="Bills still reserved"
            amount={formatMoneyValue(activity.remainingReserved)}
          />
        </ul>
        {sources.length === 0 ? (
          <p>No posted purchases or refunds this period.</p>
        ) : (
          <details>
            <summary>
              Review {sources.length} {sources.length === 1 ? "entry" : "entries"}
            </summary>
            <ul {...stylex.props(styles.rows)}>
              {sources.map((item) => (
                <ReviewRow
                  key={item.sourceId}
                  data-payment-source={item.sourceId}
                  title={item.classification === "refund" ? "Refund" : "Purchase"}
                  description={<Timestamp value={item.postedAt} />}
                  amount={formatMoneyValue(item.amount)}
                  action={
                    record.role !== "read-only" && occurrences.length > 0 ? (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          setEditing(item.sourceId);
                          setError(null);
                          retry.current = null;
                        }}
                      >
                        Assign payment
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </ul>
          </details>
        )}
        {source ? (
          <PaymentAssignment
            key={`${source.sourceId}:${assignment?.revision ?? 0}`}
            amount={source.amount}
            occurrences={occurrences}
            initialSplits={assignment?.splits ?? []}
            busy={busy}
            error={error}
            onSave={(splits) => void save(splits)}
            onCancel={() => setEditing(null)}
          />
        ) : null}
      </Stack>
    </Surface>
  );
}
