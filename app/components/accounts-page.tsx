"use client";
import Link from "next/link";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import {
  createLedgerClient,
  ledgerView,
  ledgerAccountCreatedView,
  type HouseholdLedgerRecord,
} from "../../packages/data/src/ledger-client";
import {
  TransferMatchEditor,
  AccountEditor,
  ManualEntryEditor,
  type AccountEditorValue,
  type ManualEntryEditorValue,
} from "../../packages/ui/ledger";
import { Button, FieldGroup, SourceStamp, Status, Surface } from "../../packages/ui";
import { LedgerCsvImport } from "../../packages/ui/ledger-csv";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { RouteAssistant } from "./route-assistant";
import { ledgerHelp } from "./ledger-help";
import { HouseholdShell } from "./household-shell";
import { AccountConnections } from "./account-connections";
import { AccountSummary } from "./account-summary";
import { ActivityRow } from "../../packages/ui/activity-row";
import { s } from "./accounts-page.stylex";
const emptyAccount: AccountEditorValue = { name: "", kind: null, currency: "" };
const emptyEntry: ManualEntryEditorValue = {
  accountId: "",
  amountMinor: null,
  direction: null,
  classification: null,
  status: null,
  timestamp: "",
};
function subscribeToHashChange(notify: () => void) {
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}
function connectionLinkIsActive() {
  return window.location.hash === "#connections";
}
function serverConnectionLinkIsActive() {
  return false;
}
function setupContinuationIsActive() {
  return new URLSearchParams(window.location.search).get("setup") === "continue";
}
function serverSetupContinuationIsActive() {
  return false;
}
function AccountsContent() {
  const [client] = useState(() => createLedgerClient());
  const [importRevision, setImportRevision] = useState(0);
  const refreshRecords = useCallback(() => setImportRevision((revision) => revision + 1), []);
  const [record, setRecord] = useState<HouseholdLedgerRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connectionSessionInvalid, setConnectionSessionInvalid] = useState(false);
  const linkedConnections = useSyncExternalStore(
    subscribeToHashChange,
    connectionLinkIsActive,
    serverConnectionLinkIsActive,
  );
  const setupContinuation = useSyncExternalStore(
    subscribeToHashChange,
    setupContinuationIsActive,
    serverSetupContinuationIsActive,
  );
  const [connectionsOpen, setConnectionsOpen] = useState<boolean>();
  const [form, setForm] = useState<"account" | "entry" | "match" | "csv" | null>(null);
  const [account, setAccount] = useState(emptyAccount);
  const [entry, setEntry] = useState(emptyEntry);
  const [postingSourceId, setPostingSourceId] = useState<string | null>(null);
  const [match, setMatch] = useState({ debitSourceId: "", creditSourceId: "" });
  const formTrigger = useRef<HTMLElement | null>(null);
  const matchRequest = useRef<string | null>(null);
  const accountRequest = useRef<string | null>(null),
    entryRequest = useRef<string | null>(null);
  const handleConnectionSessionInvalidated = useCallback(() => {
    if (connectionSessionInvalid) return;
    setConnectionSessionInvalid(true);
    setRecord(null);
    setError(null);
    setForm(null);
    setAccount(emptyAccount);
    setEntry(emptyEntry);
    setMatch({ debitSourceId: "", creditSourceId: "" });
    setPostingSourceId(null);
    refreshRecords();
  }, [connectionSessionInvalid, refreshRecords]);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    void (async () => {
      const response = await fetch("/api/session", {
        cache: "no-store",
        signal: abort.signal,
      });
      if (!response.ok) throw new Error("Sign in with household access to continue.");
      const { householdId } = await response.json();
      const refs = await client.request(
        { ledger: { args: { householdId }, view: ledgerView } },
        { mode: "network-only" },
      );
      const snapshot = await client.readView<
        HouseholdLedgerRecord,
        ViewSelection<typeof ledgerView>,
        typeof ledgerView
      >(ledgerView, refs.ledger);
      if (active && connectionSessionInvalid) {
        setRecord(null);
        setError(
          "Household access was refreshed, but connected account access still needs review. Reload after confirming your sign-in.",
        );
      } else if (active) setRecord(snapshot.data);
    })().catch((reason) => {
      if (active)
        setError(reason instanceof Error ? reason.message : "Accounts could not be loaded.");
    });
    return () => {
      active = false;
      abort.abort();
    };
  }, [client, connectionSessionInvalid, importRevision]);
  const fail = (reason: Error) => {
    if ("code" in reason && (reason.code === "UNAUTHORIZED" || reason.code === "FORBIDDEN")) {
      setRecord(null);
      setError("Your household session needs to be checked. Sign in again to continue.");
    }
    throw reason;
  };
  const paired = new Set(
    record?.pairs.flatMap((pair) => [pair.debitSourceId, pair.creditSourceId]) ?? [],
  );
  const superseded = new Set(
    record?.sources.flatMap((source) =>
      source.supersedesSourceId ? [source.supersedesSourceId] : [],
    ) ?? [],
  );
  const openForm = (next: "account" | "entry" | "match" | "csv", trigger?: HTMLElement) => {
    formTrigger.current = trigger ?? null;
    setForm(next);
    requestAnimationFrame(() => {
      const target = document.getElementById("ledger-form");
      target?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
        block: "start",
      });
      target?.focus({ preventScroll: true });
    });
  };
  const closeForm = () => {
    setForm(null);
    requestAnimationFrame(() => formTrigger.current?.focus());
  };
  return (
    <HouseholdShell title="Accounts">
      {setupContinuation ? (
        <Surface padding="md" className={stylex.props(s.setupContinuation).className}>
          <p {...stylex.props(s.continuationCopy)}>
            Add a manual account or connect an account, then return to finish setup.
          </p>
          <Link href="/setup" {...stylex.props(s.continuationLink)}>
            Finish setup
          </Link>
        </Surface>
      ) : null}
      {error ? (
        <FieldGroup legend="Let’s reconnect" description={error}>
          <Button onClick={() => location.reload()}>Try again</Button>
        </FieldGroup>
      ) : !record ? (
        <PendingSignal />
      ) : (
        <>
          <div {...stylex.props(s.toolbar)}>
            <Link href="/spending">Track spending →</Link>
            <div {...stylex.props(s.actions)}>
              <Button
                variant="secondary"
                disabled={record.role === "read-only"}
                onClick={(event) => openForm("account", event.currentTarget)}
              >
                Add account
              </Button>
              <Button
                disabled={record.role === "read-only" || record.accounts.length === 0}
                onClick={(event) => {
                  setPostingSourceId(null);
                  setEntry(emptyEntry);
                  entryRequest.current = null;
                  openForm("entry", event.currentTarget);
                }}
              >
                Add entry
              </Button>
              <Button
                variant="secondary"
                disabled={
                  record.role === "read-only" ||
                  !record.sources.some(
                    (source) =>
                      (source.classification === "transfer" ||
                        source.classification === "card-repayment") &&
                      !paired.has(source.sourceId) &&
                      !superseded.has(source.sourceId),
                  )
                }
                onClick={(event) => openForm("match", event.currentTarget)}
              >
                Match movement
              </Button>
              <Button
                variant="secondary"
                disabled={record.role === "read-only" || record.accounts.length === 0}
                onClick={(event) => openForm("csv", event.currentTarget)}
              >
                Import CSV
              </Button>
            </div>
            <Button
              variant="secondary"
              onClick={() => setImportRevision((revision) => revision + 1)}
            >
              Refresh records
            </Button>
          </div>
          <div {...stylex.props(s.columns)}>
            <Surface
              padding="md"
              className={stylex.props(s.accountPanel).className}
              aria-label="Accounts"
            >
              <div {...stylex.props(s.sectionHeader)}>
                <span {...stylex.props(s.sectionMeta)}>
                  {record.accounts.length} {record.accounts.length === 1 ? "account" : "accounts"}
                </span>
              </div>
              {record.accounts.length === 0 ? (
                <p>Add an account to begin recording activity.</p>
              ) : (
                <ul {...stylex.props(s.rows, s.accountRows)}>
                  {record.accounts.map((item) => {
                    const lastEntry = latestAccountSource(record.sources, item.id);
                    return (
                      <AccountSummary
                        key={item.id}
                        account={item}
                        lastEntry={lastEntry}
                        balance={
                          record.balances?.accounts.find(
                            (balance) => balance.accountId === item.id,
                          ) ?? null
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </Surface>
            <Surface
              padding="md"
              className={stylex.props(s.activityPanel).className}
              aria-labelledby="activity-title"
            >
              <div {...stylex.props(s.sectionHeader)}>
                <h2 id="activity-title" {...stylex.props(s.heading)}>
                  Activity
                </h2>
                <span {...stylex.props(s.sectionMeta)}>
                  {record.sources.length} {record.sources.length === 1 ? "entry" : "entries"}
                </span>
              </div>
              <p {...stylex.props(s.notice)}>Recorded activity · not a live balance</p>
              {record.sources.length === 0 ? (
                <p>No entries yet. Start with a dated opening balance or a recorded transaction.</p>
              ) : (
                <ul
                  aria-label="Recorded activity"
                  tabIndex={0}
                  {...stylex.props(s.rows, s.activity)}
                >
                  <li aria-hidden="true" {...stylex.props(s.activityHeader)}>
                    <span>Date</span>
                    <span>Activity</span>
                    <span>Account</span>
                    <span>Status</span>
                    <span>Amount</span>
                  </li>
                  {[...record.sources]
                    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
                    .map((item) => (
                      <ActivityRow
                        key={item.sourceId}
                        postedAt={item.postedAt}
                        account={
                          record.accounts.find((account) => account.id === item.accountId)?.name ??
                          "Account"
                        }
                        action={
                          item.status === "pending" && !superseded.has(item.sourceId) ? (
                            <Button
                              variant="secondary"
                              size="compact"
                              disabled={record.role === "read-only"}
                              onClick={(event) => {
                                setPostingSourceId(item.sourceId);
                                entryRequest.current = null;
                                setEntry({
                                  accountId: item.accountId,
                                  amountMinor: String(
                                    BigInt(item.amount.minor) < 0n
                                      ? -BigInt(item.amount.minor)
                                      : BigInt(item.amount.minor),
                                  ),
                                  direction: BigInt(item.amount.minor) < 0n ? "outflow" : "inflow",
                                  classification: item.classification,
                                  status: "posted",
                                  timestamp: "",
                                });
                                openForm("entry", event.currentTarget);
                              }}
                            >
                              Record posting
                            </Button>
                          ) : undefined
                        }
                        title={item.classification.replaceAll("-", " ")}
                        amount={formatMoneyValue(item.amount)}
                        source={
                          <SourceStamp
                            source={
                              item.sourceId.startsWith("manual:")
                                ? "Manual entry"
                                : "Imported entry"
                            }
                            kind={item.status === "pending" ? "pending" : "actual"}
                          />
                        }
                        status={
                          <Status
                            tone={item.status === "pending" ? "warning" : "success"}
                            icon={item.status === "pending" ? "clock" : "default"}
                          >
                            {superseded.has(item.sourceId) ? "Superseded" : item.status}
                            {(item.classification === "transfer" ||
                              item.classification === "card-repayment") &&
                            !paired.has(item.sourceId) &&
                            !superseded.has(item.sourceId)
                              ? " · Awaiting match"
                              : paired.has(item.sourceId)
                                ? " · Matched"
                                : ""}
                          </Status>
                        }
                      />
                    ))}
                </ul>
              )}
            </Surface>
          </div>
          <div {...stylex.props(s.secondary)}>
            {record.role === "owner" ? (
              <details
                id="connections"
                {...stylex.props(s.connectionDisclosure)}
                open={connectionsOpen ?? linkedConnections}
                onToggle={(event) => setConnectionsOpen(event.currentTarget.open)}
              >
                <summary {...stylex.props(s.disclosureSummary)}>
                  Provider connections and balance mapping
                </summary>
                <AccountConnections
                  householdId={record.householdId}
                  role={record.role}
                  accounts={record.accounts}
                  onRecordsChanged={refreshRecords}
                  onSessionInvalidated={handleConnectionSessionInvalidated}
                  onCreateAccount={async (input) => {
                    const result = await client.mutations.account.create({
                      input: {
                        householdId: record.householdId,
                        requestId: input.requestId,
                        name: input.name,
                        kind: input.kind,
                        currency: input.currency,
                      },
                      view: ledgerAccountCreatedView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Account creation was not confirmed.");
                    if (
                      result.result.householdId !== record.householdId ||
                      !result.result.createdAccountId
                    )
                      throw new Error("The created account could not be confirmed.");
                    const created = result.result.accounts.find(
                      (item) => item.id === result.result.createdAccountId,
                    );
                    if (!created) throw new Error("The created account was not returned.");
                    setRecord(result.result);
                    return { id: created.id, name: created.name, currency: created.currency };
                  }}
                />
              </details>
            ) : null}
            <div id="ledger-form" tabIndex={-1} {...stylex.props(s.formRegion)}>
              {form === "account" ? (
                <AccountEditor
                  value={account}
                  onChange={(value) => {
                    setAccount(value);
                    accountRequest.current = null;
                  }}
                  onSubmit={async (value) => {
                    accountRequest.current ??= crypto.randomUUID();
                    const result = await client.mutations.account.create({
                      input: {
                        householdId: record.householdId,
                        requestId: accountRequest.current,
                        ...value,
                        kind: value.kind as
                          | "checking"
                          | "savings"
                          | "credit"
                          | "investment"
                          | "cash",
                      },
                      view: ledgerView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Account save was not confirmed.");
                    setRecord(result.result);
                    setAccount(emptyAccount);
                    accountRequest.current = null;
                    setForm(null);
                  }}
                />
              ) : null}
              {form === "entry" ? (
                <ManualEntryEditor
                  key={postingSourceId ?? "new"}
                  postingPending={postingSourceId !== null}
                  submitLabel={postingSourceId ? "Save posted entry" : "Add entry"}
                  value={entry}
                  accounts={record.accounts.map((item) => ({
                    id: item.id,
                    label: item.name,
                    currency: item.currency,
                  }))}
                  onChange={(value) => {
                    setEntry(value);
                    entryRequest.current = null;
                  }}
                  onSubmit={async (value) => {
                    const selected = record.accounts.find((item) => item.id === value.accountId);
                    if (
                      !selected ||
                      value.amountMinor === null ||
                      !value.classification ||
                      !value.status ||
                      !value.direction
                    )
                      throw new Error("Complete the entry before saving.");
                    entryRequest.current ??= crypto.randomUUID();
                    const result = await client.mutations.ledger.import({
                      input: {
                        householdId: record.householdId,
                        requestId: entryRequest.current,
                        transactions: [
                          {
                            sourceId: `manual:${entryRequest.current}`,
                            ...(postingSourceId ? { supersedesSourceId: postingSourceId } : {}),
                            accountId: selected.id,
                            postedAt: value.timestamp,
                            amount: {
                              currency: selected.currency,
                              minor: String(
                                BigInt(value.amountMinor) *
                                  (value.direction === "outflow" ? -1n : 1n),
                              ),
                            },
                            classification: value.classification,
                            status: value.status,
                          },
                        ],
                        pairs: [],
                      },
                      view: ledgerView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Entry save was not confirmed.");
                    setRecord(result.result);
                    setEntry(emptyEntry);
                    setPostingSourceId(null);
                    entryRequest.current = null;
                    setForm(null);
                  }}
                />
              ) : null}
              {form === "csv" ? (
                <LedgerCsvImport
                  accounts={record.accounts.map((item) => ({
                    id: item.id,
                    label: item.name,
                    currency: item.currency,
                  }))}
                  sourceNamespace="csv"
                  readOnly={record.role === "read-only"}
                  onCommit={async (transactions, requestId) => {
                    const result = await client.mutations.ledger.import({
                      input: {
                        householdId: record.householdId,
                        requestId,
                        transactions,
                        pairs: [],
                      },
                      view: ledgerView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Import was not confirmed.");
                    setRecord(result.result);
                  }}
                />
              ) : null}
              {form === "match" ? (
                <TransferMatchEditor
                  value={match}
                  sources={record.sources
                    .filter(
                      (source) =>
                        (source.classification === "transfer" ||
                          source.classification === "card-repayment") &&
                        !paired.has(source.sourceId) &&
                        !superseded.has(source.sourceId),
                    )
                    .map((source) => ({
                      ...source,
                      accountLabel:
                        record.accounts.find((account) => account.id === source.accountId)?.name ??
                        "Account",
                    }))}
                  onChange={(value) => {
                    setMatch(value);
                    matchRequest.current = null;
                  }}
                  onSubmit={async (value) => {
                    const debit = record.sources.find(
                      (source) => source.sourceId === value.debitSourceId,
                    );
                    if (
                      !debit ||
                      (debit.classification !== "transfer" &&
                        debit.classification !== "card-repayment")
                    )
                      throw new Error("Select the movement to match.");
                    matchRequest.current ??= crypto.randomUUID();
                    const result = await client.mutations.ledger.import({
                      input: {
                        householdId: record.householdId,
                        requestId: matchRequest.current,
                        transactions: [],
                        pairs: [
                          {
                            id: `match:${matchRequest.current}`,
                            kind: debit.classification,
                            debitSourceId: value.debitSourceId,
                            creditSourceId: value.creditSourceId,
                          },
                        ],
                      },
                      view: ledgerView,
                    });
                    if (result.error) fail(result.error);
                    if (!result.result) throw new Error("Match was not confirmed.");
                    setRecord(result.result);
                    setMatch({ debitSourceId: "", creditSourceId: "" });
                    matchRequest.current = null;
                    setForm(null);
                  }}
                />
              ) : null}
              {form ? (
                <Button variant="quiet" onClick={closeForm}>
                  Close form
                </Button>
              ) : null}
            </div>
          </div>
        </>
      )}
      <RouteAssistant help={ledgerHelp} available={Boolean(record && !error)} />
    </HouseholdShell>
  );
}

function latestAccountSource(
  sources: readonly HouseholdLedgerRecord["sources"][number][],
  accountId: string,
) {
  return (
    sources
      .filter((source) => source.accountId === accountId)
      .sort((left, right) => Date.parse(right.postedAt) - Date.parse(left.postedAt))[0] ?? null
  );
}

export default function AccountsPage() {
  return <AccountsContent />;
}
