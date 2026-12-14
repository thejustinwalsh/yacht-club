"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import type {
  SpendingAssignmentRequest,
  SpendingSettingsRequest,
  SpendingSnapshot,
} from "../../packages/data/src/spending-contract";
import { Button, Surface } from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { Timestamp } from "../../packages/ui/timestamp";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { PlanSpending } from "./plan-spending";
import { spendingStyles as s } from "./spending-page.stylex";
import { HouseholdShell } from "./household-shell";
import { useMortgageHouseholdSession } from "./mortgage-household-session";

const endpoint = "/api/spending";
const unassignedCategory = "__unassigned__";

async function readError(response: Response): Promise<string> {
  try {
    const value: unknown = await response.json();
    if (typeof value === "object" && value !== null) {
      if ("message" in value && typeof value.message === "string") return value.message;
      if ("error" in value && typeof value.error === "string") return value.error;
    }
  } catch {
    // The route may return an empty auth/error response.
  }
  return "Spending could not be saved. Try again.";
}

function money(minor: string, currency: string) {
  return formatMoneyValue({ minor, currency });
}

function shortDate(value: string, timeZone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(date);
}

function periodRange(snapshot: SpendingSnapshot) {
  const date = (value: string, includeYear = false) => {
    const [year, month, day] = value.slice(0, 10).split("-").map(Number);
    const parsed = new Date(Date.UTC(year!, month! - 1, day!));
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      ...(includeYear ? { year: "numeric" as const } : {}),
      timeZone: "UTC",
    }).format(parsed);
  };
  const startYear = snapshot.period.start.slice(0, 4);
  const endYear = snapshot.period.end.slice(0, 4);
  return `${date(snapshot.period.start, startYear !== endYear)} – ${date(snapshot.period.end, true)}`;
}

function AccountCard({
  account,
  currency,
}: {
  account: SpendingSnapshot["accounts"][number];
  currency: string;
}) {
  const kind = account.kind === "credit" ? "Card" : account.kind.replaceAll("-", " ");
  return (
    <Surface as="article" padding="md" className={stylex.props(s.account).className}>
      <header {...stylex.props(s.accountHeader)}>
        <div {...stylex.props(s.accountNameGroup)}>
          <h3 {...stylex.props(s.accountName)}>{account.name}</h3>
          <span {...stylex.props(s.accountMeta)}>
            {kind} · {account.currency}
          </span>
        </div>
      </header>
      <div {...stylex.props(s.accountTotals)}>
        <div {...stylex.props(s.accountTotal)}>
          <span {...stylex.props(s.metricLabel)}>Purchases</span>
          <span {...stylex.props(s.accountAmount)}>
            {money(account.periodPurchaseMinor, account.currency)}
          </span>
        </div>
        <div {...stylex.props(s.accountTotal)}>
          <span {...stylex.props(s.metricLabel)}>Refunds</span>
          <span {...stylex.props(s.accountAmount, s.accountRefund)}>
            {money(account.periodRefundMinor, account.currency)}
          </span>
        </div>
      </div>
      {account.currency !== currency ? (
        <span {...stylex.props(s.accountMeta)}>Totals stay in {account.currency}.</span>
      ) : null}
    </Surface>
  );
}

function CategoryRow({
  category,
  currency,
}: {
  category: SpendingSnapshot["categories"][number];
  currency: string;
}) {
  const budget = category.budgetMinor === null ? null : BigInt(category.budgetMinor);
  const attributedNet =
    BigInt(category.attributedPurchaseMinor) - BigInt(category.attributedRefundMinor);
  const usageBasisPoints =
    budget === null || budget <= 0n
      ? null
      : Number(
          ((attributedNet < 0n ? 0n : attributedNet > budget ? budget : attributedNet) * 10_000n) /
            budget,
        );

  return (
    <li {...stylex.props(s.categoryRow)}>
      <span {...stylex.props(s.categoryHeading)}>
        <span {...stylex.props(s.categoryName)}>{category.name}</span>
        {usageBasisPoints === null ? null : (
          <span
            role="progressbar"
            aria-label={`${category.name} budget used`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={usageBasisPoints / 100}
            {...stylex.props(s.categoryMeter)}
          >
            <span
              {...stylex.props(s.categoryMeterFill)}
              style={{ width: `${usageBasisPoints / 100}%` }}
            />
          </span>
        )}
      </span>
      <span {...stylex.props(s.categoryAmounts)}>
        <span>
          {category.budgetMinor === null
            ? "Budget unknown"
            : `Budget ${money(category.budgetMinor, currency)}`}
        </span>
        <span>
          Spent {money(category.attributedPurchaseMinor, currency)}
          {BigInt(category.attributedRefundMinor) > 0n
            ? ` · ${money(category.attributedRefundMinor, currency)} refunded`
            : ""}
        </span>
      </span>
      <span {...stylex.props(s.categoryRemaining)}>
        {category.remainingMinor === null
          ? "Unknown"
          : `${money(category.remainingMinor, currency)} left`}
      </span>
    </li>
  );
}

function ChargeRow({
  charge,
  snapshot,
  readOnly,
  onAssign,
}: {
  charge: SpendingSnapshot["recentCharges"][number];
  snapshot: SpendingSnapshot;
  readOnly: boolean;
  onAssign: (
    charge: SpendingSnapshot["recentCharges"][number],
    categoryId: string,
    learnMerchantRule: boolean,
  ) => Promise<void>;
}) {
  const currentCategoryId = charge.categoryId ?? unassignedCategory;
  const [categoryId, setCategoryId] = useState(currentCategoryId);
  const [learnMerchantRule, setLearnMerchantRule] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = categoryId !== currentCategoryId;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dirty || busy || readOnly) return;
    setBusy(true);
    setMessage("");
    try {
      await onAssign(
        charge,
        categoryId === unassignedCategory ? "" : categoryId,
        learnMerchantRule,
      );
      setMessage("Saved");
      setLearnMerchantRule(false);
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Category could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const categoryOptions = [
    { id: unassignedCategory, label: "Unassigned" },
    ...snapshot.categoryOptions.map((option) => ({ id: option.id, label: option.name })),
  ];
  return (
    <tr {...stylex.props(s.tableRow)}>
      <td data-label="Date" {...stylex.props(s.td, s.date, s.mobileNoLabel)}>
        <span {...stylex.props(s.dateDesktop)}>
          <Timestamp value={charge.postedAt} timeZone={snapshot.timeZone} />
        </span>
        <time dateTime={charge.postedAt} {...stylex.props(s.dateCompact)}>
          {shortDate(charge.postedAt, snapshot.timeZone)}
        </time>
      </td>
      <td data-label="Charge" {...stylex.props(s.td, s.mobileCharge, s.mobileNoLabel)}>
        <div {...stylex.props(s.charge)}>
          <span {...stylex.props(s.chargeName)}>{charge.description}</span>
          {charge.kind === "refund" ? (
            <span {...stylex.props(s.chargeMerchant)}>Refund</span>
          ) : null}
        </div>
      </td>
      <td data-label="Account" {...stylex.props(s.td, s.mobileAccount, s.mobileNoLabel)}>
        {charge.accountName}
      </td>
      <td data-label="State" {...stylex.props(s.td, s.mobileState)}>
        <span {...stylex.props(s.posted)}>Posted</span>
      </td>
      <td
        data-label="Category"
        {...stylex.props(s.td, s.attributionCell, s.mobileCategory, s.mobileNoLabel)}
      >
        <form onSubmit={submit} {...stylex.props(s.categoryForm)}>
          <SelectField
            label="Category"
            value={categoryId}
            disabled={readOnly || busy || charge.currency !== snapshot.period.currency}
            onChange={setCategoryId}
            options={categoryOptions}
            hint={
              charge.currency === snapshot.period.currency
                ? undefined
                : `Budgets use ${snapshot.period.currency}; this charge is ${charge.currency}.`
            }
          />
          {dirty && !readOnly && charge.currency === snapshot.period.currency ? (
            <div {...stylex.props(s.categoryForm)}>
              {charge.merchantAvailable && categoryId !== unassignedCategory ? (
                <label {...stylex.props(s.remember)}>
                  <input
                    type="checkbox"
                    checked={learnMerchantRule}
                    onChange={(event) => setLearnMerchantRule(event.target.checked)}
                    disabled={busy}
                    {...stylex.props(s.checkbox)}
                  />
                  Remember category for this merchant
                </label>
              ) : null}
              <Button type="submit" size="compact" variant="secondary" disabled={busy}>
                {busy ? "Saving" : "Save category"}
              </Button>
            </div>
          ) : null}
          <span aria-live="polite" {...stylex.props(s.statusMessage)}>
            {message}
          </span>
        </form>
      </td>
      <td
        data-label="Amount"
        {...stylex.props(
          s.td,
          s.mobileAmount,
          s.mobileNoLabel,
          s.chargeAmount,
          charge.kind === "refund" ? s.refund : s.purchase,
        )}
      >
        {money(charge.amountMinor, charge.currency)}
      </td>
    </tr>
  );
}

export function SpendingPage() {
  const { householdId, role, loading: sessionLoading } = useMortgageHouseholdSession();
  const [snapshotState, setSnapshotState] = useState<{
    householdId: string;
    snapshot: SpendingSnapshot;
  } | null>(null);
  const snapshot =
    snapshotState &&
    snapshotState.householdId === householdId &&
    snapshotState.snapshot.role === role
      ? snapshotState.snapshot
      : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const [assignmentMessage, setAssignmentMessage] = useState("");
  const requestIds = useRef(new Map<string, string>());

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(endpoint, { cache: "no-store", signal });
    if (!response.ok) throw new Error(await readError(response));
    return (await response.json()) as SpendingSnapshot;
  }, []);

  useEffect(() => {
    if (sessionLoading || !householdId) return;
    const abort = new AbortController();
    void load(abort.signal)
      .then((next) => {
        if (!abort.signal.aborted) {
          setSnapshotState({ householdId, snapshot: next });
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "Spending could not be loaded. Try again.",
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [householdId, load, sessionLoading]);

  const retryLoad = () => {
    if (!householdId) return;
    setLoading(true);
    setError(null);
    void load()
      .then((next) => setSnapshotState({ householdId, snapshot: next }))
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error ? cause.message : "Spending could not be loaded. Try again.",
        );
      })
      .finally(() => setLoading(false));
  };

  const requestIdFor = (key: string) => {
    let requestId = requestIds.current.get(key);
    if (!requestId) {
      requestId = crypto.randomUUID();
      requestIds.current.set(key, requestId);
    }
    return requestId;
  };

  const assign = async (
    charge: SpendingSnapshot["recentCharges"][number],
    categoryId: string,
    learnMerchantRule: boolean,
  ) => {
    if (!householdId) throw new Error("Household access is required.");
    const expectedRevision = charge.assignmentRevision;
    const key = `${charge.id}:${charge.sourceRevision}:${expectedRevision ?? "none"}:${categoryId}:${learnMerchantRule}`;
    const request: SpendingAssignmentRequest = {
      action: "assign",
      sourceId: charge.id,
      sourceRevision: charge.sourceRevision,
      expectedRevision,
      categoryId: categoryId || null,
      learnMerchantRule,
      requestId: requestIdFor(key),
    };
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
    if (!response.ok) throw new Error(await readError(response));
    const next = (await response.json()) as SpendingSnapshot;
    setSnapshotState({ householdId, snapshot: next });
    const categoryName =
      next.categoryOptions.find((option) => option.id === (categoryId || null))?.name ??
      (categoryId ? "the selected category" : "Unassigned");
    setAssignmentMessage(`${charge.description}: ${categoryName} saved.`);
    requestIds.current.delete(key);
  };

  const toggleClassification = async (enabled: boolean) => {
    if (!snapshot || !householdId || settingsBusy) return;
    setSettingsBusy(true);
    setSettingsMessage("");
    const request: SpendingSettingsRequest = {
      action: "automation",
      enabled,
      requestId: requestIdFor(`automation:${enabled}:${snapshot.asOf}`),
    };
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new Error(await readError(response));
      setSnapshotState({ householdId, snapshot: (await response.json()) as SpendingSnapshot });
      setSettingsMessage(enabled ? "Classification enabled." : "Classification paused.");
    } catch (cause) {
      setSettingsMessage(
        cause instanceof Error ? cause.message : "Setting could not be saved. Try again.",
      );
    } finally {
      setSettingsBusy(false);
    }
  };

  const content =
    sessionLoading || (Boolean(householdId) && (loading || (!snapshot && !error))) ? (
      <p role="status" {...stylex.props(s.empty)}>
        Loading spending…
      </p>
    ) : !householdId ? (
      <p role="alert" {...stylex.props(s.error)}>
        Sign in with household access to view spending.
      </p>
    ) : error ? (
      <div>
        <p role="alert" {...stylex.props(s.error)}>
          {error}
        </p>
        <Button variant="secondary" onClick={retryLoad}>
          Try again
        </Button>
      </div>
    ) : snapshot ? (
      <div {...stylex.props(s.page)}>
        <div {...stylex.props(s.toolbar)}>
          <div {...stylex.props(s.period)}>
            <span {...stylex.props(s.periodLabel)}>
              {snapshot.period.kind === "pay-period" ? "Pay period" : "Month"} ·{" "}
              {periodRange(snapshot)}
            </span>
            <span {...stylex.props(s.periodLabel)}>
              Updated <Timestamp value={snapshot.asOf} timeZone={snapshot.timeZone} />
            </span>
          </div>
        </div>

        <Surface padding="none" tone="subtle" className={stylex.props(s.metricSurface).className}>
          <div {...stylex.props(s.metricLead)}>
            <span {...stylex.props(s.metricLabel)}>Net spending</span>
            <strong {...stylex.props(s.metricValue)}>
              {money(snapshot.summary.netMinor, snapshot.period.currency)}
            </strong>
            <span {...stylex.props(s.metricDetail)}>{periodRange(snapshot)}</span>
          </div>
          <div {...stylex.props(s.metricPair)}>
            <span {...stylex.props(s.metricLabel)}>Purchases</span>
            <span {...stylex.props(s.metricPairValue)}>
              {money(snapshot.summary.purchaseMinor, snapshot.period.currency)}
            </span>
          </div>
          <div {...stylex.props(s.metricPair)}>
            <span {...stylex.props(s.metricLabel)}>Refunds</span>
            <span {...stylex.props(s.metricPairValue, s.refundValue)}>
              {money(snapshot.summary.refundMinor, snapshot.period.currency)}
            </span>
          </div>
        </Surface>

        <section {...stylex.props(s.accountsSection)} aria-labelledby="spending-accounts-title">
          <header {...stylex.props(s.sectionHeading)}>
            <h2 id="spending-accounts-title" {...stylex.props(s.sectionTitle)}>
              Cards and accounts
            </h2>
            <span {...stylex.props(s.sectionMeta)}>{snapshot.accounts.length} accounts</span>
          </header>
          {snapshot.accounts.length ? (
            <div {...stylex.props(s.accountGrid)}>
              {snapshot.accounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  currency={snapshot.period.currency}
                />
              ))}
            </div>
          ) : (
            <p {...stylex.props(s.empty)}>No spending accounts are connected.</p>
          )}
        </section>

        {snapshot.dailyActivity.length ? (
          <PlanSpending
            activity={{
              dailyActivity: snapshot.dailyActivity,
              netSpending: { currency: snapshot.period.currency, minor: snapshot.summary.netMinor },
            }}
            period={{ startsOn: snapshot.period.start, endsOn: snapshot.period.end }}
          />
        ) : null}

        <Surface as="section" padding="md" aria-labelledby="spending-categories-title">
          <div {...stylex.props(s.activity)}>
            <header {...stylex.props(s.sectionHeading)}>
              <h2 id="spending-categories-title" {...stylex.props(s.sectionTitle)}>
                Category budgets
              </h2>
              <span {...stylex.props(s.sectionMeta)}>{snapshot.period.label}</span>
            </header>
            {snapshot.categories.length ? (
              <ul {...stylex.props(s.categories)}>
                {snapshot.categories.map((category) => (
                  <CategoryRow
                    key={category.id}
                    category={category}
                    currency={snapshot.period.currency}
                  />
                ))}
              </ul>
            ) : (
              <p {...stylex.props(s.empty)}>No category budgets are set.</p>
            )}
            {snapshot.unassignedCount > 0 ? (
              <p {...stylex.props(s.unassigned)}>
                <span {...stylex.props(s.unassignedCount)}>{snapshot.unassignedCount}</span>
                posted {snapshot.unassignedCount === 1 ? "charge is" : "charges are"} unassigned.
              </p>
            ) : null}
          </div>
        </Surface>

        <Surface as="section" padding="md" aria-labelledby="recent-charges-title">
          <div {...stylex.props(s.activity)}>
            <header {...stylex.props(s.sectionHeading)}>
              <h2 id="recent-charges-title" {...stylex.props(s.sectionTitle)}>
                Recent charges
              </h2>
              <span {...stylex.props(s.sectionMeta)}>
                Posted activity · {snapshot.recentCharges.length} shown
              </span>
            </header>
            <span role="status" aria-live="polite" {...stylex.props(s.statusMessage)}>
              {assignmentMessage}
            </span>
            {snapshot.recentCharges.length ? (
              <div {...stylex.props(s.tableWrap)}>
                <table {...stylex.props(s.table)}>
                  <caption className="sr-only">
                    Posted purchases and refunds in {snapshot.period.label}
                  </caption>
                  <thead {...stylex.props(s.tableHead)}>
                    <tr>
                      <th scope="col" {...stylex.props(s.th)}>
                        Date
                      </th>
                      <th scope="col" {...stylex.props(s.th)}>
                        Charge
                      </th>
                      <th scope="col" {...stylex.props(s.th)}>
                        Account
                      </th>
                      <th scope="col" {...stylex.props(s.th)}>
                        State
                      </th>
                      <th scope="col" {...stylex.props(s.th)}>
                        Category
                      </th>
                      <th scope="col" {...stylex.props(s.th)}>
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody {...stylex.props(s.tableBody)}>
                    {snapshot.recentCharges.map((charge) => (
                      <ChargeRow
                        key={`${charge.id}:${charge.assignmentRevision ?? "none"}`}
                        charge={charge}
                        snapshot={snapshot}
                        readOnly={snapshot.role === "read-only"}
                        onAssign={assign}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p {...stylex.props(s.empty)}>No posted purchases or refunds in this period.</p>
            )}
          </div>
        </Surface>

        {snapshot.role === "owner" ? (
          <Surface as="section" padding="md" aria-labelledby="classification-title">
            <div {...stylex.props(s.automation)}>
              <div>
                <h2 id="classification-title" {...stylex.props(s.sectionTitle)}>
                  Charge classification
                </h2>
                <p {...stylex.props(s.metricDetail)}>
                  When enabled, new charge descriptions are sent to the household’s configured model
                  for category suggestions.
                </p>
              </div>
              <label {...stylex.props(s.toggle)}>
                <input
                  type="checkbox"
                  checked={snapshot.classification.enabled}
                  disabled={settingsBusy}
                  onChange={(event) => void toggleClassification(event.target.checked)}
                  {...stylex.props(s.checkbox)}
                />
                Classify new charges
              </label>
              <span role="status" aria-live="polite" {...stylex.props(s.sectionMeta)}>
                {settingsBusy ? "Saving…" : settingsMessage}
              </span>
              <span {...stylex.props(s.sectionMeta)}>
                {snapshot.classification.pending} pending · {snapshot.classification.review} to
                review · {snapshot.classification.failed} failed
              </span>
            </div>
          </Surface>
        ) : null}
      </div>
    ) : null;

  return <HouseholdShell title="Spending">{content}</HouseholdShell>;
}
