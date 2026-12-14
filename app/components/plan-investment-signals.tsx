"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import Link from "next/link";
import {
  createInvestmentClient,
  investmentsView,
  type HouseholdInvestmentsRecord,
} from "../../packages/data/src/investment-client";
import { Button, Surface } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space1, minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.space3,
    flexWrap: "wrap",
  },
  title: {
    margin: 0,
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    letterSpacing: "-0.04em",
    lineHeight: 1.25,
  },
  freshness: {
    margin: 0,
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    lineHeight: 1.4,
    textAlign: "end",
  },
  list: { display: "grid", margin: 0, padding: 0, listStyle: "none" },
  row: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "start",
    gap: tokens.space3,
    paddingBlock: "0.25rem",
    borderTop: `1px solid ${tokens.colorBorder}`,
    "@container surface (max-width: 25rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
      gap: tokens.space1,
    },
  },
  label: { minWidth: 0, display: "grid", gap: 0 },
  asset: { fontWeight: 650, overflowWrap: "anywhere" },
  rule: { color: tokens.colorTextMuted, fontWeight: 450 },
  detail: { color: tokens.colorTextMuted, fontSize: ".75rem", lineHeight: 1.3 },
  state: {
    fontFamily: tokens.fontMono,
    fontSize: ".75rem",
    fontWeight: 600,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
    paddingTop: "0.2rem",
    "@container surface (max-width: 25rem)": { paddingTop: 0 },
  },
  met: { color: tokens.colorAccent },
  notMet: { color: tokens.colorTextMuted },
  unknown: { color: tokens.colorWarning },
  note: { margin: 0, color: tokens.colorTextMuted, lineHeight: 1.5, fontSize: ".875rem" },
  link: {
    color: tokens.colorText,
    textDecoration: "underline",
    textUnderlineOffset: 3,
    minHeight: 44,
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
  },
  rowLink: {
    color: "inherit",
    textDecoration: "none",
    minHeight: 44,
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: tokens.space1,
    rowGap: 0,
    width: "fit-content",
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 3,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  actions: { display: "flex", alignItems: "center", gap: tokens.space2, flexWrap: "wrap" },
});

function statusLabel(status: string) {
  if (status === "met") return "Review due";
  if (status === "not-met") return "Not met";
  if (status === "stale") return "Stale evidence";
  return "Evidence unavailable";
}

function formatObservedPrice(value: { currency: string; minorAtoms: string; scale: number }) {
  const currencyDigits =
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: value.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const totalScale = value.scale + currencyDigits;
  const atoms = BigInt(value.minorAtoms);
  const negative = atoms < 0n;
  const digits = (negative ? -atoms : atoms).toString().padStart(totalScale + 1, "0");
  const amount = totalScale
    ? `${digits.slice(0, -totalScale)}.${digits.slice(-totalScale)}`
    : digits;
  return `${value.currency} ${negative ? "-" : ""}${amount}`;
}

function formatCompactDateTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ruleDescription(rule: HouseholdInvestmentsRecord["book"]["rules"][number]["rule"]) {
  if (rule.kind === "price-above" || rule.kind === "price-below") {
    return `${rule.kind === "price-above" ? "Price at or above" : "Price at or below"} ${formatObservedPrice(rule.threshold)}`;
  }
  if (rule.kind === "cost-basis-multiple")
    return `Cost basis multiple ${(rule.multipleBps / 10_000).toFixed(4).replace(/\.?0+$/, "")}×`;
  return "Saved investment rule";
}

export function PlanInvestmentSignals({ householdId }: { householdId: string }) {
  const [client] = useState(createInvestmentClient);
  const [snapshot, setSnapshot] = useState<HouseholdInvestmentsRecord | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const serial = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  const current = snapshot?.householdId === householdId ? snapshot : null;

  const refresh = useCallback(async () => {
    const requestSerial = ++serial.current;
    setPending(true);
    setNow(Date.now());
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
      if (requestSerial === serial.current && result.data.householdId === householdId) {
        setSnapshot(result.data);
        setError(null);
      }
    } catch {
      if (requestSerial === serial.current) setError("Investment evidence could not be refreshed.");
    } finally {
      if (requestSerial === serial.current) setPending(false);
    }
  }, [client, householdId]);

  useEffect(() => {
    let timer: number | undefined;
    let active = true;
    const tick = () => {
      if (!active) return;
      if (document.visibilityState === "visible") void refresh();
      timer = window.setTimeout(tick, 60_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisibility);
    timer = window.setTimeout(tick, 60_000);
    return () => {
      active = false;
      serial.current += 1;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  // Expire displayed evidence even when the next network refresh is still pending.
  useEffect(() => {
    if (!current) return;
    const expiries = current.ruleEvaluations
      .flatMap(({ evaluation }) => {
        const observedAt = evaluation.operands.quote?.observedAt;
        return observedAt ? [Date.parse(observedAt) + current.maxQuoteAgeSeconds * 1000 + 1] : [];
      })
      .filter((expires) => expires > now);
    if (!expiries.length || document.hidden) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...expiries) - now);
    return () => window.clearTimeout(timer);
  }, [current, now]);

  if (!current && pending) return null;
  if (!current && !error) return null;
  if (current && current.book.lots.length === 0) return null;

  const rules = current?.ruleEvaluations ?? [];
  const evaluations = new Map(rules.map(({ evaluation }) => [evaluation.ruleId, evaluation]));
  const ruleRecords = current?.book.rules ?? [];
  const lots = new Map((current?.book.lots ?? []).map(({ lot }) => [lot.id, lot]));
  const effectiveStatus = (evaluation?: (typeof rules)[number]["evaluation"]) => {
    if (!evaluation) return "unavailable";
    const quote = evaluation.operands.quote;
    const expired =
      quote && current && now - Date.parse(quote.observedAt) > current.maxQuoteAgeSeconds * 1000;
    if (evaluation.freshness === "stale" || expired) return "stale";
    if (evaluation.freshness === "unavailable") return "unavailable";
    return evaluation.status;
  };
  const allRows = ruleRecords
    .map(({ rule }) => ({ rule, evaluation: evaluations.get(rule.id), lot: lots.get(rule.lotId) }))
    .filter((item): item is typeof item & { lot: NonNullable<typeof item.lot> } =>
      Boolean(item.lot),
    )
    .sort((a, b) => {
      const status = effectiveStatus(b.evaluation);
      const priority = (value: string) =>
        value === "met" ? 0 : value === "stale" || value === "unavailable" ? 1 : 2;
      return (
        priority(effectiveStatus(a.evaluation)) - priority(status) ||
        Date.parse(b.evaluation?.operands.quote?.observedAt ?? "1970-01-01") -
          Date.parse(a.evaluation?.operands.quote?.observedAt ?? "1970-01-01") ||
        a.rule.id.localeCompare(b.rule.id)
      );
    });
  const ruleRows = allRows
    .filter(({ evaluation }) => effectiveStatus(evaluation) !== "not-met")
    .slice(0, 3);
  const notMetCount = error
    ? 0
    : allRows.filter(({ evaluation }) => effectiveStatus(evaluation) === "not-met").length;

  return (
    <Surface>
      <section {...stylex.props(styles.root)} aria-label="Investment signals" aria-busy={pending}>
        <div {...stylex.props(styles.header)}>
          <h2 {...stylex.props(styles.title)}>Investment signals</h2>
          {current ? (
            <p {...stylex.props(styles.freshness)}>
              <time
                dateTime={current.evaluatedAt}
                title={new Date(current.evaluatedAt).toLocaleString()}
                aria-label={`Checked ${current.evaluatedAt}`}
              >
                Checked {formatCompactDateTime(current.evaluatedAt)}
              </time>
            </p>
          ) : null}
        </div>
        {error ? <p {...stylex.props(styles.note)}>{error}</p> : null}
        {ruleRows.length ? (
          <ul {...stylex.props(styles.list)}>
            {ruleRows.slice(0, 3).map(({ rule, evaluation, lot }) => {
              const status = error ? "unavailable" : effectiveStatus(evaluation);
              const observedAt = evaluation?.operands.quote?.observedAt;
              const statusStyle =
                status === "met"
                  ? styles.met
                  : status === "not-met"
                    ? styles.notMet
                    : styles.unknown;
              const href = `/investments?lot=${encodeURIComponent(lot.id)}&rule=${encodeURIComponent(rule.id)}`;
              return (
                <li key={rule.id} {...stylex.props(styles.row)}>
                  <div {...stylex.props(styles.label)}>
                    <Link href={href} {...stylex.props(styles.asset, styles.rowLink)}>
                      <span>{lot.assetId}</span>
                      <span aria-hidden="true">·</span>
                      <span {...stylex.props(styles.rule)}>{ruleDescription(rule)}</span>
                    </Link>
                    <span {...stylex.props(styles.detail)}>
                      {observedAt ? (
                        <>
                          <time
                            dateTime={observedAt}
                            title={new Date(observedAt).toLocaleString()}
                            aria-label={`Quote observed ${observedAt}`}
                          >
                            {formatCompactDateTime(observedAt)}
                          </time>
                          {" · "}
                        </>
                      ) : null}
                      {status === "met"
                        ? ""
                        : status === "not-met"
                          ? ""
                          : status === "stale"
                            ? "Price outdated"
                            : error
                              ? "Refresh failed"
                              : evaluation?.reason === "zero-quantity"
                                ? "No units"
                                : evaluation?.reason === "non-positive-cost-basis"
                                  ? "Cost basis needed"
                                  : "Price needed"}
                    </span>
                  </div>
                  <span {...stylex.props(styles.state, statusStyle)}>{statusLabel(status)}</span>
                </li>
              );
            })}
          </ul>
        ) : allRows.length ? null : (
          <p {...stylex.props(styles.note)}>No rules</p>
        )}
        {notMetCount ? (
          <p {...stylex.props(styles.note)}>
            {notMetCount} {notMetCount === 1 ? "condition" : "conditions"} not met
          </p>
        ) : null}
        <div {...stylex.props(styles.actions)}>
          <Link href="/investments" {...stylex.props(styles.link)}>
            {allRows.length === 1
              ? "View condition →"
              : allRows.length > 1
                ? `View all ${allRows.length} conditions →`
                : "View investment conditions →"}
          </Link>
          {error ? (
            <Button
              variant="secondary"
              size="compact"
              onClick={() => void refresh()}
              disabled={pending}
            >
              Retry
            </Button>
          ) : null}
        </div>
      </section>
    </Surface>
  );
}
