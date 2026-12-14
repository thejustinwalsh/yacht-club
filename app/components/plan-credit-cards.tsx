"use client";
import Link from "next/link";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { CalendarDateField } from "../../packages/ui/date-picker";
import {
  DataTableHeader,
  DataTableDisclosure,
  dataTableStyles,
} from "../../packages/ui/data-table-control";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { Button, Field, MoneyField, Surface } from "../../packages/ui";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";
import {
  createCreditCardClient,
  creditCardsView,
  type HouseholdCreditCardsRecord,
} from "../../packages/data/src/credit-card-client";
import type { ViewSelection } from "@nkzw/fate";
import type { CreditCardStatement } from "../../packages/domain/src/credit-card-statement";
import { CreditCardPayoffChart } from "./credit-card-payoff-chart";
import { formatPlanCalendarDate } from "../../packages/ui/plan-period-header";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4, minWidth: 0 },
  summaryRoot: {
    containerName: "credit-card-summary",
    containerType: "inline-size",
  },
  heading: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  cards: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 30rem), 1fr))",
    gap: tokens.space3,
    minWidth: 0,
  },
  summaryCards: {
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: tokens.space4,
    "@container credit-card-summary (min-width: 42rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  summarySingle: {
    "@container credit-card-summary (min-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  card: { display: "grid", gap: tokens.space3, minWidth: 0 },
  top: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: tokens.space3,
  },
  accountName: { fontFamily: tokens.fontHeading, fontSize: "1rem", margin: 0 },
  balance: { display: "grid", gap: tokens.space1, minWidth: 0 },
  amount: {
    fontFamily: tokens.fontHero,
    fontWeight: 400,
    fontSize: "2.5rem",
    lineHeight: 1.1,
    letterSpacing: "-.035em",
    overflowWrap: "anywhere",
  },
  terms: {
    display: "flex",
    flexWrap: "wrap",
    columnGap: tokens.space4,
    rowGap: tokens.space2,
    fontSize: ".75rem",
    color: tokens.colorTextMuted,
  },
  metrics: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))",
    gap: tokens.space3,
  },
  metric: { display: "grid", gap: tokens.space1, minWidth: 0 },
  label: { color: tokens.colorTextMuted, fontSize: "0.75rem" },
  value: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.05rem",
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  note: { color: tokens.colorTextMuted, fontSize: "0.8125rem", lineHeight: 1.5, margin: 0 },
  metadata: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: ".625rem",
    lineHeight: 1.5,
    margin: 0,
    overflowWrap: "anywhere",
  },
  form: {
    display: "grid",
    gap: tokens.space3,
    borderTop: `1px solid ${tokens.colorBorder}`,
    paddingTop: tokens.space3,
  },
  fields: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: tokens.space3,
    "@media (max-width: 38rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  error: { color: tokens.colorDanger, fontSize: "0.875rem", margin: 0 },
  link: { color: tokens.colorText, textDecoration: "underline", textUnderlineOffset: 3 },
  tableScroll: { minWidth: 0 },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "0.8125rem",
    fontVariantNumeric: "tabular-nums",
  },
  cell: {
    padding: tokens.space2,
    textAlign: "start",
    whiteSpace: "nowrap",
    borderBottom: `1px solid ${tokens.colorBorder}`,
  },
  summaryCard: {
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
    containerName: "credit-card-cell",
    containerType: "inline-size",
  },
  summaryBody: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateAreas: '"balance" "plot" "metrics" "metadata"',
    gap: tokens.space3,
    minWidth: 0,
  },
  summaryWithChart: {
    "@container credit-card-cell (min-width: 38rem)": {
      gridTemplateColumns: "minmax(14rem, 18rem) minmax(0, 1fr)",
      gridTemplateAreas: '"balance plot" "metrics plot" "metadata plot"',
      columnGap: tokens.space5,
      rowGap: tokens.space2,
    },
  },
  summaryBalanceBlock: { gridArea: "balance" },
  summaryPlot: { gridArea: "plot", minWidth: 0, alignSelf: "center" },
  summaryMetadata: { gridArea: "metadata" },
  summaryBalance: {
    fontFamily: tokens.fontHero,
    fontSize: "1.75rem",
    fontWeight: 400,
    letterSpacing: "-.035em",
    lineHeight: 1.1,
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  summaryMetrics: {
    gridArea: "metrics",
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: tokens.space3,
  },
  summaryState: { color: tokens.colorTextMuted, fontSize: ".8125rem", lineHeight: 1.45, margin: 0 },
});

type Draft = {
  balance: string | null;
  asOfOn: string;
  annualAprPercent: string;
  minimumPayment: string | null;
  nextPaymentOn: string;
  source: string;
};

function draftFrom(statement: CreditCardStatement | null): Draft {
  return statement
    ? {
        balance: statement.balance.minor,
        asOfOn: statement.asOfOn,
        annualAprPercent: statement.annualAprPercent,
        minimumPayment: statement.minimumPayment.minor,
        nextPaymentOn: statement.nextPaymentOn,
        source: statement.source,
      }
    : {
        balance: null,
        asOfOn: "",
        annualAprPercent: "",
        minimumPayment: null,
        nextPaymentOn: "",
        source: "",
      };
}

export function PlanCreditCards({
  householdId,
  role,
  strategyRevision,
  summaryOnly = false,
}: {
  householdId: string;
  role: string;
  strategyRevision: number;
  summaryOnly?: boolean;
}) {
  const [client] = useState(() => createCreditCardClient());
  const [record, setRecord] = useState<HouseholdCreditCardsRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manualRefresh, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const readSerial = useRef(0);
  const readOnly = role === "read-only" || record?.role === "read-only";
  const refreshing =
    manualRefresh ||
    (!error &&
      (!record ||
        record.householdId !== householdId ||
        record.strategyRevision < strategyRevision));
  const cardsReady = record?.householdId === householdId && record.cards.length > 0;
  useLayoutEffect(() => {
    if (!summaryOnly && cardsReady && location.hash === "#credit-card-payoff")
      document.getElementById("credit-card-payoff")?.scrollIntoView({ block: "start" });
  }, [cardsReady, householdId, summaryOnly]);

  const load = useCallback(async () => {
    const serial = ++readSerial.current;
    try {
      const refs = await client.request(
        { creditCards: { args: { householdId }, view: creditCardsView } },
        { mode: "network-only" },
      );
      const result = await client.readView<
        HouseholdCreditCardsRecord,
        ViewSelection<typeof creditCardsView>,
        typeof creditCardsView
      >(creditCardsView, refs.creditCards);
      if (serial !== readSerial.current) return;
      if (result.data.householdId !== householdId)
        throw new Error("Credit card household mismatch.");
      setRecord(result.data);
      setError(null);
    } catch (reason) {
      if (serial === readSerial.current)
        setError(
          reason instanceof Error
            ? reason.message
            : "Credit card payoff is temporarily unavailable.",
        );
    } finally {
      if (serial === readSerial.current) setRefreshing(false);
    }
  }, [client, householdId]);

  useEffect(() => {
    readSerial.current += 1;
    void load();
    return () => {
      readSerial.current += 1;
    };
  }, [householdId, load, strategyRevision]);

  const startEdit = (card: HouseholdCreditCardsRecord["cards"][number]) => {
    setDraft(draftFrom(card.statement?.statement ?? null));
    setEditing(card.account.id);
    setActionError(null);
    requestRef.current = null;
  };
  const updateDraft = (next: Draft) => {
    setDraft(next);
    requestRef.current = null;
    setActionError(null);
  };
  const save = async (
    event: FormEvent<HTMLFormElement>,
    card: HouseholdCreditCardsRecord["cards"][number],
  ) => {
    event.preventDefault();
    if (!draft || draft.balance === null || draft.minimumPayment === null) {
      setActionError("Enter the balance and minimum payment.");
      return;
    }
    const enteredApr = draft.annualAprPercent.trim();
    if (!/^\d+(?:\.\d{1,6})?$/.test(enteredApr) || Number(enteredApr) > 100) {
      setActionError("Enter an APR from 0 to 100, with up to six decimal places.");
      return;
    }
    const [wholePart, fractionalPart = ""] = enteredApr.split(".");
    const apr =
      `${wholePart.replace(/^0+(?=\d)/, "")}${fractionalPart ? `.${fractionalPart.replace(/0+$/, "")}` : ""}`.replace(
        /\.$/,
        "",
      );
    if (!draft.asOfOn || !draft.nextPaymentOn || !draft.source.trim()) {
      setActionError("Complete both dates and the statement source.");
      return;
    }
    const input = {
      householdId,
      expectedRevision: card.statement?.revision ?? 0,
      requestId: "",
      statement: {
        accountId: card.account.id,
        asOfOn: draft.asOfOn,
        balance: { currency: card.account.currency, minor: draft.balance },
        annualAprPercent: apr,
        minimumPayment: { currency: card.account.currency, minor: draft.minimumPayment },
        nextPaymentOn: draft.nextPaymentOn,
        source: draft.source.trim(),
      },
    };
    const fingerprint = JSON.stringify({ ...input, requestId: undefined });
    if (requestRef.current?.fingerprint !== fingerprint)
      requestRef.current = { fingerprint, id: crypto.randomUUID() };
    readSerial.current += 1;
    setRefreshing(false);
    setBusy(true);
    setActionError(null);
    try {
      const result = await client.mutations.creditCard.save({
        input: { ...input, requestId: requestRef.current.id },
        view: creditCardsView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("The statement save was not confirmed.");
      readSerial.current += 1;
      setRecord(result.result);
      setEditing(null);
      setDraft(null);
      requestRef.current = null;
    } catch (reason) {
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Statement could not be saved. Retry to confirm the same request.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (!record || record.householdId !== householdId) {
    return error ? (
      <section aria-label="Credit card payoff" role="region" {...stylex.props(styles.root)}>
        <h2 {...stylex.props(styles.heading)}>Credit card payoff</h2>
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            setRefreshing(true);
            setError(null);
            void load();
          }}
          disabled={refreshing}
        >
          Retry
        </Button>
      </section>
    ) : (
      <PendingSignal />
    );
  }
  if (record.cards.length === 0) return null;
  const outdatedProjection = record.strategyRevision < strategyRevision;

  return (
    <section
      id={summaryOnly ? undefined : "credit-card-payoff"}
      aria-label="Credit card payoff"
      aria-busy={refreshing}
      {...stylex.props(styles.root, summaryOnly && styles.summaryRoot)}
    >
      <h2 {...stylex.props(styles.heading)}>Credit card payoff</h2>
      <Link href="/spending">Track card spending →</Link>
      {refreshing && !error ? <PendingSignal /> : null}
      {error ? (
        <p role="alert" {...stylex.props(styles.error)}>
          {error}{" "}
          <Button
            variant="secondary"
            size="compact"
            onClick={() => {
              setRefreshing(true);
              setError(null);
              void load();
            }}
            disabled={refreshing}
          >
            Retry
          </Button>
        </p>
      ) : null}
      <div
        {...stylex.props(
          styles.cards,
          summaryOnly && styles.summaryCards,
          summaryOnly && record.cards.length === 1 && styles.summarySingle,
        )}
      >
        {record.cards.map((card) => {
          const statement = card.statement?.statement;
          const payoff = outdatedProjection ? null : card.payoff;
          const isEditing = editing === card.account.id;
          const savedRule = record.debtRules.some(
            (rule) => rule.target.kind === "debt" && rule.target.id === card.account.id,
          );
          const unavailable = payoff?.status === "unavailable" ? payoff.reasons : [];
          const first = payoff?.status === "available" ? payoff.projection.rows[0] : undefined;
          const upcoming = payoff?.status === "available" ? payoff.projection.rows : [];
          const projection = payoff?.status === "available" ? payoff.projection : null;
          const paidOff = projection?.status === "paid-off";
          const hasBalance = BigInt(statement?.balance.minor ?? "0") > 0n;
          const minimumShortfall = upcoming.some((row) => BigInt(row.minimumShortfall.minor) > 0n);
          const chartable = projection && hasBalance && projection.rows.length > 0;
          const editBudget = (
            <a {...stylex.props(styles.link)} href="/budget#household-budget">
              Edit budget
            </a>
          );
          if (summaryOnly) {
            const summaryMessage = !statement
              ? "Statement needed"
              : outdatedProjection
                ? "Updating payoff"
                : payoff?.status === "unavailable"
                  ? summaryReasonText(unavailable, savedRule)
                  : projection?.status === "schedule-exhausted"
                    ? "Payment schedule ends before payoff"
                    : projection?.status === "horizon-exceeded"
                      ? "Payoff beyond projection horizon"
                      : minimumShortfall
                        ? "Planned payment below minimum"
                        : null;
            const nextPayment = upcoming[0];
            const payoffLabel = paidOff
              ? projection.payoffOn
                ? formatPlanCalendarDate(projection.payoffOn)
                : "Paid off"
              : projection?.payoffOn
                ? formatPlanCalendarDate(projection.payoffOn)
                : projection?.status === "schedule-exhausted"
                  ? "Schedule ends early"
                  : projection
                    ? "Beyond projection"
                    : outdatedProjection
                      ? "Updating"
                      : "Not estimated";
            return (
              <Surface key={card.account.id} padding="md">
                <section aria-label={card.account.name} {...stylex.props(styles.summaryCard)}>
                  <div {...stylex.props(styles.top)}>
                    <h3 {...stylex.props(styles.accountName)}>{card.account.name}</h3>
                    <a {...stylex.props(styles.link)} href="/budget#credit-card-payoff">
                      Budget details
                    </a>
                  </div>
                  {statement ? (
                    <div
                      {...stylex.props(styles.summaryBody, chartable && styles.summaryWithChart)}
                    >
                      <div {...stylex.props(styles.balance, styles.summaryBalanceBlock)}>
                        <span {...stylex.props(styles.label)}>Balance owed</span>
                        <strong {...stylex.props(styles.summaryBalance)}>
                          {formatMoneyValue(statement.balance)}
                        </strong>
                      </div>
                      {chartable ? (
                        <div {...stylex.props(styles.summaryPlot)}>
                          <CreditCardPayoffChart
                            name={card.account.name}
                            statement={statement}
                            rows={projection.rows}
                            density="compact"
                          />
                        </div>
                      ) : null}
                      <div {...stylex.props(styles.summaryMetrics)}>
                        <Metric label="Budgeted payoff" value={payoffLabel ?? "Date unavailable"} />
                        <Metric
                          label={nextPayment || paidOff ? "Next payment" : "Statement minimum"}
                          value={
                            nextPayment
                              ? `${formatMoneyValue(nextPayment.payment)} · ${formatPlanCalendarDate(nextPayment.paymentOn)}`
                              : paidOff
                                ? "Paid off"
                                : `${formatMoneyValue(statement.minimumPayment)} minimum · ${formatPlanCalendarDate(statement.nextPaymentOn)}`
                          }
                        />
                      </div>
                      <p {...stylex.props(styles.metadata, styles.summaryMetadata)}>
                        {statement.annualAprPercent}% APR · Statement {statement.asOfOn}
                      </p>
                    </div>
                  ) : (
                    <p role="status" {...stylex.props(styles.summaryState)}>
                      {summaryMessage}
                    </p>
                  )}
                  {statement && summaryMessage ? (
                    <p
                      role={minimumShortfall ? "alert" : "status"}
                      {...stylex.props(styles.summaryState)}
                    >
                      {summaryMessage}
                    </p>
                  ) : null}
                </section>
              </Surface>
            );
          }
          return (
            <Surface key={card.account.id} padding="md">
              <section aria-label={card.account.name} {...stylex.props(styles.card)}>
                <div {...stylex.props(styles.top)}>
                  <h3 {...stylex.props(styles.accountName)}>{card.account.name}</h3>
                  {!readOnly ? (
                    <Button
                      variant="secondary"
                      size="compact"
                      disabled={busy}
                      onClick={() =>
                        isEditing
                          ? (setEditing(null), setDraft(null), setActionError(null))
                          : startEdit(card)
                      }
                    >
                      {isEditing ? "Cancel" : statement ? "Update statement" : "Add statement"}
                    </Button>
                  ) : null}
                </div>
                {statement ? (
                  <>
                    <div {...stylex.props(styles.balance)}>
                      <span {...stylex.props(styles.label)}>Balance owed</span>
                      <strong {...stylex.props(styles.amount)}>
                        {formatMoneyValue(statement.balance)}
                      </strong>
                    </div>
                    <div {...stylex.props(styles.terms)}>
                      <span>{statement.annualAprPercent}% APR</span>
                      <span>{formatMoneyValue(statement.minimumPayment)} minimum</span>
                      <span>Due {formatPlanCalendarDate(statement.nextPaymentOn)}</span>
                    </div>
                    {payoff?.status === "available" ? (
                      <>
                        {payoff.projection.rows.length > 0 ? (
                          <CreditCardPayoffChart
                            name={card.account.name}
                            statement={statement}
                            rows={payoff.projection.rows}
                          />
                        ) : null}
                        <div {...stylex.props(styles.metrics)}>
                          <Metric
                            label="Budgeted payoff"
                            value={
                              formatPlanCalendarDate(payoff.projection.payoffOn) ??
                              (payoff.projection.status === "paid-off"
                                ? "Paid off"
                                : payoff.projection.status === "schedule-exhausted"
                                  ? "Not yet scheduled"
                                  : "Beyond projection horizon")
                            }
                          />
                          <Metric
                            label={
                              payoff.projection.status === "schedule-exhausted"
                                ? "Interest over known payments"
                                : "Projected interest"
                            }
                            value={formatMoneyValue(payoff.projection.totalInterest)}
                          />
                          <Metric
                            label="Next budget payment"
                            value={first ? formatMoneyValue(first.payment) : "Paid off"}
                          />
                        </div>
                        {payoff.projection.status === "schedule-exhausted" ? (
                          <p {...stylex.props(styles.note)}>
                            The known payments end with{" "}
                            {formatMoneyValue(payoff.projection.rows.at(-1)!.closingBalance)}{" "}
                            remaining. Add future pay dates or extend the saved payment rule to
                            estimate payoff.
                          </p>
                        ) : null}
                        {upcoming.some((row) => BigInt(row.minimumShortfall.minor) > 0n) ? (
                          <p role="status" {...stylex.props(styles.error)}>
                            Your budget falls below the statement minimum on a scheduled payment.
                            Check the payoff schedule. {editBudget}
                          </p>
                        ) : null}
                        <p {...stylex.props(styles.note)}>
                          Current APR, no new charges or fees. {editBudget}
                        </p>
                        <DataTableDisclosure label="Payoff schedule">
                          <div
                            {...stylex.props(styles.tableScroll)}
                            tabIndex={0}
                            role="region"
                            aria-label={`${card.account.name} payoff schedule`}
                          >
                            <table
                              aria-label={`${card.account.name} payoff schedule`}
                              {...stylex.props(styles.table, dataTableStyles.table)}
                            >
                              <DataTableHeader>
                                {[
                                  "Payment date",
                                  "Opening balance",
                                  "Interest",
                                  "Budget events",
                                  "Budget payment",
                                  "Minimum shortfall",
                                  "Balance after payment",
                                ].map((label) => (
                                  <th
                                    key={label}
                                    scope="col"
                                    {...stylex.props(
                                      styles.cell,
                                      dataTableStyles.cell,
                                      dataTableStyles.header,
                                    )}
                                  >
                                    {label}
                                  </th>
                                ))}
                              </DataTableHeader>
                              <tbody>
                                {upcoming.map((row) => (
                                  <tr key={row.paymentOn}>
                                    <th
                                      scope="row"
                                      {...stylex.props(
                                        styles.cell,
                                        dataTableStyles.cell,
                                        dataTableStyles.rowLabel,
                                      )}
                                    >
                                      {row.paymentOn}
                                    </th>
                                    {[row.openingBalance, row.interest].map((value, index) => (
                                      <td
                                        key={index}
                                        {...stylex.props(styles.cell, dataTableStyles.cell)}
                                      >
                                        {formatMoneyValue(value)}
                                      </td>
                                    ))}
                                    <td {...stylex.props(styles.cell, dataTableStyles.cell)}>
                                      {row.appliedPayments
                                        .map(
                                          (payment) =>
                                            `${payment.on} ${formatMoneyValue(payment.amount)}`,
                                        )
                                        .join("; ") || "—"}
                                    </td>
                                    {[row.payment, row.minimumShortfall, row.closingBalance].map(
                                      (value, index) => (
                                        <td
                                          key={index}
                                          {...stylex.props(styles.cell, dataTableStyles.cell)}
                                        >
                                          {formatMoneyValue(value)}
                                        </td>
                                      ),
                                    )}
                                    <td data-table-actions="" />
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </DataTableDisclosure>
                      </>
                    ) : outdatedProjection ? (
                      <p role="status" {...stylex.props(styles.note)}>
                        The saved budget changed. The payoff estimate will update when the card data
                        refreshes.
                      </p>
                    ) : unavailable.length ? (
                      <p role="status" {...stylex.props(styles.note)}>
                        {reasonText(unavailable, savedRule)} {editBudget}
                      </p>
                    ) : null}
                    <p {...stylex.props(styles.metadata)}>
                      Statement {statement.asOfOn} · {statement.source}
                    </p>
                  </>
                ) : (
                  <p {...stylex.props(styles.note)}>
                    Add a recent statement to see the balance and budget payoff estimate.
                  </p>
                )}
                {isEditing && draft ? (
                  <form {...stylex.props(styles.form)} onSubmit={(event) => void save(event, card)}>
                    <fieldset
                      disabled={busy}
                      style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
                    >
                      <div {...stylex.props(styles.fields)}>
                        <MoneyField
                          label="Balance owed"
                          currency={card.account.currency}
                          minor={draft.balance}
                          onChange={(balance) => updateDraft({ ...draft, balance })}
                        />
                        <Field
                          label="APR (%)"
                          required
                          hint="Annual percentage rate, from 0 to 100."
                        >
                          <input
                            required
                            inputMode="decimal"
                            value={draft.annualAprPercent}
                            onChange={(event) =>
                              updateDraft({ ...draft, annualAprPercent: event.target.value })
                            }
                          />
                        </Field>
                        <MoneyField
                          label="Minimum payment"
                          currency={card.account.currency}
                          minor={draft.minimumPayment}
                          onChange={(minimumPayment) => updateDraft({ ...draft, minimumPayment })}
                        />
                        <CalendarDateField
                          label="Statement date"
                          required
                          value={draft.asOfOn}
                          onChange={(asOfOn) => updateDraft({ ...draft, asOfOn })}
                        />
                        <CalendarDateField
                          label="Next payment date"
                          required
                          value={draft.nextPaymentOn}
                          onChange={(nextPaymentOn) => updateDraft({ ...draft, nextPaymentOn })}
                          minValue={draft.asOfOn || undefined}
                        />
                        <Field
                          label="Statement source"
                          required
                          hint="For example, issuer statement or manual entry."
                        >
                          <input
                            required
                            maxLength={256}
                            value={draft.source}
                            onChange={(event) =>
                              updateDraft({ ...draft, source: event.target.value })
                            }
                          />
                        </Field>
                      </div>
                      {actionError ? (
                        <p role="alert" {...stylex.props(styles.error)}>
                          {actionError}
                        </p>
                      ) : null}
                      <div>
                        <Button
                          type="submit"
                          disabled={busy || draft.balance === null || draft.minimumPayment === null}
                        >
                          {busy ? "Saving…" : "Save statement"}
                        </Button>
                      </div>
                    </fieldset>
                  </form>
                ) : null}
              </section>
            </Surface>
          );
        })}
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div {...stylex.props(styles.metric)}>
      <span {...stylex.props(styles.label)}>{label}</span>
      <strong {...stylex.props(styles.value)}>{value}</strong>
    </div>
  );
}

function reasonText(reasons: readonly string[], savedRule: boolean): string {
  if (reasons.includes("payment-schedule-exhausted"))
    return "There are no future payment dates in the saved schedule. Add future pay dates or extend the saved payment rule.";
  if (reasons.includes("debt-payment-missing") || !savedRule)
    return "No payment is assigned in the saved budget yet.";
  if (reasons.includes("future-percentage-basis-unknown"))
    return "The percentage allocation needs confirmed future paycheck amounts before payoff can be estimated.";
  if (reasons.includes("income-schedule-missing"))
    return "Add the income schedule linked to this budget allocation to estimate payoff.";
  if (reasons.includes("strategy-currency-mismatch"))
    return "The saved budget and card use different currencies.";
  return "The saved budget does not support a payoff estimate yet.";
}

function summaryReasonText(reasons: readonly string[], savedRule: boolean): string {
  if (reasons.includes("strategy-currency-mismatch")) return "Budget currency differs";
  if (reasons.includes("payment-schedule-exhausted")) return "Future payment dates needed";
  if (reasons.includes("debt-payment-missing") || !savedRule) return "Assign a budget payment";
  if (
    reasons.includes("future-percentage-basis-unknown") ||
    reasons.includes("ambiguous-percentage-base")
  )
    return "Confirmed paycheck amounts needed";
  if (reasons.includes("income-schedule-missing")) return "Pay schedule needed";
  return "Payoff not estimated";
}
