"use client";
import { PendingSignal } from "../../packages/ui/pending-feedback";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as stylex from "@stylexjs/stylex";
import {
  readLatestMonthEndReview,
  type LatestMonthEndReviewRecord,
} from "../../packages/data/src/month-end-review-client";
import { Button, Surface } from "../../packages/ui";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";

const s = stylex.create({
  root: { display: "grid", gap: tokens.space1, minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: tokens.space3,
    flexWrap: "wrap",
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    letterSpacing: "-0.025em",
    margin: 0,
  },
  month: { color: tokens.colorTextMuted, fontFamily: tokens.fontMono, fontSize: "0.6875rem" },
  content: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: tokens.space2,
  },
  lead: {
    display: "flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: tokens.space2,
    minWidth: 0,
  },
  label: { color: tokens.colorTextMuted, fontSize: "0.75rem" },
  amount: {
    fontFamily: tokens.fontHero,
    fontSize: "1.5rem",
    lineHeight: 1,
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  note: { color: tokens.colorTextMuted, fontSize: "0.8125rem", lineHeight: 1.3, margin: 0 },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.space3,
    flexWrap: "wrap",
  },
  link: {
    color: tokens.colorText,
    fontSize: "0.8125rem",
    fontWeight: 600,
    textDecoration: "underline",
    textUnderlineOffset: 3,
    minHeight: 44,
    display: "inline-flex",
    alignItems: "center",
    ":hover": { color: tokens.colorAccent },
    ":focus-visible": { outline: `2px solid ${tokens.colorAccent}`, outlineOffset: 3 },
  },
});

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year!, monthNumber! - 1, 1)));
}

/** Compact snapshot of the latest saved month-end proposal. */
export function PlanMonthEnd({ householdId }: { householdId: string }) {
  const [state, setState] = useState<{
    data: LatestMonthEndReviewRecord | null;
    error: boolean;
    loading: boolean;
  }>({
    data: null,
    error: false,
    loading: true,
  });
  const serial = useRef(0);

  const load = useCallback(() => {
    const request = ++serial.current;
    void readLatestMonthEndReview(householdId).then(
      (data) => {
        if (serial.current === request) setState({ data, error: false, loading: false });
      },
      () => {
        if (serial.current === request) setState({ data: null, error: true, loading: false });
      },
    );
  }, [householdId]);

  useEffect(() => {
    load();
    return () => {
      serial.current += 1;
    };
  }, [load]);

  const data = state.data;
  const saved = data?.status === "available" ? data.record : null;
  const reviewUrl = saved
    ? `/month-end-reviews?month=${encodeURIComponent(saved.month)}`
    : "/month-end-reviews";

  let body;
  if (state.loading && !data) {
    body = <PendingSignal />;
  } else if (state.error) {
    body = (
      <div {...stylex.props(s.footer)}>
        <p {...stylex.props(s.note)}>Review unavailable.</p>
        <Button
          type="button"
          onClick={() => {
            setState((current) => ({ ...current, loading: true, error: false }));
            load();
          }}
        >
          Retry
        </Button>
      </div>
    );
  } else if (data?.status === "unavailable") {
    body = (
      <div {...stylex.props(s.footer)}>
        <p {...stylex.props(s.note)}>
          {data.reason === "household-timezone-unavailable"
            ? "Time zone needed"
            : "Review unavailable."}
        </p>
        <Link href="/month-end-reviews" {...stylex.props(s.link)}>
          Open review
        </Link>
      </div>
    );
  } else if (!saved) {
    body = (
      <div {...stylex.props(s.footer)}>
        <p {...stylex.props(s.note)}>No review yet</p>
        <Link href="/month-end-reviews" {...stylex.props(s.link)}>
          Start a review
        </Link>
      </div>
    );
  } else if (saved.result.status !== "ready") {
    body = (
      <div {...stylex.props(s.footer)}>
        <p {...stylex.props(s.note)}>Review inputs and priorities</p>
        <Link href={reviewUrl} {...stylex.props(s.link)}>
          Open review
        </Link>
      </div>
    );
  } else {
    const result = saved.result;
    body = (
      <>
        <div {...stylex.props(s.content)}>
          <div {...stylex.props(s.lead)}>
            <span {...stylex.props(s.label)}>Proposed</span>
            <strong {...stylex.props(s.amount)}>{formatMoneyValue(result.surplus)}</strong>
          </div>
          <span {...stylex.props(s.note)}>
            {result.allocations.length} {result.allocations.length === 1 ? "goal" : "goals"} ·
            Remainder {formatMoneyValue(result.remainder)}
          </span>
          <Link href={reviewUrl} {...stylex.props(s.link)}>
            Review
          </Link>
        </div>
      </>
    );
  }

  return (
    <Surface padding="sm" tone="subtle" aria-label="Month-end review">
      <div {...stylex.props(s.root)}>
        <div {...stylex.props(s.header)}>
          <h2 {...stylex.props(s.title)}>Month-end</h2>
          {saved ? (
            <time {...stylex.props(s.month)} dateTime={saved.month}>
              {monthLabel(saved.month)}
            </time>
          ) : null}
        </div>
        {body}
      </div>
    </Surface>
  );
}
